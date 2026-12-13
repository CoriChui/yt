// Delivery belongs to the service request. The cut and every text artifact keep the owner's words.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { validate } from '../../core/lib/validate.mjs'
import { voiceoverScript } from '../../audio/lib/script.mjs'
import { honesty } from '../../roughcut/lib/honesty.mjs'
import { boothLines } from '../lib/booth-lines.mjs'
import { cloneConfig } from '../lib/clone-vendor.mjs'
import { readItems, runRead, wav16 } from '../lib/clone.mjs'
import { makeTakes, useTake } from '../lib/clone-takes.mjs'
import { applyAfterRead, applyFiles } from '../lib/clone-apply.mjs'

const config = { audio: { lead: 0.25, tail: 0.3 }, timeline: { fps: 30, width: 320, height: 180 } }
const raw = { beats: [
  { label: 'A', placeholder: 3, voice: 'It worked?' },
  { label: 'B', placeholder: 3, voice: 'Really!', voiceTag: '[flatly]' },
  { label: 'C', placeholder: 3, voice: 'Done.', voiceTag: '' },
] }
const lines = boothLines(raw, { config }).map((l) => ({ ...l, ...(raw.beats[l.beat - 1].voiceTag !== undefined ? { voiceTag: raw.beats[l.beat - 1].voiceTag } : {}) }))
const read = { model: 'eleven_v4', settings: { stability: 0.7, style: 0 }, deliveryTag: '[deadpan]', flatEnds: true }
const voiceId = 'owner-clone'
const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-delivery-')))
function setup() {
  const dir = tmp()
  const cfg = { cache: path.join(dir, 'cache'), format: 'wav_48000', pronunciation: [], read }
  const sent = []
  const client = {
    voice: async () => ({ category: 'cloned', name: 'Owner' }),
    speak: async (_id, body) => { sent.push(body); return wav16(new Float32Array(4800).fill(0.2)) },
  }
  const decode = (f) => {
    const b = fs.readFileSync(f)
    const bytes = b.readUInt16LE(34) / 8
    return Float32Array.from({ length: (b.length - 44) / bytes }, (_, i) => b.readIntLE(44 + i * bytes, bytes) / (2 ** (bytes * 8 - 1)))
  }
  return { dir, cfg, sent, lines, voiceId, outDir: path.join(dir, 'audio'), client, decode }
}
const side = (s) => JSON.parse(fs.readFileSync(path.join(s.outDir, 'voice-clone.json'), 'utf8'))

test('delivery config defaults off and preserves explicit values', () => {
  const none = cloneConfig({}).read
  assert.equal(none.deliveryTag, '')
  assert.equal(none.flatEnds, false)
  assert.deepEqual(cloneConfig({ voice: { clone: { read } } }).read, read)
})

test('schemas accept delivery settings and a beat override, and reject wrong types', () => {
  const video = (r) => ({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, voice: { clone: { read: r } } })
  assert.deepEqual(validate('video', video(read)), [])
  assert.deepEqual(validate('cut', raw), [])
  assert.match(validate('video', video({ deliveryTag: false })).join(), /deliveryTag.*string/)
  assert.match(validate('video', video({ flatEnds: 'true' })).join(), /flatEnds.*boolean/)
  assert.match(validate('cut', { beats: [{ ...raw.beats[0], voiceTag: 7 }] }).join(), /voiceTag.*string/)
})

test('requests prepend the effective tag after pronunciation and flatten only the final punctuation', () => {
  const s = setup()
  const before = structuredClone(lines)
  const items = readItems({ ...s, pron: { worked: 'wurkt', deadpan: 'wrong' } })
  assert.deepEqual(items.map((it) => it.body.text), ['[deadpan] It wurkt.', '[flatly] Really.', 'Done.'])
  assert.equal(items[0].body.next_text, 'Really!')
  assert.equal(items[1].body.previous_text, 'It wurkt?')
  assert.deepEqual(lines, before)
  assert.deepEqual(items[0].body.voice_settings, { stability: 0.7, style: 0 })
  for (const [text, want] of [['Why? Still!', 'Why? Still.'], ['Why?!  ', 'Why.  '], ['Plain', 'Plain'], ['Wait...', 'Wait...']]) {
    assert.equal(readItems({ ...s, lines: [{ ...lines[0], text }] })[0].body.text, `[deadpan] ${want}`)
  }
})

