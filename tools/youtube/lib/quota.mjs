// The Data API's daily quota (10,000 units, reset at midnight Pacific time), counted locally per call so a run can
// warn before the platform says no. Analytics and Reporting have their own quotas and are not counted here.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const DAILY = 10000
export const WARN_AT = 0.8

/** The ledger's place: one per machine, since the quota belongs to the cloud project, not to a video. */
export const ledgerFile = (home = os.homedir()) => path.join(home, 'Library', 'Caches', 'yt', 'youtube', 'quota.json')

/** YYYY-MM-DD in Los Angeles, the day the quota counts on. */
export function quotaDay(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

function read(file, day) {
  try {
    const d = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (d?.day === day && Number.isFinite(d.used)) return { day, used: d.used, calls: d.calls ?? {} }
  } catch { /* none yet, or broken: start the day again */ }
  return { day, used: 0, calls: {} }
}

/** Units used today. */
export function readUsed(file, now = new Date()) {
  return read(file, quotaDay(now)).used
}

/** Adds one call's units and returns today's total. */
export function addUnits(file, method, units, now = new Date()) {
  const d = read(file, quotaDay(now))
  d.used += units
  d.calls[method] = (d.calls[method] ?? 0) + 1
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(d, null, 2) + '\n')
  return d.used
}

/** One line when today's total is above 80% of the day's quota, else null. */
export function quotaWarning(used) {
  if (used <= DAILY * WARN_AT) return null
  return `quota: ${used} of ${DAILY} units used today (Pacific time), ${Math.max(0, DAILY - used)} left; writes cost 50 to 450`
}
