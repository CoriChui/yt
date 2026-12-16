import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ocrBoxes, ocrCache } from '../lib/ocr.mjs'
import { leakHits, parseLeakWords as sweepWords, safeRanges, unsafeOverlaps } from '../lib/safe-ranges.mjs'
import { parseLeakWords as qaWords, privacy } from '../lib/qa-pixels.mjs'
import { readCut } from '../lib/cut.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const fake = join(here, 'fixtures', 'fake-ocr.mjs')
const yt = join(here, '..', '..', 'yt', 'yt.mjs')
const tmp = () => mkdtempSync(join(tmpdir(), 'yt-ocr-'))

test('the OCR cache misses when a file with the same name is replaced', () => {
  const dir = tmp()
  const media = join(dir, 'rec.mp4')
  writeFileSync(media, 'one')
  const cache = ocrCache(join(dir, 'cache.json'))
  const k1 = cache.key(media, 1)
  cache.set(k1, ['old text'])
  writeFileSync(media, 'a longer file')
  assert.notEqual(ocrCache(join(dir, 'cache.json')).key(media, 1), k1)
  writeFileSync(media, 'one')
  utimesSync(media, new Date(2020, 0, 1), new Date(2020, 0, 1))
  assert.notEqual(ocrCache(join(dir, 'cache.json')).key(media, 1), k1, 'same size, new mtime')
})

test('the OCR cache key carries the extra languages', () => {
  const dir = tmp()
  const media = join(dir, 'rec.mp4')
  writeFileSync(media, 'x')
  assert.notEqual(ocrCache(join(dir, 'c.json'), { languages: ['ja-JP'] }).key(media, 1), ocrCache(join(dir, 'c.json'), { languages: [] }).key(media, 1))
})

test('ocrBoxes passes the extra languages to the helper', async () => {
  const dir = tmp()
  const img = join(dir, 'frame00001.png')
  writeFileSync(img, '')
  const lines = (await ocrBoxes([img], { bin: fake, languages: ['ja-JP', 'ko-KR'] })).get(img)
  assert.deepEqual(lines.map(l => l.text), ['TIMER 10', 'langs ja-JP,ko-KR'])
  assert.deepEqual(lines[0].box, [0.1, 0.1, 0.5, 0.05])
})

test('the OCR helper source takes --lang and keeps any non-Latin letters, not only kana', () => {
  const src = readFileSync(join(here, '..', 'ocr', 'ocr.swift'), 'utf8')
  assert.match(src, /--lang/)
  assert.ok(!/0x3041/.test(src), 'no Japanese-only ranges')
})

test('leak words: Latin words match whole words, others match anywhere', () => {
  assert.deepEqual(leakHits(['my secretproject is here'], ['secret']), [])
  assert.deepEqual(leakHits(['the Secret plan'], ['secret']), ['secret'])
  assert.deepEqual(leakHits(['会社名テスト'], ['会社名']), ['会社名'])
})

test('the QA gate and the sweep use one leak-word matcher: punctuation, accents and case fold the same way', () => {
  const file = '# names\nJosé Núñez\nsecret_word\nacme  # my employer\n会社名\n'
  const cases = ['JOSE NUNEZ was here', 'josé núñez', 'the secret-word shows', 'Secret.Word', 'ACME corp', '会社名テスト', 'acmeish', 'secretword', 'nothing']
  for (const text of cases) {
    const qa = privacy([{ text, x: 0.3, y: 0.3, w: 0.3, h: 0.05 }], { leak: qaWords(file) }).filter(f => f.what === 'leak word').map(f => f.text).sort()
    const sweep = leakHits([text], sweepWords(file)).sort()
    assert.deepEqual(qa, sweep, text)
  }
  assert.deepEqual(leakHits(['JOSE NUNEZ was here'], sweepWords(file)).length, 1)
  assert.deepEqual(leakHits(['Secret.Word'], sweepWords(file)).length, 1)
  assert.deepEqual(leakHits(['acmeish', 'secretword'], sweepWords(file)), [])
})

test('safe ranges: leak frames and frozen stretches are unsafe, the rest is safe', () => {
  const samples = [0, 1, 2, 3, 4, 5].map(t => ({ t, lines: t === 3 ? ['Secret plan'] : ['timer'] }))
  const r = safeRanges({ duration: 10, step: 1, samples, leakWords: ['secret'], frozen: [{ from: 6, to: 8 }] })
  assert.deepEqual(r.unsafe, [{ from: 2.5, to: 3.5, why: 'leak word "secret"' }, { from: 6, to: 8, why: 'frozen' }])
  assert.deepEqual(r.safe, [[0, 2.5], [3.5, 6], [8, 10]])
})

