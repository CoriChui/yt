// The idea report a pitch was scored with, from the channel's forecast ledger (forecasts.jsonl in its scout data folder,
// one JSON object a line). Read as plain JSON so the init tool never imports the scout's TypeScript.
import { existsSync, readFileSync } from 'node:fs'

import { currentReportPath } from '../../core/lib/channel.mjs'

/** `config` (optional): maps a path recorded before `yt channel migrate` to where the report is now (currentReportPath). */
export function ideaReportFor(pitchId, ledgerFile, config = null, opts = {}) {
  if (!ledgerFile || !existsSync(ledgerFile)) return null
  let best = null
  for (const line of readFileSync(ledgerFile, 'utf8').split('\n')) {
    let r
    try { r = JSON.parse(line) } catch { continue }
    if (r?.type === 'score' && r.pitchId === pitchId && typeof r.report === 'string' && (!best || r.at > best.at)) best = r
  }
  if (!best) return null
  return config ? currentReportPath(best.report, config, opts) : best.report
}
