// The agents that end a rules step write its verdict file before they end: the critic rules/build.json, the analyst
// rules/after-publish.json, the judge judge/<step>.json and rules/<step>.json. The agent stop hook says so in one line when
// one ended without it, with or without the flow, so the lead sends it back instead of the owner finding the gap later.
import { readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

/** The verdict files each agent writes; any: one of them is enough (the sound designer may do only music or only effects). */
export const AGENT_RULES = {
  critic: { steps: ['build'] },
  analyst: { steps: ['after-publish'] },
  'scenario-checker': { steps: ['scenario'] },
  'script-writer': { steps: ['script'] },
  'sound-designer': { steps: ['music', 'sfx'], any: true },
}

const mtime = (f) => statSync(f, { throwIfNoEntry: false })?.mtimeMs ?? 0
const since = (f, startedAt) => (startedAt ? mtime(f) >= startedAt - 1000 : mtime(f) > 0)

/** The line for an agent that ended without its verdict file, or null. found: { agent, startedAt } from stoppedAgent. */
export function rulesStopLine(root, found) {
  if (!root || !found?.agent) return null
  const { agent, startedAt } = found
  if (agent === 'judge') {
    let judged = []
    try { judged = readdirSync(join(root, 'judge')).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)) } catch { /* none */ }
    const fresh = judged.filter((s) => since(join(root, 'judge', `${s}.json`), startedAt))
    if (!fresh.length) return 'yt rules: the judge ended without writing judge/<step>.json; send it back to score every option and run yt rules judgment <step> --stamp'
    const noRules = fresh.filter((s) => !since(join(root, 'rules', `${s}.json`), startedAt))
    return noRules.length ? `yt rules: the judge ended without writing ${noRules.map((s) => `rules/${s}.json`).join(', ')}; send it back for yt rules checklist ${noRules[0]}` : null
  }
  const want = AGENT_RULES[agent]
  if (!want) return null
  const missing = want.steps.filter((s) => !since(join(root, 'rules', `${s}.json`), startedAt))
  if (!missing.length || (want.any && missing.length < want.steps.length)) return null
  return `yt rules: the ${agent} ended without writing ${missing.map((s) => `rules/${s}.json`).join(want.any ? ' or ' : ', ')}; send it back for yt rules checklist ${missing[0]}`
}