test('delivery changes cache keys while omitted settings keep existing keys', () => {
  const s = setup()
  const items = (r) => readItems({ ...s, cfg: { ...s.cfg, read: r } })
  const plain = { model: read.model, settings: read.settings }
  assert.deepEqual(items(plain).map((it) => it.key), items({ ...plain, deliveryTag: '', flatEnds: false }).map((it) => it.key))
  assert.notEqual(items(read)[0].key, items({ ...read, deliveryTag: '[flatly]' })[0].key)
  assert.notEqual(items(read)[0].key, items({ ...read, flatEnds: false })[0].key)
  assert.equal(items(read)[1].key, items({ ...read, deliveryTag: '[flatly]' })[1].key, 'the beat override wins')
})

test('read sends delivery once and keeps original text in the sidecar', async () => {
  const s = setup()
  const before = structuredClone(raw)
  assert.equal((await runRead(s)).made, 3)
  assert.deepEqual(s.sent.map((b) => b.text), ['[deadpan] It worked.', '[flatly] Really.', 'Done.'])
  assert.deepEqual(side(s).lines.map((l) => l.line), lines.map((l) => l.text))
  assert.doesNotMatch(JSON.stringify(side(s)), /\[deadpan\]|\[flatly\]/)
  assert.deepEqual(raw, before)
  s.sent.length = 0
  assert.equal((await runRead(s)).cached, 3)
  assert.equal(s.sent.length, 0)
})

test('default delivery reuses a partial reading saved before delivery settings existed', async () => {
  const s = setup()
  const base = { ...s, lines: lines.map(({ voiceTag, ...l }) => l), cfg: { ...s.cfg, read: { model: read.model, settings: read.settings } } }
  await runRead(base)
  assert.ok(side(s).lines.every((l) => !Object.hasOwn(l, 'delivery')))
  s.sent.length = 0
  const r = await runRead({ ...base, only: new Set([1]), cfg: { ...base.cfg, read: { ...base.cfg.read, deliveryTag: '', flatEnds: false } } })
  assert.equal(r.made, 0)
  assert.equal(s.sent.length, 0)
})

test('delivery tags do not select pronunciation rules and survive a retry without context', async () => {
  const s = setup()
  const it = readItems({ ...s, cfg: { ...s.cfg, pronunciation: [{ word: 'deadpan', alias: 'wrong' }] } })[0]
  assert.equal(it.rules, null)
  let calls = 0
  s.client.speak = async (_id, body) => {
    s.sent.push(body)
    if (++calls === 1) throw Object.assign(new Error('context refused'), { status: 422 })
    return wav16(new Float32Array(4800).fill(0.2))
  }
  await runRead(s)
  assert.equal(s.sent[0].text, '[deadpan] It worked.')
  assert.equal(s.sent[1].text, s.sent[0].text)
  assert.equal(s.sent[1].next_text, undefined)
})

for (const change of ['tag', 'remove tag', 'flatEnds', 'beat override']) {
  test(`a partial read notices a changed ${change} and keeps the other takes`, async () => {
    const s = setup()
    await runRead(s)
    const before = side(s)
    s.sent.length = 0
    const next = { ...s, cfg: { ...s.cfg, read: { ...read } }, lines: structuredClone(lines), only: new Set([1]) }
    if (change === 'tag') next.cfg.read.deliveryTag = '[flatly]'
    if (change === 'remove tag') next.cfg.read.deliveryTag = ''
    if (change === 'flatEnds') next.cfg.read.flatEnds = false
    if (change === 'beat override') next.lines[0].voiceTag = '[flatly]'
    assert.equal((await runRead({ ...next, dryRun: true })).toMake, 1)
    assert.equal((await runRead(next)).made, 1)
    assert.equal(s.sent.length, 1)
    assert.deepEqual(side(s).lines.slice(1), before.lines.slice(1))
    assert.equal(side(s).lines[0].line, 'It worked?')
    assert.equal((await runRead(next)).made, 0)
    assert.equal(s.sent.length, 1)
  })
}

