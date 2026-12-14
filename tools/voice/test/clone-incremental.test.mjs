// yt voice clone apply when a levelled reading is already there: only the lines that changed are chained, levelled and
// heard again, the rest is moved over from the old file. Tiny generated audio, a fake service, fake yt steps. No network.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { writeWav } from '../lib/assemble.mjs'
import { boothLines } from '../lib/booth-lines.mjs'
import { decodeFile, runRead, wav16 } from '../lib/clone.mjs'
import { applyAfterRead, applyFiles, beforeApply } from '../lib/clone-apply.mjs'
import { diffLines, gainBetween } from '../lib/clone-incremental.mjs'

const RATE = 48000
const config = { audio: { lead: 0.25, tail: 0.3 }, timeline: { fps: 30, width: 320, height: 180 } }
const cutOf = (voices) => ({ name: 't', beats: voices.map((v, i) => ({ label: `B${i + 1}`, placeholder: 3, ...(v === null ? {} : { voice: v }) })) })
const linesOf = (voices) => boothLines(cutOf(voices), { config })
const decode = (f) => {
  const b = fs.readFileSync(f)
  if (b.readUInt16LE(34) === 24) return Float32Array.from({ length: (b.length - 44) / 3 }, (_, i) => b.readIntLE(44 + i * 3, 3) / 8388607)
  return Float32Array.from({ length: (b.length - 44) / 2 }, (_, i) => b.readInt16LE(44 + i * 2) / 32767)
}
const rms = (x) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / Math.max(1, x.length))
// a line as long as its text is: a changed text is a changed length
const speak = async (_id, body) => wav16(Float32Array.from({ length: Math.round((0.5 + body.text.length / 40) * RATE) }, (_, i) => 0.3 * Math.sin(i / (3 + (body.text.length % 7)))))

function rig({ chain = 'g', settingsKey = 'k1', lufs } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-clone-inc-')))
  const cfg = { cache: path.join(dir, 'cache'), format: 'wav_48000', pronunciation: [], read: { model: 'm', settings: {} } }
  const outDir = path.join(dir, 'audio')
  const files = applyFiles({ outDir, chain })
  fs.mkdirSync(outDir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'video.json'), JSON.stringify({ slug: 'x' }))
  fs.writeFileSync(path.join(dir, 'cut.json'), '{}')
  const calls = { chain: [], transcribe: [], loudnessFix: 0, ran: [], lufs: [] }
  const client = { async voice(id) { return { voice_id: id, name: 'O', category: 'professional' } }, speak }
  const run = (a, { allowFail = false } = {}) => {
    calls.ran.push(a.slice(0, 3).join(' '))
    if (a[1] === 'loudness') { calls.loudnessFix++; writeWav(files.loud, decode(files.chained).map((v) => v * 2)) }
    if (a[1] === 'transcribe') {
      const f = a[2]
      const sec = decode(f).length / RATE
      calls.transcribe.push(+sec.toFixed(2))
      const out = a.includes('--out') ? a[a.indexOf('--out') + 1] : path.dirname(f)
      fs.mkdirSync(out, { recursive: true })
      // the whole reading: one word in each line (named by its text); a stretch: one word of its own
      const words = path.basename(f).startsWith('stretch-')
        ? [{ word: `heard${sec.toFixed(1)}`, start: 0.35, end: sec - 0.35 }]
        : JSON.parse(fs.readFileSync(files.sidecar, 'utf8')).lines.map((l) => ({ word: `w${l.line.length}${l.line[0]}`, start: l.start + 0.1, end: l.end - 0.1 }))
      fs.writeFileSync(path.join(out, `${path.basename(f, '.wav')}.words.json`), JSON.stringify(words))
    }
    if (a[1] === 'script-check') assert.ok(allowFail)
    return { status: 0 }
  }
  const chainRun = (from, to) => { const x = decode(from); calls.chain.push(+(x.length / RATE).toFixed(2)); writeWav(to, x.map((v) => v * 0.5)) }
  const measureLufs = (f) => { calls.lufs.push(f); return lufs ? lufs(calls.lufs.length) : 20 * Math.log10(rms(decode(f)) + 1e-9) }
  const deps = { decode, writeWav, measureLufs, settingsKey }
  const lufsLog = []
  async function apply(voices, { full = false, key = settingsKey, only = null, extra = {} } = {}) {
    // as the owner runs it: --beats names the lines to make, the rest keep the takes they have
    await runRead({ lines: linesOf(voices), cfg, voiceId: 'v', outDir, client, decode, only: only && new Set(only) })
    const sec = fs.existsSync(files.voice) ? decode(files.voice).length / RATE : null
    const before = beforeApply(files, { recordingSec: sec })
    for (const k of ['chain', 'transcribe']) calls[k].length = 0
    calls.loudnessFix = 0; calls.ran.length = 0; calls.lufs.length = 0
    const logs = []
    const r = await applyAfterRead({ root: dir, cutFile: path.join(dir, 'cut.json'), files, chain, short: null, before, lines: linesOf(voices), voiceValue: '~/v.wav', run, chainRun, seconds: (f) => decode(f).length / RATE, deps: { ...deps, settingsKey: key }, full, log: (m) => logs.push(m), ...extra })
    return { ...r, logs, loud: decode(files.loud), words: JSON.parse(fs.readFileSync(files.words, 'utf8')), sidecar: JSON.parse(fs.readFileSync(files.sidecar, 'utf8')) }
  }
  return { dir, files, calls, apply, lufsLog }
}
const at = (side, beat) => side.lines.find((l) => l.beat === beat)
const part = (x, l) => x.slice(l.samples[0], l.samples[1])

