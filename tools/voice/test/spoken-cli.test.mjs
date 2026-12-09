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
  put('voice-draft.json', { version: 1, bankRead: [], beats: Object.entries(texts).map(([label, text], i) => ({ label, versions: [{ id: `${i + 1}a`, text, template: 't', bank: 'b001', facts: ['f1'] }, { id: `${i + 1}b`, text: 'The flap is gone.', template: 't', bank: 'b001', facts: ['f1'] }] })) })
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
