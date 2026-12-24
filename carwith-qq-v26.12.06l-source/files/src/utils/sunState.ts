/**
 * Dependency-free leaf state for the CarWith theme-follow feature (Kuwo only).
 * getTheme() reads it on every resolve; sunTheme.ts is the single writer.
 * Keeping it a leaf avoids a cycle between theme resolution and the polling /
 * location logic.
 */

export interface SunStatus {
  /** City name from IP geolocation (or the default location). */
  place: string
  /** "7:12" style local time of the next sunrise/sunset; '' in polar regions. */
  time: string
  /** 'sunrise' | 'sunset' | 'polar'; '' before the first fix. */
  event: '' | 'sunrise' | 'sunset' | 'polar'
  /** How the current location was obtained. */
  source: '' | 'live' | 'cache' | 'default'
}

export const sunState = {
  /** True only while CarWith is connected AND at least one follow switch is on. */
  enabled: false,
  /** True when the connected car should currently use the dark theme. */
  night: false,
}

export const sunStatus: SunStatus = {
  place: '',
  time: '',
  event: '',
  source: '',
}

type StatusListener = () => void
const listeners = new Set<StatusListener>()

export const onSunStatusChange = (listener: StatusListener) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export const updateSunStatus = (next: SunStatus) => {
  if (
    sunStatus.place === next.place &&
    sunStatus.time === next.time &&
    sunStatus.event === next.event &&
    sunStatus.source === next.source
  ) {
    return
  }
  sunStatus.place = next.place
  sunStatus.time = next.time
  sunStatus.event = next.event
  sunStatus.source = next.source
  for (const listener of listeners) listener()
}