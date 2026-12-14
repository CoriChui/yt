// yt voice spoken and the spoken warnings of yt voice lint, end to end in a temp video folder.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const VOICE = fileURLToPath(new URL('../voice.mjs', import.meta.url))

function folder({ style = 'building-games', texts = { a: 'It broke.', b: "It's kind of just a bug." } } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-spoken-')))
  const root = path.join(dir, 'video')
  fs.mkdirSync(root)
  const put = (f, x) => fs.writeFileSync(path.join(root, f), JSON.stringify(x))
  put('video.json', { slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { outputBase: path.join(dir, 'Movies') }, voice: { mode: 'lines', style } })
  put('cut.json', { name: 'T', fps: 60, width: 1920, height: 1080, beats: Object.keys(texts).map((label) => ({ scene: 'S01', label, placeholder: 10 })) })
  put('voice-facts.json', Object.fromEntries(Object.keys(texts).map((l) => [l, [{ id: 'f1', text: 'it broke', source: 'log' }]])))
  put('voice-draft.json', { version: 1, bankRead: [], beats: Object.entries(texts).map(([label, text], i) => ({ label, versions: [{ id: `${i + 1}a`, text, template: 't', bank: 'b001', facts: ['f1'], method: 'live', style }, { id: `${i + 1}b`, text: 'The flap is gone.', template: 't', bank: 'b001', facts: ['f1'], method: 'live', style }] })) })
  const run = (...args) => {
    const r = spawnSync(process.execPath, [VOICE, ...args], { cwd: root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
    return { code: r.status, out: r.stdout, err: r.stderr }
  }
  return { dir, root, put, run }
}

test('spoken prints targets, counts and the beats with none, for building-games', () => {
  const r = folder().run('spoken')
  assert.equal(r.code, 0, r.err)
  assert.match(r.out, /spoken markers, building-games: 8 words in 2 lines/)
  assert.match(r.out, /too short/)
  assert.match(r.out, /softeners: target \d+\.\d, now 2/)
  assert.match(r.out, /i mean +target +\d+\.\d +now 0/)
  assert.match(r.out, /no marker: a\n/)
  assert.match(r.out, /two markers in one sentence: b/)
})

test('lint warns per line on two markers in a sentence, and on um', () => {
  const f = folder({ texts: { a: 'Um, it broke.', b: "It's kind of just a bug." } })
  const r = f.run('lint')
  assert.equal(r.code, 0, r.err)
  assert.match(r.out, /1a filler: "um" is never scripted/)
  assert.match(r.out, /2a spoken-crowded: "kind of", "just" in one sentence/)
})

test('a style with no lexicon gets no spoken check, and the report says so', () => {
  const f = folder({ style: 'agent-devlog' })
  const l = f.run('lint')
  assert.equal(l.code, 0, l.err)
  assert.doesNotMatch(l.out, /spoken-/)
  const r = f.run('spoken')
  assert.equal(r.code, 0, r.err)
  assert.match(r.out, /agent-devlog has no lexicon, so no spoken check/)
})

test('spoken with no draft is one clear line and exit 1', () => {
  const f = folder()
  fs.unlinkSync(path.join(f.root, 'voice-draft.json'))
  const r = f.run('spoken')
  assert.equal(r.code, 1)
  assert.match(r.err, /no voice draft at/)
})

test('lint reports picture rates and style warnings over one draft track', () => {
  const text = 'The bot sends a command. ' + 'The tank rolls past the wall. '.repeat(20)
  const f = folder({ style: 'agent-devlog', texts: { a: text } })
  const r = f.run('lint')
  assert.equal(r.code, 0, r.err)
  assert.match(r.out, /picture wording cues: 125 words/)
  assert.match(r.out, /on-screen lines 0 \(0 per 100, style 2.4\)/)
  assert.match(r.out, /reaction words 0 \(0 per 100, style 1.9\)/)
  assert.match(r.out, /technical words 2 \(1.6 per 100, style 0.56\)/)
  for (const id of ['on-screen-low', 'reaction-low', 'technical-high']) assert.match(r.out, new RegExp(id + ':'))
  assert.equal(JSON.parse(fs.readFileSync(path.join(f.root, 'voice-draft.json'))).beats[0].versions[0].text, text)
  const other = folder({ style: 'building-games', texts: { a: text } }).run('lint')
  assert.equal(other.code, 0, other.err)
  assert.match(other.out, /picture wording cues: 125 words/)
  assert.doesNotMatch(other.out, /on-screen-low|reaction-low|technical-high/)
})

test('guide lint prints picture counts and applies only its style targets', () => {
  const f = folder({ style: 'agent-devlog' })
  f.put('lines.json', { lines: [{ n: 1, text: 'The bot sends a command. ' + 'The tank rolls past the wall. '.repeat(20), slotStart: 0, slotEnd: 100 }] })
  const r = f.run('lint', 'lines.json')
  assert.equal(r.code, 0, r.err)
  assert.match(r.out, /picture wording cues: 125 words/)
  for (const id of ['on-screen-low', 'reaction-low', 'technical-high']) assert.match(r.out, new RegExp(id + ':'))
})

test('lint warns on quoted speech with a timeline time, leaving the draft unchanged', () => {
  const f = folder({ style: 'agent-devlog', texts: { a: 'It just says: win.', b: 'It says "go".', c: 'Quick thing about the dogs round: they ran away.' } })
  const before = fs.readFileSync(path.join(f.root, 'voice-draft.json'), 'utf8')
  const r = f.run('lint')
  assert.equal(r.code, 0, r.err)
  assert.match(r.out, /0:00\.0 1a direct-speech:/)
  assert.match(r.out, /0:10\.0 2a direct-speech:/)
  assert.equal((r.out.match(/direct-speech:/g) ?? []).length, 2)
  assert.equal(fs.readFileSync(path.join(f.root, 'voice-draft.json'), 'utf8'), before)
})

test('guide lint warns on quoted speech and accepts an aside colon', () => {
  const f = folder({ style: 'agent-devlog' })
  f.put('lines.json', { lines: [
    { n: 1, slug: 'quote', text: 'It says "go".', slotStart: 0, slotEnd: 10 },
    { n: 2, slug: 'aside', text: 'Quick thing about the dogs round:', slotStart: 10, slotEnd: 20 },
  ] })
  const r = f.run('lint', 'lines.json')
  assert.equal(r.code, 0, r.err)
  assert.match(r.out, /quote direct-speech:/)
  assert.equal((r.out.match(/direct-speech:/g) ?? []).length, 1)
})