test('diffLines: same text and take is kept, the rest is changed or removed', () => {
  const o = [{ file: 'a', line: 'one', take: '1', start: 0, end: 1 }, { file: 'b', line: 'two', take: '1', start: 1.6, end: 2.6 }, { file: 'c', line: 'three', take: '1', start: 3.2, end: 4.2 }]
  const n = [o[0], { file: 'x', line: 'two new', take: '9', start: 1.6, end: 3.6 }, { ...o[2], start: 4.2, end: 5.2 }]
  const d = diffLines(o, n)
  assert.deepEqual(d.kept, [{ i: 0, j: 0 }, { i: 2, j: 2 }])
  assert.deepEqual(d.changed, [1])
  assert.deepEqual(d.removed, [1])
  // another take under the same file name is a changed line
  assert.deepEqual(diffLines([o[0]], [{ ...o[0], take: '2' }]).changed, [0])
})

test('a one-line change chains, levels and hears only that line, and keeps every other line as it was', async () => {
  const a = rig()
  const first = await a.apply(['One here.', 'Two here.', 'Three here.', 'Four here.'])
  assert.equal(a.calls.loudnessFix, 1)
  assert.ok(a.calls.transcribe.length === 1 && a.calls.transcribe[0] > 3, 'the first apply is the full one')
  assert.ok(Math.abs(JSON.parse(fs.readFileSync(a.files.lines, 'utf8')).gainDb - 6.02) < 0.05)
  const sideBefore = first.sidecar
  const second = await a.apply(['One here.', 'Two changed to something longer here.', 'Three here.', 'Four here.'], { only: [2] })
  assert.equal(a.calls.loudnessFix, 0, 'no whole-file loudness fix')
  assert.equal(a.calls.chain.length, 1)
  assert.ok(a.calls.chain[0] < 3, `only the stretch is chained (${a.calls.chain[0]} s)`)
  assert.equal(a.calls.transcribe.length, 1)
  assert.ok(a.calls.transcribe[0] < 3, `only the stretch is transcribed (${a.calls.transcribe[0]} s)`)
  assert.ok(!a.calls.ran.includes('audio loudness'))
  // lines 1, 3, 4 are the old samples (line 3 and 4 moved later), line 2 is the new reading at the gain already applied
  for (const b of [1, 3, 4]) assert.deepEqual(part(second.loud, at(second.sidecar, b)), part(first.loud, at(sideBefore, b)), `beat ${b}`)
  const raw = decode(a.files.raw)
  const fresh = part(second.loud, at(second.sidecar, 2))
  const want = part(raw, at(second.sidecar, 2))
  assert.ok(fresh.every((v, i) => Math.abs(v - want[i]) < 1e-4), 'chain x0.5 then gain x2 = the raw line')
  assert.ok(second.loud.length > first.loud.length)
  // the chained file moves with it, so the next apply has a right one to read the gain from
  assert.equal(decode(a.files.chained).length, second.loud.length)
  // words: kept lines keep theirs (moved), the changed one has the new transcript
  assert.equal(second.words.length, 4)
  assert.deepEqual(second.words.map((w) => w.word.startsWith('heard')), [false, true, false, false])
  assert.deepEqual([0, 2, 3].map((k) => second.words[k].word), [0, 2, 3].map((k) => first.words[k].word))
  const shift = at(second.sidecar, 3).start - at(sideBefore, 3).start
  assert.ok(shift > 0.1)
  assert.ok(Math.abs((second.words[2].start - first.words[2].start) - shift) < 0.002)
  assert.ok(second.words[1].start >= at(second.sidecar, 2).start - 0.05 && second.words[1].end <= at(second.sidecar, 2).end + 0.05)
  assert.ok(second.logs.some((l) => /incremental: 1 of 4 lines changed/.test(l)))
})

test('the incremental file is the file a full apply makes (within one 24-bit step), and its words are right', async () => {
  const v2 = ['One here.', 'Two changed to something longer here.', 'Three here.']
  const a = rig()
  await a.apply(['One here.', 'Two here.', 'Three here.'])
  const inc = await a.apply(v2, { only: [2] })
  const b = rig()
  const full = await b.apply(v2)
  assert.equal(inc.loud.length, full.loud.length)
  assert.ok(inc.loud.every((v, i) => Math.abs(v - full.loud[i]) < 1e-5))
})

