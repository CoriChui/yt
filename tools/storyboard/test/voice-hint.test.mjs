// yt storyboard asks for a voice draft in a lines-mode cut that has none.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const yt = join(here, '..', '..', 'yt', 'yt.mjs')
const sample = JSON.parse(readFileSync(join(here, '..', '..', '..', 'sample', 'cut.json'), 'utf8'))
const skip = spawnSync('ffmpeg', ['-version']).status !== 0 && 'no ffmpeg'

function video(mode) {
  const dir = mkdtempSync(join(tmpdir(), 'yt-hint-'))
  const bare = { ...sample, beats: sample.beats.map(({ voice, voiceSpan, voiceContinues, ...b }) => b) }
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p' }, voice: { mode }, paths: { output: join(dir, 'out'), outputBase: join(dir, 'base') } }))
  writeFileSync(join(dir, 'cut.json'), JSON.stringify(bare))
  const bank = join(dir, 'base', 'channels', 'agent-devlog', 'voice')
  mkdirSync(bank, { recursive: true })
  writeFileSync(join(bank, 'bank.json'), JSON.stringify([{ quote: 'Oh boy.', situation: 'verdict' }]))
  const r = spawnSync(process.execPath, [yt, 'storyboard'], { cwd: dir, encoding: 'utf8', env: { ...process.env, YT_PROJECT: dir } })
  return { dir, r }
}

test('lines mode with no draft prints the hint; free mode does not', { skip }, () => {
  const a = video('lines')
  assert.equal(a.r.status, 0, a.r.stderr)
  assert.match(a.r.stdout, /\d+ beats? ha(ve|s) no voice draft: run \/yt:script/)
  const b = video('free')
  assert.equal(b.r.status, 0, b.r.stderr)
  assert.doesNotMatch(b.r.stdout, /voice draft/)
})

test('a full draft, or one that cannot be read, never stops the storyboard', { skip }, () => {
  const { dir } = video('lines')
  const run = () => spawnSync(process.execPath, [yt, 'storyboard'], { cwd: dir, encoding: 'utf8', env: { ...process.env, YT_PROJECT: dir } })
  writeFileSync(join(dir, 'voice-draft.json'), JSON.stringify({ version: 1, bankRead: [], beats: sample.beats.map((b) => ({ label: b.label, versions: [] })) }))
  assert.doesNotMatch(run().stdout, /voice draft/)
  writeFileSync(join(dir, 'voice-draft.json'), '{ not json')
  const r = run()
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /no voice draft/)
})
