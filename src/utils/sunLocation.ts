/**
 * IP geolocation for the CarWith sunrise/sunset theme-follow (Kuwo only).
 * HTTPS-only, called exclusively while CarWith is connected and the sun-follow
 * switch is on; nothing here runs while disconnected.
 *
 * Three free providers are queried concurrently and voted: two answers within
 * 2° are averaged, otherwise the answer closest to the other two wins. Results
 * are cached; refresh is 2h normally, 30min within 90min of a sunrise/sunset,
 * with an 8s round timeout, 15min failure backoff and at most 24 regular rounds
 * per day. `force` (just connected / switch just enabled) bypasses the caps.
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import BackgroundTimer from 'react-native-background-timer'
import { nextSwitch, type SunPoint } from './sunrise'

const CACHE_KEY = '@lx_sun_location'
const BUDGET_KEY = '@lx_sun_budget'

const NORMAL_REFRESH_MS = 2 * 60 * 60 * 1000
const NEAR_REFRESH_MS = 30 * 60 * 1000
const NEAR_WINDOW_MS = 90 * 60 * 1000
const ROUND_TIMEOUT_MS = 8_000
const FAIL_BACKOFF_MS = 15 * 60 * 1000
const MAX_ROUNDS_PER_DAY = 24

const DEFAULT_LOCATION = { lat: 39.9042, lon: 116.4074, place: '北京' }

export interface SunLocation extends SunPoint {
  place: string
  source: 'live' | 'cache' | 'default'
}

interface CachedLocation extends SunPoint {
  place: string
  ts: number
}

interface Budget {
  day: string
  rounds: number
  failUntil: number
}

let cached: CachedLocation | null = null
let budget: Budget = { day: '', rounds: 0, failUntil: 0 }
let stateLoaded = false
let inFlight: Promise<SunLocation> | null = null

const loadState = async () => {
  if (stateLoaded) return
  stateLoaded = true
  try {
    const raw = await AsyncStorage.getItem(CACHE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (
        Number.isFinite(parsed?.lat) &&
        Number.isFinite(parsed?.lon) &&
        Number.isFinite(parsed?.ts)
      ) {
        cached = {
          lat: parsed.lat,
          lon: parsed.lon,
          place: String(parsed.place ?? ''),
          ts: parsed.ts,
        }
      }
    }
  } catch {}
  try {
    const raw = await AsyncStorage.getItem(BUDGET_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      budget = {
        day: String(parsed?.day ?? ''),
        rounds: Number(parsed?.rounds) || 0,
        failUntil: Number(parsed?.failUntil) || 0,
      }
    }
  } catch {}
}

const saveState = () => {
  void AsyncStorage.setItem(CACHE_KEY, JSON.stringify(cached ?? null)).catch(() => {})
  void AsyncStorage.setItem(BUDGET_KEY, JSON.stringify(budget)).catch(() => {})
}

const dayKey = (now: number) => {
  const d = new Date(now)
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`
}

interface ProviderResult extends SunPoint {
  place: string
}

const validPoint = (lat: unknown, lon: unknown): SunPoint | null => {
  const la = Number(lat)
  const lo = Number(lon)
  if (!Number.isFinite(la) || !Number.isFinite(lo)) return null
  if (la < -90 || la > 90 || lo < -180 || lo > 180) return null
  if (la === 0 && lo === 0) return null
  return { lat: la, lon: lo }
}

const fetchJson = async (url: string, signal: AbortSignal): Promise<any> => {
  const response = await fetch(url, { signal, headers: { Accept: 'application/json' } })
  if (!response.ok) throw new Error(`http ${response.status}`)
  return await response.json()
}

const queryProviders = async (signal: AbortSignal): Promise<ProviderResult[]> => {
  const tasks: Array<Promise<ProviderResult | null>> = [
    fetchJson('https://ipinfo.io/json', signal)
      .then((json) => {
        const [lat, lon] = String(json?.loc ?? '').split(',')
        const point = validPoint(lat, lon)
        return point ? { ...point, place: String(json?.city ?? '') } : null
      })
      .catch(() => null),
    fetchJson('https://ipwho.is/', signal)
      .then((json) => {
        if (json?.success === false) return null
        const point = validPoint(json?.latitude, json?.longitude)
        return point ? { ...point, place: String(json?.city ?? '') } : null
      })
      .catch(() => null),
    fetchJson('https://get.geojs.io/v1/ip/geo.json', signal)
      .then((json) => {
        const point = validPoint(json?.latitude, json?.longitude)
        return point ? { ...point, place: String(json?.city ?? '') } : null
      })
      .catch(() => null),
  ]
  return (await Promise.all(tasks)).filter((item): item is ProviderResult => !!item)
}

const distance = (a: SunPoint, b: SunPoint) =>
  Math.sqrt((a.lat - b.lat) ** 2 + (a.lon - b.lon) ** 2)

/** Two answers within 2° agree -> average them; else the most central answer. */
const vote = (results: ProviderResult[]): ProviderResult => {
  if (results.length === 1) return results[0]
  for (let i = 0; i < results.length; i++) {
    for (let j = i + 1; j < results.length; j++) {
      const a = results[i]
      const b = results[j]
      if (Math.abs(a.lat - b.lat) <= 2 && Math.abs(a.lon - b.lon) <= 2) {
        return {
          lat: (a.lat + b.lat) / 2,
          lon: (a.lon + b.lon) / 2,
          place: a.place || b.place,
        }
      }
    }
  }
  let best = results[0]
  let bestSum = Infinity
  for (const candidate of results) {
    const sum = results
      .filter((other) => other !== candidate)
      .reduce((acc, other) => acc + distance(candidate, other), 0)
    if (sum < bestSum) {
      bestSum = sum
      best = candidate
    }
  }
  return best
}