test('safe ranges merge touching unsafe spans with the same reason', () => {
  const samples = [3, 4].map(t => ({ t, lines: ['secret'] }))
  assert.deepEqual(safeRanges({ duration: 6, step: 1, samples, leakWords: ['secret'] }).unsafe, [{ from: 2.5, to: 4.5, why: 'leak word "secret"' }])
})

test('a beat that crosses an unsafe span is named with its timeline time', () => {
  const dir = tmp()
  const media = join(dir, 'a.mp4')
  writeFileSync(media, 'x')
  const cut = readCut({ media: { A: media }, beats: [{ label: 'Safe', src: 'A', in: 0, dur: 2 }, { label: 'Leaky', src: 'A', in: 2, dur: 2 }] })
  const ranges = { A: { file: media, ...stat(media), unsafe: [{ from: 2.5, to: 3.5, why: 'leak word "secret"' }] } }
  const msgs = unsafeOverlaps(cut, ranges)
  assert.equal(msgs.length, 1)
  assert.match(msgs[0], /^beat 2 "Leaky" at 0:02\.0 \(source A 0:02\): crosses 0:02\.5 to 0:03\.5 of A \(leak word "secret"\)/)
  writeFileSync(media, 'changed')
  assert.match(unsafeOverlaps(cut, ranges)[0], /out of date.*yt cut verify --sweep/)
})
import { statSync } from 'node:fs'
function stat(f) { const s = statSync(f); return { size: s.size, mtimeMs: s.mtimeMs } }

// End to end on a generated clip, with the fake OCR helper.
function videoWithClip() {
  const dir = tmp()
  const out = join(dir, 'out')
  const clip = join(dir, 'clip.mp4')
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=10:duration=6', '-pix_fmt', 'yuv420p', clip])
  assert.equal(r.status, 0, String(r.stderr))
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p' }, paths: { outputBase: out }, privacy: { leakWordsFile: 'leaks.txt' } }))
  writeFileSync(join(dir, 'leaks.txt'), 'leakword\n')
  writeFileSync(join(dir, 'cut.json'), JSON.stringify({ media: { A: clip }, beats: [
    { label: 'Hook', placeholder: 2 },
    { label: 'Timer', src: 'A', in: 1, dur: 2, verify: ['TIMER'], search: 1, voice: 'It counts down from 10.' },
  ] }))
  return { dir, out: join(out, 'v') }
}
const cut = (dir, args, env = {}) => spawnSync(process.execPath, [yt, 'cut', ...args], { cwd: dir, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '', YT_OCR_BIN: fake, ...env } })

test('yt cut verify prints timeline and source times and writes the report', { skip: spawnSync('ffmpeg', ['-version']).status !== 0 }, () => {
  const { dir, out } = videoWithClip()
  const r = cut(dir, ['verify'])
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /beat 2 "Timer" at 0:02\.0 \(source A 0:01\)\s+ok/)
  const report = JSON.parse(readFileSync(join(out, 'verify', 'cut', 'report.json'), 'utf8'))
  assert.equal(report[0].timeline, '0:02.0')
  assert.equal(report[0].source, '0:01')
  assert.match(report[0].ocrText, /TIMER 10/)
  assert.ok(existsSync(report[0].proof))
})

test('yt cut honesty uses the OCR text from verify for line vs picture', { skip: spawnSync('ffmpeg', ['-version']).status !== 0 }, () => {
  const { dir } = videoWithClip()
  assert.equal(cut(dir, ['honesty']).status, 1, 'before verify, 10 is not known to be on screen')
  cut(dir, ['verify'])
  const r = cut(dir, ['honesty'])
  assert.ok(!/said but not on screen/.test(r.stdout), r.stdout)
})

test('yt cut verify --sweep writes safe ranges and lint warns about a beat that crosses one', { skip: spawnSync('ffmpeg', ['-version']).status !== 0 }, () => {
  const { dir, out } = videoWithClip()
  const r = cut(dir, ['verify', '--sweep'], { FAKE_OCR_LEAK_FROM: '3' })
  assert.equal(r.status, 0, r.stdout + r.stderr)
  const ranges = JSON.parse(readFileSync(join(out, 'verify', 'safe-ranges.json'), 'utf8'))
  assert.ok(ranges.A.unsafe.some(u => /leakword/.test(u.why)))
  const lint = cut(dir, ['lint'])
  assert.match(lint.stdout, /beat 2 "Timer" at 0:02\.0 .*crosses/)
})

