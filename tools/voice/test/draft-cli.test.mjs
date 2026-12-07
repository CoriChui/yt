// yt voice bank, sheet and lint end to end in a temp video folder, in both modes.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const VOICE = fileURLToPath(new URL('../voice.mjs', import.meta.url))

function folder({ mode = 'lines', bank = true } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-draft-')))
  const root = path.join(dir, 'video')
  fs.mkdirSync(root)
  const put = (f, x) => fs.writeFileSync(path.join(root, f), JSON.stringify(x))
  put('video.json', { slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { outputBase: path.join(dir, 'Movies') }, voice: { mode } })
  put('cut.json', { name: 'T', fps: 60, width: 1920, height: 1080, beats: [{ scene: 'S01', label: 'a', placeholder: 10 }, { scene: 'S01', label: 'b', placeholder: 10 }] })
  put('voice-facts.json', { a: [{ id: 'f1', text: 'it broke', source: 'log' }] })
  if (bank) {
    const f = path.join(dir, 'Movies', 'channels', 'agent-devlog', 'voice')
    fs.mkdirSync(f, { recursive: true })
    fs.writeFileSync(path.join(f, 'bank.json'), JSON.stringify([{ quote: 'Oh boy. Very strategic.', situation: 'verdict' }]))
  }
  const run = (...args) => {
    const r = spawnSync(process.execPath, [VOICE, ...args], { cwd: root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
    return { code: r.status, out: r.stdout, err: r.stderr }
  }
  return { dir, root, put, run }
}
const code = (f) => f.run('bank', '--part', '1').out.match(/code (\w{6})/)[1]

test('bank prints the overview, a part and a situation', () => {
  const f = folder()
  assert.match(f.run('bank').out, /1 entries? in 1 part/)
  assert.match(f.run('bank', '--part', '1').out, /b001 .*Very strategic[\s\S]*end of part 1 of 1/)
  assert.match(f.run('bank', '--situation', 'verdict').out, /^b001/)
  const bad = f.run('bank', '--situation', 'nope')
  assert.equal(bad.code, 1)
  assert.match(bad.err, /no situation "nope"/)
  assert.equal(f.run('bank', '--part', 'x').code, 1)
})

test('no bank is one clear line and exit 1', () => {
  const r = folder({ bank: false }).run('bank')
  assert.equal(r.code, 1)
  assert.match(r.err, /no phrase bank at/)
  assert.doesNotMatch(r.err, /at loadBank/)
})

test('lines mode: the sheet has room and the channel sample; beats with no facts are named', () => {
  const f = folder()
  const r = f.run('sheet')
  assert.equal(r.code, 0, r.err)
  assert.match(r.out, /voice-sheet\.md/)
  assert.match(r.out, /no facts: b/)
  const t = fs.readFileSync(path.join(f.dir, 'Movies', 'v', 'audio', 'voice-sheet.md'), 'utf8')
  assert.match(t, /up to 23 words/)
  assert.match(t, /How the owner talks/)
})

test('free mode: a talking sheet with nothing to read', () => {
  const f = folder({ mode: 'free' })
  assert.equal(f.run('sheet').code, 0)
  const t = fs.readFileSync(path.join(f.dir, 'Movies', 'v', 'audio', 'voice-sheet.md'), 'utf8')
  assert.match(t, /not lines to read/)
  assert.doesNotMatch(t, /up to \d+ words/)
})

test('a facts file with a missing source stops the sheet by name', () => {
  const f = folder()
  f.put('voice-facts.json', { a: [{ id: 'f1', text: 'x' }] })
  const r = f.run('sheet')
  assert.equal(r.code, 1)
  assert.match(r.err, /voice-facts\.json/)
})

test('no facts file yet: the sheet still prints and says every beat has none', () => {
  const f = folder()
  fs.rmSync(path.join(f.root, 'voice-facts.json'))
  const r = f.run('sheet')
  assert.equal(r.code, 0)
  assert.match(r.out, /no facts: a, b/)
})

test('lint warns by timeline time, never refuses, and counts', () => {
  const f = folder()
  const v = (id, text) => ({ id, text, template: 't', bank: 'b001', facts: ['f1'] })
  f.put('voice-draft.json', { version: 1, bankRead: [code(f)], beats: [{ label: 'a', versions: [v('1a', 'Only down. Very strategic.'), v('1b', 'It broke.')] }, { label: 'b', versions: [] }] })
  const r = f.run('lint')
  assert.equal(r.code, 0, r.err)
  assert.match(r.out, /0:00\.0 1a copied-sentence: /)
  // "Only down. Very strategic." has no verb in either sentence: the by-ear fragment warning
  assert.match(r.out, /0:00\.0 1a fragment: /)
  assert.match(r.out, /2 warnings on 2 versions/)
})

test('lint with no bank says the bank checks were skipped and runs the rest', () => {
  const f = folder({ bank: false })
  const v = (id, text) => ({ id, text, template: 't', bank: 'b001', facts: ['f1'] })
  f.put('voice-draft.json', { version: 1, bankRead: [], beats: [{ label: 'a', versions: [v('1a', 'It took a week.'), v('1b', 'It broke.')] }, { label: 'b', versions: [] }] })
  const r = f.run('lint')
  assert.equal(r.code, 0)
  assert.match(r.out, /bank-missing/)
  assert.match(r.out, /time-word/)
})

test('a broken draft exits 1 and names the problem', () => {
  const f = folder()
  f.put('voice-draft.json', { version: 1, beats: [] })
  const r = f.run('lint')
  assert.equal(r.code, 1)
  assert.match(r.err, /voice-draft\.json: .*bankRead/)
  fs.rmSync(path.join(f.root, 'voice-draft.json'))
  assert.match(f.run('lint').err, /no voice draft at/)
})

test('a Short is refused by sheet', () => {
  const f = folder()
  fs.mkdirSync(path.join(f.root, 'shorts', 's1'), { recursive: true })
  fs.copyFileSync(path.join(f.root, 'cut.json'), path.join(f.root, 'shorts', 's1', 'cut.json'))
  const r = f.run('sheet', 'shorts/s1/cut.json')
  assert.equal(r.code, 1)
  assert.match(r.err, /Short/)
})
