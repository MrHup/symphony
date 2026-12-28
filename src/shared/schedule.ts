// When a working agent wakes by itself. Times are the local time of the machine the agent runs on.
// Used by the main process (to fire wakes) and the window (to describe them).
import type { WakeRule } from './types'

const MINUTE_MS = 60_000
/** Shortest repeat, so an agent cannot keep itself running around the clock. */
export const MIN_REPEAT_MINUTES = 5
const MAX_REPEAT_MINUTES = 60 * 24 * 7

export const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** Why a rule cannot be used, or null. */
export function ruleProblem(r: WakeRule, now = Date.now()): string | null {
  switch (r.kind) {
    case 'once':
      return !Number.isFinite(r.at) ? 'Pick a date and time.' : r.at <= now ? 'That time has already passed.' : null
    case 'every':
      return r.minutes >= MIN_REPEAT_MINUTES && r.minutes <= MAX_REPEAT_MINUTES ? null : `An agent can wake every ${MIN_REPEAT_MINUTES} minutes at most, and once a week at least.`
    case 'daily':
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(r.time)) return 'Use a time like 08:30.'
      return r.days && (!r.days.length || r.days.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) ? 'Pick at least one day.' : null
  }
}

/** The first time after `after` the rule fires, or null when it never does again. */
export function nextWake(r: WakeRule, after: number): number | null {
  if (r.kind === 'once') return r.at > after ? r.at : null
  if (r.kind === 'every') return after + r.minutes * MINUTE_MS
  const [h, m] = r.time.split(':').map(Number)
  for (let i = 0; i <= 7; i++) {
    const d = new Date(after)
    // Set as a calendar date, so the clock time holds across daylight-saving changes.
    d.setDate(d.getDate() + i)
    d.setHours(h, m, 0, 0)
    if (d.getTime() > after && (!r.days || r.days.includes(d.getDay()))) return d.getTime()
  }
  return null
}

/** "today 08:30", "tomorrow 08:30", "Thu 08:30" or "3 Jan 08:30". */
export function describeTime(t: number, now = Date.now()): string {
  const d = new Date(t)
  const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const days = Math.round((day(d) - day(new Date(now))) / (24 * 60 * MINUTE_MS))
  if (days === 0) return `today ${time}`
  if (days === 1) return `tomorrow ${time}`
  if (days > 1 && days < 7) return `${DAY_NAMES[d.getDay()]} ${time}`
  return `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} ${time}`
}

export function describeRule(r: WakeRule): string {
  if (r.kind === 'once') return `once, ${describeTime(r.at)}`
  if (r.kind === 'every') return r.minutes % 60 ? `every ${r.minutes} min` : r.minutes === 60 ? 'every hour' : `every ${r.minutes / 60} hours`
  const days = [...new Set(r.days ?? [])].sort()
  if (!days.length || days.length === 7) return `daily at ${r.time}`
  if (days.join() === '1,2,3,4,5') return `weekdays at ${r.time}`
  if (days.join() === '0,6') return `weekends at ${r.time}`
  return `${days.map((d) => DAY_NAMES[d]).join(', ')} at ${r.time}`
}