test('a removed line leaves the others as they were; only a changed length moves what follows', async () => {
  const a = rig()
  const first = await a.apply(['One here.', 'Two here.', 'Three here.'])
  const second = await a.apply(['One here.', null, 'Three here.'], { only: [1] })
  assert.equal(a.calls.chain.length, 0)
  assert.equal(a.calls.transcribe.length, 0)
  assert.equal(second.words.length, 2)
  assert.ok(second.loud.length < first.loud.length, 'the reading is the shorter by the line')
  assert.deepEqual(part(second.loud, at(second.sidecar, 3)), part(first.loud, at(first.sidecar, 3)))
  // a new line of the same length in the place of the old one moves nothing after it
  const third = await a.apply(['One here.', 'Zed here.', 'Three here.'], { only: [2] })
  assert.equal(third.loud.length, first.loud.length)
  assert.equal(at(third.sidecar, 3).start, at(first.sidecar, 3).start)
})

test('it falls back to the full rebuild with one line saying why', async () => {
  const cases = [
    ['no previous file', async (a) => { await a.apply(['One here.', 'Two here.']); fs.rmSync(a.files.loud); return a.apply(['One here.', 'Twenty here.']) }, /no levelled file/],
    ['settings changed', async (a) => { await a.apply(['One here.', 'Two here.']); return a.apply(['One here.', 'Twenty here.'], { key: 'k2' }) }, /settings changed/],
    ['--full', async (a) => { await a.apply(['One here.', 'Two here.']); return a.apply(['One here.', 'Twenty here.'], { full: true }) }, /--full/],
    ['first apply', async (a) => a.apply(['One here.', 'Two here.']), /no earlier apply/],
  ]
  for (const [name, go, why] of cases) {
    const a = rig()
    const r = await go(a)
    const lines = r.logs.filter((l) => /^full rebuild:/.test(l))
    assert.equal(lines.length, 1, name)
    assert.match(lines[0], why, name)
    assert.equal(a.calls.loudnessFix, 1, name)
  }
})

test('a whole-file loudness that moved more than 0.5 LU is a note', async () => {
  const a = rig({ lufs: (n) => (n === 1 ? -16 : -15.2) })
  await a.apply(['One here.', 'Two here.'])
  const r = await a.apply(['One here.', 'Twenty here.'])
  assert.ok(r.notes.some((n) => /loudness moved by 0\.8 LU/.test(n)), r.notes.join('|'))
  const calm = rig({ lufs: (n) => (n === 1 ? -16 : -15.9) })
  await calm.apply(['One here.', 'Two here.'])
  assert.ok(!(await calm.apply(['One here.', 'Twenty here.'])).notes.some((n) => /loudness moved/.test(n)))
})

test('each line is stored with its words relative to its start, and the gain is stored', async () => {
  const a = rig()
  await a.apply(['One here.', 'Two here.', 'Three here.'])
  const saved = JSON.parse(fs.readFileSync(a.files.lines, 'utf8'))
  assert.ok(Math.abs(saved.gainDb - 6.02) < 0.05)
  saved.lines.forEach((l) => { assert.equal(l.words.length, 1); assert.ok(l.words[0].start >= 0 && l.words[0].end <= l.end - l.start + 0.01, 'relative to the line') })
})

test('a note with no gain: it is measured once from the files, stored, and the apply stays incremental', async () => {
  for (const chain of ['g', null]) {
    const a = rig({ chain })
    await a.apply(['One here.', 'Two here.', 'Three here.'])
    const saved = JSON.parse(fs.readFileSync(a.files.lines, 'utf8'))
    delete saved.gainDb
    saved.lines.forEach((l) => delete l.words)
    fs.writeFileSync(a.files.lines, JSON.stringify(saved))
    const r = await a.apply(['One here.', 'Two changed to something longer here.', 'Three here.'], { only: [2] })
    assert.ok(r.logs.some((l) => /incremental: 1 of 3/.test(l)), `${chain}: ${r.logs.join('|')}`)
    assert.equal(a.calls.loudnessFix, 0)
    assert.equal(a.calls.transcribe.length, 1)
    assert.ok(a.calls.transcribe[0] < 3)
    assert.ok(Math.abs(JSON.parse(fs.readFileSync(a.files.lines, 'utf8')).gainDb - 6.02) < 0.05, `stored (${chain})`)
  }
})

test('a full rebuild without a chain stores the gain too', async () => {
  const a = rig({ chain: null })
  await a.apply(['One here.', 'Two here.'])
  assert.ok(Math.abs(JSON.parse(fs.readFileSync(a.files.lines, 'utf8')).gainDb - 6.02) < 0.05)
})

test('gainBetween: a moving-gain levelled file (no linear fit) still gives its level, silence gives null', () => {
  const c = Float32Array.from({ length: 4800 }, (_, i) => 0.1 * Math.sin(i / 7))
  const shifted = Float32Array.from({ length: 4800 }, (_, i) => 0.2 * Math.sin(i / 7 + 2.5))
  assert.ok(Math.abs(gainBetween(c, shifted) - 6.02) < 0.1)
  assert.ok(Math.abs(gainBetween(c, c.map((v) => v * 2)) - 6.02) < 0.01)
  assert.equal(gainBetween(c, new Float32Array(4800)), null)
})
