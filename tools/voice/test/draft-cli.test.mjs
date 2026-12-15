// yt voice bank, sheet and lint end to end in a temp video folder, in both modes.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const VOICE = fileURLToPath(new URL('../voice.mjs', import.meta.url))

function folder({ mode = 'lines', bank = true, style = 'agent-devlog' } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-draft-')))
  const root = path.join(dir, 'video')
  fs.mkdirSync(root)
  const put = (f, x) => fs.writeFileSync(path.join(root, f), JSON.stringify(x))
  put('video.json', { slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { outputBase: path.join(dir, 'Movies') }, voice: { mode, ...(style ? { style } : {}) } })
  put('cut.json', { name: 'T', fps: 60, width: 1920, height: 1080, beats: [{ scene: 'S01', label: 'a', placeholder: 10 }, { scene: 'S01', label: 'b', placeholder: 10 }] })
  put('voice-facts.json', { a: [{ id: 'f1', text: 'it broke', source: 'log' }] })
  if (bank) {
    const f = style === 'building-games' ? path.join(dir, 'Movies', 'voice-styles', 'building-games') : path.join(dir, 'Movies', 'channels', 'agent-devlog', 'voice')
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
  const v = (id, text) => ({ id, text, template: 't', bank: 'b001', facts: ['f1'], method: 'live', style: 'agent-devlog' })
  f.put('voice-draft.json', { version: 1, bankRead: [code(f)], beats: [{ label: 'a', versions: [v('1a', 'Only down. Very strategic.'), v('1b', 'It broke.')] }, { label: 'b', versions: [] }] })
  const r = f.run('lint')
  assert.equal(r.code, 0, r.err)
  assert.match(r.out, /0:00\.0 1a copied-sentence: /)
  // "Only down. Very strategic." has no verb in either sentence, but one line never fails on fragments
  assert.doesNotMatch(r.out, / fragment: /)
  assert.match(r.out, /1 warning on 2 versions/)
})

test('lint with no bank says the bank checks were skipped and runs the rest', () => {
  const f = folder({ bank: false })
  const v = (id, text) => ({ id, text, template: 't', bank: 'b001', facts: ['f1'], method: 'live', style: 'agent-devlog' })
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

test('a new video with no voice style: bank and sheet refuse and list the styles', () => {
  const f = folder({ style: null })
  for (const cmd of ['bank', 'sheet']) {
    const r = f.run(cmd)
    assert.equal(r.code, 1, cmd)
    assert.match(r.err, /pick a voice style first: the styles are .*agent-devlog.*building-games.*yt voice style pick <id> --words/)
  }
})

test('a video drafted before styles reads as the channel\'s style and says so', () => {
  const f = folder({ style: null })
  f.put('voice-draft.json', { version: 1, bankRead: [], beats: [] })
  const r = f.run('bank')
  assert.equal(r.code, 0, r.err)
  assert.match(r.out, /1 entries? in 1 part/)
  assert.match(r.err, /no voice style picked: using agent-devlog/)
  assert.equal(f.run('sheet').code, 0)
  assert.match(fs.readFileSync(path.join(f.dir, 'Movies', 'v', 'audio', 'voice-sheet.md'), 'utf8'), /up to 23 words/)
})

test('an unknown style is refused by name', () => {
  const r = folder({ style: 'gone' }).run('sheet')
  assert.equal(r.code, 1)
  assert.match(r.err, /voice\.style "gone" is not a style here/)
})

test('the room per beat comes from the style: 150 to 170 wpm gives 28 words in 10 s', () => {
  const f = folder({ style: 'building-games' })
  assert.equal(f.run('sheet').code, 0)
  assert.match(fs.readFileSync(path.join(f.dir, 'Movies', 'v', 'audio', 'voice-sheet.md'), 'utf8'), /up to 28 words/)
  assert.match(f.run('bank').out, /1 entries? in 1 part/)
  const words = (n) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ') + ' is here.'
  const v = (id, text, style = 'building-games') => ({ id, text, template: 't', bank: 'b001', facts: ['f1'], method: 'live', style })
  f.put('voice-draft.json', { version: 1, bankRead: [code(f)], beats: [{ label: 'a', versions: [v('1a', words(24)), v('1b', 'It broke.')] }, { label: 'b', versions: [] }] })
  const lint = f.run('lint')
  assert.equal(lint.code, 0, lint.err)
  assert.doesNotMatch(lint.out, /too-fast/)
  const old = folder()
  old.put('voice-draft.json', { version: 1, bankRead: [code(old)], beats: [{ label: 'a', versions: [v('1a', words(24), 'agent-devlog'), v('1b', 'It broke.', 'agent-devlog')] }, { label: 'b', versions: [] }] })
  const r = old.run('lint')
  assert.match(r.out, /1a too-fast: 26 words in 10\.0 s, room for 23/, r.err)
})

test('a guide lines file is held to a picked style\'s top speed', () => {
  const f = folder({ style: 'building-games' })
  const text = Array.from({ length: 30 }, (_, i) => `w${i}`).join(' ')
  f.put('lines.json', { lines: [{ n: 1, slug: 'one', text, slotStart: 0, slotEnd: 10 }] })
  assert.match(f.run('lint', 'lines.json').out, /squeeze: 30 words in 10\.0 s is 180 words a minute, over 170/)
  const old = folder({ style: null })
  old.put('voice-draft.json', { version: 1, bankRead: [], beats: [] })
  old.put('lines.json', { lines: [{ n: 1, slug: 'one', text, slotStart: 0, slotEnd: 10 }] })
  assert.doesNotMatch(old.run('lint', 'lines.json').out, /squeeze/)
})