test('takes send delivery, reject an old delivery, and never relabel an old reading as the new delivery', async () => {
  const s = setup()
  await runRead(s)
  const first = await makeTakes({ ...s, beat: 1, n: 1 })
  assert.equal(s.sent.at(-1).text, '[deadpan] It worked.')
  assert.ok(first.takes.every((t) => t.text === 'It worked?'))
  const changed = { ...s, cfg: { ...s.cfg, read: { ...read, deliveryTag: '[flatly]' } } }
  assert.throws(() => useTake({ ...changed, beat: 1, n: first.takes.at(-1).n }), /another text or other rules/)
  const next = await makeTakes({ ...changed, beat: 1, n: 1 })
  assert.equal(next.takes.length, 1, 'the old saved reading cannot become a take of the new delivery')
  assert.equal(next.takes[0].seed, 2)
  useTake({ ...changed, beat: 1, n: next.takes[0].n })
  s.sent.length = 0
  await runRead({ ...changed, only: new Set([1]), recut: new Set([1]) })
  assert.equal(s.sent.length, 0)
  assert.equal(side(s).lines[0].line, 'It worked?')
})

test('apply keeps tags out of script, script-check input, captions, transcripts and honesty checks', async () => {
  const s = setup()
  await runRead(s)
  const short = { name: 'demo', dir: path.join(s.dir, 'short') }
  fs.mkdirSync(short.dir)
  const files = applyFiles({ outDir: s.outDir, short })
  fs.copyFileSync(files.raw, files.loud)
  const heard = lines.map((l, i) => ({ word: l.text, start: i * 0.7, end: i * 0.7 + 0.1 }))
  const run = (a) => {
    if (a[1] === 'transcribe') fs.writeFileSync(files.words, JSON.stringify(heard))
    if (a[1] === 'script-check') assert.equal(fs.readFileSync(a[3], 'utf8'), 'It worked?\n\nReally!\n\nDone.\n')
    return { status: 0 }
  }
  const before = { lines: side(s).lines, words: heard }
  await applyAfterRead({ root: s.dir, cutFile: path.join(short.dir, 'cut.json'), files, short, before, lines, run, seconds: () => side(s).sec })
  for (const f of [files.script, files.words, files.srt, files.txt, files.lines]) {
    assert.doesNotMatch(fs.readFileSync(f, 'utf8'), /deadpan|flatly/)
  }
  const plain = { ...raw, beats: raw.beats.map(({ voiceTag, ...b }) => b) }
  assert.deepEqual(voiceoverScript(raw, { config }), voiceoverScript(plain, { config }))
  assert.deepEqual(honesty(raw, { config }), honesty(plain, { config }))
  const illustrated = { beats: [{ src: 'picture', dur: 3, voice: 'It worked?', evidence: 'illustration', voiceTag: '[illustration]' }] }
  assert.match(honesty(illustrated, { config }).join(), /an illustration must say "illustration"/)
})

test('read, takes and apply CLI pass per-beat tags through without editing the cut', () => {
  const s = setup()
  fs.writeFileSync(path.join(s.dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, paths: { output: s.outDir }, voice: { clone: { voiceId, cache: s.cfg.cache, read } } }))
  const text = JSON.stringify(raw)
  fs.writeFileSync(path.join(s.dir, 'cut.json'), text)
  const yt = new URL('../../yt/yt.mjs', import.meta.url).pathname
  for (const args of [['read'], ['takes', '--beat', '2', '-n', '1'], ['apply']]) {
    const r = spawnSync(process.execPath, [yt, 'voice', 'clone', ...args, '--dry-run'], { cwd: s.dir, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
    assert.equal(r.status, 0, r.stderr)
    const chars = args[0] === 'takes' ? '[flatly] Really.'.length : '[deadpan] It worked.[flatly] Really.Done.'.length
    assert.match(r.stdout, new RegExp(`\\(${chars} characters\\)`))
    assert.equal(fs.readFileSync(path.join(s.dir, 'cut.json'), 'utf8'), text)
  }
})
