// The Data API's daily quota (10,000 units a Google Cloud project, reset at midnight Pacific time), counted locally per call so a run can
// warn before the platform says no, and so no program goes over. Analytics and Reporting have their own quotas and are not counted here.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const DAILY = 10000
export const WARN_AT = 0.8

/** The folder for one Google Cloud project's ledger. One per machine: the quota belongs to the project, not to a video or a channel. */
export const ledgerDir = (project, home = os.homedir()) => path.join(home, 'Library', 'Caches', 'yt', 'youtube', 'quota', project)

/**
 * The project a channel spends from, named by its API key's Keychain item ({ service, account }, itemsFor(config).key).
 * Channels that use the same key item are one project and share one count. The scout (scout/src/yt/ledger.ts) names it the same way.
 */
export const projectId = (keyItem) => `${keyItem.service}.${keyItem.account}`.replace(/[^A-Za-z0-9._-]/g, '_')

/** YYYY-MM-DD in Los Angeles, the day the quota counts on. */
export function quotaDay(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

const dayFile = (dir, now) => path.join(dir, `${quotaDay(now)}.jsonl`)

/** Units used today by everything that writes to this folder. A line that is not JSON is skipped. */
export function readUsed(dir, now = new Date()) {
  let text = ''
  try {
    text = fs.readFileSync(dayFile(dir, now), 'utf8')
  } catch { /* nothing spent yet today */ }
  let used = 0
  for (const line of text.split('\n')) {
    if (!line) continue
    try {
      const u = JSON.parse(line).units
      if (Number.isFinite(u)) used += u
    } catch { /* a torn or broken line: skip it */ }
  }
  return used
}

/** Adds one call's units as one appended line (small appends do not overwrite each other) and returns today's total. */
export function addUnits(dir, method, units, now = new Date()) {
  fs.mkdirSync(dir, { recursive: true })
  fs.appendFileSync(dayFile(dir, now), JSON.stringify({ at: now.toISOString(), method, units }) + '\n')
  return readUsed(dir, now)
}

/** One line when today's total is above 80% of the limit, else null. */
export function quotaWarning(used, limit = DAILY) {
  if (used <= limit * WARN_AT) return null
  return `quota: ${used} of ${limit} units used today (Pacific time), ${Math.max(0, limit - used)} left; writes cost 50 to 450`
}
