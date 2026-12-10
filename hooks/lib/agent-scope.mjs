// What a helper agent may touch (AGENTS.md, Working with agents). Two rules the agents used to hold by hand:
// - helpers don't start helpers: an Agent call made from inside a helper (the hook input has an agent_id) is refused;
// - the checkers judge the material, they don't change it: critic, judge, spoken judge, age panel, scenario checker,
//   beat checker and QA may not write a video's contract files (the cut list, the motion list, the brief, the scenario,
//   the voice draft and the picks). They still write their own outputs (judge/, rules/, flow/*-check.json, QA's rules and tests).
// Returns { decision: 'deny', reason } or null.
import { basename } from 'node:path'

export const CHECKERS = ['critic', 'judge', 'spoken-judge', 'age-panel', 'scenario-checker', 'beat-checker', 'video-qa']
export const CONTRACT_FILES = ['cut.json', 'motion.json', 'brief.md', 'scenario.md', 'voice-draft.json', 'voice-picks.json', 'music-picks.json', 'sfx-picks.json', 'video.json']

const shortType = (t) => String(t ?? '').replace(/^.*:/, '')

export function decideAgentScope(event, input) {
  if (!input?.agent_id) return null
  if (event === 'pre-agent') {
    return { decision: 'deny', reason: 'yt: a helper agent does not start other helpers (AGENTS.md). Do the job yourself, or say in your report what the lead should send.' }
  }
  if (event === 'pre-write' && CHECKERS.includes(shortType(input.agent_type))) {
    const file = input.tool_input?.file_path
    if (typeof file === 'string' && CONTRACT_FILES.includes(basename(file))) {
      return { decision: 'deny', reason: `yt: ${shortType(input.agent_type)} judges the material and does not change ${basename(file)}. Put the fix in your report; the lead sends the agent that owns the file.` }
    }
  }
  return null
}
