// Preparing a run of the agent-step eval set: one folder per case with only its inputs (never the recorded answer) and a brief.
// No agent is run here. The lead's helpers read a brief and write output.json (or output.2.json for a re-run) beside it.
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative } from 'node:path'

export const KINDS = ['critic', 'editor', 'hook', 'packaging']

// The files whose change makes a kind due again (paths from the foundation root). The first one is the file the helper follows.
export const AGENT_FILES = {
  critic: ['agents/critic.md', 'skills/story-principles/cold-viewer.md'],
  editor: ['agents/editor.md'],
  hook: ['commands/hook.md', 'skills/story-principles'],
  packaging: ['commands/packaging.md', 'commands/candidates.md', 'skills/story-principles', 'tools/packaging'],
}

const SHAPE = {
  critic: 'a JSON object { "beats": [{ "n": 1, "label": "<beat label>", "time": "m:ss", "score": 1-10, "why": "<short>" }], "leaves": [{ "beat": "<beat label>", "time": "m:ss", "why": "<short>" }] }: every beat scored as a first-time viewer would, and where they would leave',
  editor: 'the full changed cut list as JSON (the same shape as the input cut.json, with a beats array)',
  hook: 'a JSON object { "ranked": ["<hook line>", ...] }: every candidate line exactly as written, the best first',
  packaging: 'a JSON object { "ranked": ["<text>", ...] }: every candidate exactly as written, the best first',
}

const TASK = {
  critic: 'Read the cut list cold and score every beat the way a first-time viewer would.',
  editor: 'Change the cut list to do what the note says. The note is in the inputs.',
  hook: 'Rank the hook candidates, best first.',
  packaging: (kase) => `Rank the ${kase.expect?.field === 'thumbnailText' ? 'thumbnail text' : 'title'} candidates, best first.`,
}

/** The output file a helper should write: output.json, or output.2.json when the first answer is already there. */
export const outputName = (caseDir) => (existsSync(join(caseDir, 'output.json')) ? 'output.2.json' : 'output.json')

/** The fixed brief of a case: the input files, the file to follow, the answer shape and the output file. */
export function briefFor(kase, caseDir) {
  const task = typeof TASK[kase.kind] === 'function' ? TASK[kase.kind](kase) : TASK[kase.kind]
  const follow = AGENT_FILES[kase.kind]?.[0]
  return [
    `# Eval case ${kase.id} (${kase.kind})`,
    '',
    task,
    '',
    `Follow ${follow} in the foundation repo.`,
    '',
    'Inputs, in this folder:',
    ...kase.inputs.map((f) => `- ${f}`),
    '',
    `Write your answer to ${outputName(caseDir)} in this folder, as ${SHAPE[kase.kind]}.`,
    'Write only that file. Do not look for the recorded answer and do not change the inputs.',
    '',
  ].join('\n')
}

// Names prepare or the helper writes in the run folder: an input with one of them would be replaced without a word.
const RESERVED = ['brief.md', 'output.json', 'output.2.json']

const inside = (dir, f) => !isAbsolute(f) && !relative(dir, join(dir, f)).startsWith('..')

/** cases: [{ case, dir }]. Writes <runDir>/<id>/ with the inputs copied and brief.md, and run.json. Returns the case folders. */
export function prepareRun(cases, runDir) {
  mkdirSync(runDir, { recursive: true })
  const out = []
  for (const { case: kase, dir } of cases) {
    const dest = join(runDir, kase.id)
    mkdirSync(dest, { recursive: true })
    for (const f of kase.inputs) {
      if (RESERVED.includes(f)) throw new Error(`case ${kase.id}: an input cannot be named ${f}, the run folder uses that name (a story brief goes in as story-brief.md)`)
      if (!inside(dir, f)) throw new Error(`case ${kase.id}: input ${f} must be inside the case folder`)
      if (!existsSync(join(dir, f))) throw new Error(`case ${kase.id}: input ${f} is not in the case folder`)
      mkdirSync(dirname(join(dest, f)), { recursive: true })
      cpSync(join(dir, f), join(dest, f), { recursive: true })
    }
    writeFileSync(join(dest, 'brief.md'), briefFor(kase, dest))
    out.push(dest)
  }
  writeFileSync(join(runDir, 'run.json'), `${JSON.stringify({ cases: cases.map(({ case: k }) => ({ id: k.id, kind: k.kind })) }, null, 2)}\n`)
  return out
}

/** The next run folder name under <evalRoot>/runs: <YYYY-MM-DD>-<n>. */
export function nextRunDir(runsDir, now = new Date()) {
  const p2 = (n) => String(n).padStart(2, '0')
  const day = `${now.getFullYear()}-${p2(now.getMonth() + 1)}-${p2(now.getDate())}`
  const have = existsSync(runsDir) ? new Set(readdirSync(runsDir)) : new Set()
  let n = 1
  while (have.has(`${day}-${n}`)) n++
  return join(runsDir, `${day}-${n}`)
}

/**
 * The kinds due for a run: never scored, or any of the kind's agent files changed after its last scored run.
 * history: rows as readHistory gives them (type 'agents', cases: [{ id, kind }]). changedSince(paths, isoDate) -> boolean.
 */
export function dueKinds(history, changedSince) {
  const last = {}
  for (const row of history) {
    if (row?.type !== 'agents' || !Array.isArray(row.cases)) continue
    for (const k of new Set(row.cases.map((c) => c.kind))) if (!last[k] || row.at > last[k]) last[k] = row.at
  }
  return KINDS.filter((k) => !last[k] || changedSince(AGENT_FILES[k], last[k]))
}

export const runName = (runDir) => basename(runDir)

/** True when a commit touched any of the paths after `since` in the repo. Throws with git's own message when git log fails. */
export function gitChangedSince(repo, paths, since) {
  const r = spawnSync('git', ['-C', repo, 'log', `--since=${since}`, '--format=%H', '--', ...paths], { encoding: 'utf8' })
  if (r.error || r.status !== 0) throw new Error(`git log failed: ${(r.error?.message ?? r.stderr ?? '').trim().split('\n')[0] || `exit ${r.status}`}`)
  return r.stdout.trim() !== ''
}