const refreshInterval = (now: number): number => {
  if (!cached) return 0
  const next = nextSwitch(new Date(now), cached)
  if (next && next.time.valueOf() - now <= NEAR_WINDOW_MS) return NEAR_REFRESH_MS
  return NORMAL_REFRESH_MS
}

const fromCache = (): SunLocation =>
  cached
    ? { lat: cached.lat, lon: cached.lon, place: cached.place, source: 'cache' }
    : { ...DEFAULT_LOCATION, source: 'default' }

const runRound = async (force: boolean): Promise<SunLocation> => {
  await loadState()
  const now = Date.now()
  if (!force && cached && now - cached.ts < refreshInterval(now)) return fromCache()
  if (!force && budget.failUntil > now) return fromCache()
  const today = dayKey(now)
  if (budget.day !== today) budget = { day: today, rounds: 0, failUntil: budget.failUntil }
  if (!force && budget.rounds >= MAX_ROUNDS_PER_DAY) return fromCache()

  budget.rounds += 1
  const controller = new AbortController()
  // RN pauses plain JS timers while no Activity is resumed; the car case runs
  // in the background, so the round timeout must use the native timer.
  const timer = BackgroundTimer.setTimeout(() => controller.abort(), ROUND_TIMEOUT_MS)
  let results: ProviderResult[] = []
  try {
    results = await queryProviders(controller.signal)
  } finally {
    BackgroundTimer.clearTimeout(timer)
  }
  if (results.length) {
    const winner = vote(results)
    cached = { ...winner, ts: Date.now() }
    saveState()
    return { ...winner, source: 'live' }
  }
  budget.failUntil = Date.now() + FAIL_BACKOFF_MS
  saveState()
  return fromCache()
}

/** Self-throttling entry point; only ever called while connected + sun-follow on. */
export const ensureSunLocation = async (force = false): Promise<SunLocation> => {
  if (inFlight) return await inFlight
  inFlight = runRound(force).catch(() => fromCache())
  try {
    return await inFlight
  } finally {
    inFlight = null
  }
}