/**
 * Sunrise/sunset from the standard solar-position equations (NOAA / suncalc).
 * Pure astronomy: no network timetable. Polar regions where the sun does not
 * rise/set on a given day are reported as `polar` and treated as daylight so a
 * midnight-sun location is never misjudged as night.
 */

const rad = Math.PI / 180
const dayMs = 86_400_000
const J1970 = 2_440_588
const J2000 = 2_451_545
const e = rad * 23.4397 // obliquity of the Earth

// Official sunrise/sunset zenith: 90°50' (refraction + solar disc radius).
const h0 = -0.833 * rad

const toDays = (date: Date) => date.valueOf() / dayMs - 0.5 + J1970 - J2000
const fromJulian = (j: number) => new Date((j + 0.5 - J1970) * dayMs)

const solarMeanAnomaly = (d: number) => rad * (357.5291 + 0.98560028 * d)
const eclipticLongitude = (M: number) =>
  M + rad * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M)) + rad * 102.9372 + Math.PI
const declination = (L: number) => Math.asin(Math.sin(e) * Math.sin(L))
const julianCycle = (d: number, lw: number) => Math.round(d - 0.0009 - lw / (2 * Math.PI))
const approxTransit = (Ht: number, lw: number, n: number) => 0.0009 + (Ht + lw) / (2 * Math.PI) + n
const solarTransitJ = (ds: number, M: number, L: number) =>
  J2000 + ds + 0.0053 * Math.sin(M) - 0.0069 * Math.sin(2 * L)
const hourAngle = (h: number, phi: number, dec: number) =>
  Math.acos((Math.sin(h) - Math.sin(phi) * Math.sin(dec)) / (Math.cos(phi) * Math.cos(dec)))

export interface SunPoint {
  lat: number
  lon: number
}

export interface SunTimes {
  sunrise: Date | null
  sunset: Date | null
  /** True when the sun neither rises nor sets on this day at this location. */
  polar: boolean
}

/** Sunrise/sunset for the local calendar day of `date` at the given point. */
export const getSunTimes = (date: Date, point: SunPoint): SunTimes => {
  const lw = rad * -point.lon
  const phi = rad * point.lat
  // Anchor on local noon so the cycle matches the user's calendar day.
  const noon = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12)
  const d = toDays(noon)
  const n = julianCycle(d, lw)
  const ds = approxTransit(0, lw, n)
  const M = solarMeanAnomaly(ds)
  const L = eclipticLongitude(M)
  const dec = declination(L)
  const Jnoon = solarTransitJ(ds, M, L)
  const cosH =
    (Math.sin(h0) - Math.sin(phi) * Math.sin(dec)) / (Math.cos(phi) * Math.cos(dec))
  if (cosH < -1 || cosH > 1 || !Number.isFinite(cosH)) {
    return { sunrise: null, sunset: null, polar: true }
  }
  const w = hourAngle(h0, phi, dec)
  const a = approxTransit(w, lw, n)
  const Jset = solarTransitJ(a, M, L)
  const Jrise = Jnoon - (Jset - Jnoon)
  return { sunrise: fromJulian(Jrise), sunset: fromJulian(Jset), polar: false }
}

/** Polar regions are treated as daylight (never misjudged as night). */
export const isNightNow = (date: Date, point: SunPoint): boolean => {
  const times = getSunTimes(date, point)
  if (times.polar || !times.sunrise || !times.sunset) return false
  return date < times.sunrise || date > times.sunset
}

export interface NextSwitch {
  time: Date
  event: 'sunrise' | 'sunset'
}

/** The next upcoming sunrise/sunset (looks one day ahead across midnight). */
export const nextSwitch = (date: Date, point: SunPoint): NextSwitch | null => {
  const candidates: NextSwitch[] = []
  for (const offset of [0, 1]) {
    const day = new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset, 12)
    const times = getSunTimes(day, point)
    if (times.polar) continue
    if (times.sunrise && times.sunrise > date) {
      candidates.push({ time: times.sunrise, event: 'sunrise' })
    }
    if (times.sunset && times.sunset > date) {
      candidates.push({ time: times.sunset, event: 'sunset' })
    }
  }
  if (!candidates.length) return null
  candidates.sort((a, b) => a.time.valueOf() - b.time.valueOf())
  return candidates[0]
}