test('a frame the OCR could not read is unsafe in the sweep, is not kept, and is read again', { skip: spawnSync('ffmpeg', ['-version']).status !== 0 }, () => {
  const { dir, out } = videoWithClip()
  const blind = join(dir, 'blind.mjs')
  writeFileSync(blind, "#!/usr/bin/env node\nfor (const f of process.argv.slice(2).filter((a) => a.endsWith('.png'))) console.log(f + (/0*3\\.png$/.test(f) ? '\\tERROR: cannot read' : '\\tok\\t0.1,0.1,0.5,0.05'))\n", { mode: 0o755 })
  const unsafe = () => JSON.parse(readFileSync(join(out, 'verify', 'safe-ranges.json'), 'utf8')).A.unsafe.filter(u => u.why !== 'frozen')
  const r = cut(dir, ['verify', '--sweep'], { YT_OCR_BIN: blind })
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.deepEqual([...new Set(unsafe().map(u => u.why))], ['text not read'])
  assert.ok(!/cannot read/.test(readFileSync(join(out, 'verify', 'ocr-cache.json'), 'utf8')))
  assert.equal(cut(dir, ['verify', '--sweep']).status, 0)
  assert.deepEqual(unsafe(), [], 'the next run read it')
})

test('yt cut verify --sweep refuses while recording', { skip: spawnSync('ffmpeg', ['-version']).status !== 0 }, () => {
  const { dir, out } = videoWithClip()
  mkdirSync(join(out, 'state'), { recursive: true })
  writeFileSync(join(out, 'state', 'recording.json'), '{}')
  const r = cut(dir, ['verify', '--sweep'])
  assert.equal(r.status, 1)
  assert.match(r.stderr, /recording/)
})

test('the real OCR helper compiles and reads drawn text', { skip: process.platform !== 'darwin' || spawnSync('swiftc', ['--version']).status !== 0 || spawnSync('ffmpeg', ['-version']).status !== 0, timeout: 180000 }, async () => {
  const dir = tmp()
  const img = join(dir, 'frame.png')
  const font = '/System/Library/Fonts/Supplemental/Arial.ttf'
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=black:s=1280x360', '-frames:v', '1', '-vf', `drawtext=fontfile=${font}:text=COUNTDOWN 42:fontcolor=white:fontsize=96:x=80:y=120`, img])
  assert.equal(r.status, 0, String(r.stderr))
  const env = process.env.YT_OCR_BIN
  delete process.env.YT_OCR_BIN
  try {
    // the normal cache folder: the helper compiles once per source change, not on every test run
    const lines = (await ocrBoxes([img], { languages: ['ja-JP'] })).get(img)
    assert.ok(lines.some(l => /COUNTDOWN 42/.test(l.text)), JSON.stringify(lines))
  } finally {
    if (env !== undefined) process.env.YT_OCR_BIN = env
  }
})

test('yt cut verify: no proof frame for a beat with nothing to verify, second run is skipped, a changed beat is redone alone', { skip: spawnSync('ffmpeg', ['-version']).status !== 0 }, () => {
  const { dir, out } = videoWithClip()
  const file = join(dir, 'cut.json')
  const c = JSON.parse(readFileSync(file, 'utf8'))
  c.beats.push({ label: 'Plain', src: 'A', in: 4, dur: 1 })
  writeFileSync(file, JSON.stringify(c))
  const first = cut(dir, ['verify'])
  assert.equal(first.status, 0, first.stdout + first.stderr)
  const report = () => JSON.parse(readFileSync(join(out, 'verify', 'cut', 'report.json'), 'utf8'))
  const rows = report()
  assert.ok(existsSync(rows[0].proof))
  assert.equal(rows[1].status, 'unchecked')
  assert.equal(rows[1].proof, undefined)
  assert.equal(readdirSync(join(out, 'verify', 'cut')).filter(f => f.endsWith('.jpg')).length, 1)
  const again = cut(dir, ['verify'])
  assert.equal(again.status, 0, again.stdout + again.stderr)
  assert.match(again.stdout, /yt cut verify: nothing changed since the last pass, skipped/)
  assert.equal(again.stdout.trim().split('\n').length, 1)
  // a change to one beat: only that one is read again, the other keeps its row
  c.beats[2].dur = 2
  writeFileSync(file, JSON.stringify(c))
  const third = cut(dir, ['verify'])
  assert.equal(third.status, 0, third.stdout + third.stderr)
  assert.doesNotMatch(third.stdout, /skipped/)
  assert.match(third.stdout, /1 of 2 beats changed/)
  assert.equal(report()[1].dur, 2)
  assert.ok(existsSync(report()[0].proof))
})
