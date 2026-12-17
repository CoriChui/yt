// A shell command that works OBS (yt obs, yt rec, or raw websocket requests) is refused in the main session until that
// session has loaded the yt:record skill. Owner rule, 2026-12-17 ("adjust the skill, enforce it to run each time we work with obs"),
// after a session skipped the skill, improvised a websocket call and crashed OBS 33.
import { existsSync, readFileSync, statSync } from 'node:fs'

const SEARCH_ONLY = /^\s*(?:rg|grep|egrep|git\s+(?:grep|log|diff|show)|cat|sed\s+-n|head|tail|ls)\b/
const OBS_COMMAND = [
  /(?:^|[\s;&|/(])(?:yt|\$\{?\w+\}?)\s+(?:obs\s+(?:setup|window|scene)|rec\s+(?:start|stop|test|status|check|preflight|watch))\b/,
  /\bobsRequests\b/,
  /\bobs-websocket\b/,
  /ws:\/\/(?:localhost|127\.0\.0\.1):4455\b/,
  /\b(?:SetInputSettings|GetSourceScreenshot|GetInputPropertiesListPropertyItems|CreateSourceFilter|StartRecord|StopRecord)\b/,
]
const LOADED = /"skill"\s*:\s*"(?:yt:)?record"/
const MAX = 64 * 1024 * 1024

export const OBS_SKILL_REASON = 'load the yt:record skill first (Skill tool, skill "yt:record"): every OBS step in a session follows it (display id script, SetInputSettings recipe, the frame check, never listing display or app items over the websocket). Owner rule, 2026-12-17.'

/** True when the command works OBS. */
export function touchesObs(command) {
  const c = String(command ?? '')
  if (SEARCH_ONLY.test(c)) return false
  return OBS_COMMAND.some((r) => r.test(c))
}

/** True when the session's transcript shows the yt:record skill loaded. */
export function recordSkillLoaded(transcriptText) {
  return LOADED.test(String(transcriptText ?? ''))
}

/** The deny for an OBS command in a main session that has not loaded yt:record, or null. Helper agents and unreadable transcripts pass. */
export function obsSkillDecision(input, read = (p) => readFileSync(p, 'utf8')) {
  if (input?.agent_id) return null
  if (!touchesObs(input?.tool_input?.command)) return null
  const p = input?.transcript_path
  if (!p || !existsSync(p)) return null
  try {
    if (statSync(p).size > MAX) return null
    return recordSkillLoaded(read(p)) ? null : { decision: 'deny', reason: OBS_SKILL_REASON }
  } catch {
    return null
  }
}
