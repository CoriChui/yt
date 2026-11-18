// Shared by the hook tests: a temp copy of the sample's inputs and a way to run yt hook in it.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const tools = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const cli = join(tools, 'hook', 'hook.mjs')
const sample = join(tools, '..', 'sample')
export const env = { ...process.env, YT_PROJECT: '' }

const GENERATED = /\/(moments|hook\/outliers|hook\/(candidates|bakeoff-brief|bakeoff|check)\.md|hook\/(pick|check)\.json)$|\/(moments|hook\/outliers)\//

// A copy of the sample's inputs (no generated hook files) with the fixture outlier search already run.
// The sample's candidates predate rulesApplied, so the copy cites the Hook rules the way /yt:hook does; { cited: false } keeps the sample as it is.
export function sampleCopy({ cited = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'yt-hook-'))
  cpSync(sample, dir, { recursive: true, filter: src => !GENERATED.test(src) })
  const r = spawnSync(process.execPath, [join(tools, 'outliers', 'outliers.mjs'), 'search', 'hook/outliers.config.json'], { cwd: dir, encoding: 'utf8', env })
  assert.equal(r.status, 0, r.stderr)
  const file = join(dir, 'hook', 'candidates.json')
  if (cited && existsSync(file)) writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), rulesApplied: ['R6', 'R15'] }, null, 2))
  return dir
}
export const hook = (dir, ...args) => spawnSync(process.execPath, [cli, ...args], { cwd: dir, encoding: 'utf8', env })
export const candidates = dir => JSON.parse(readFileSync(join(dir, 'hook', 'candidates.json'), 'utf8'))
export const saveCandidates = (dir, doc) => writeFileSync(join(dir, 'hook', 'candidates.json'), JSON.stringify(doc))
