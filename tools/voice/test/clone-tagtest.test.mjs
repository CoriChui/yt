import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { boothLines } from '../lib/booth-lines.mjs'
import { wav16 } from '../lib/clone.mjs'
import { bracket, tagTest, tagtestName } from '../lib/clone-tagtest.mjs'

const config = { audio: { lead: 0.25, tail: 0.3 }, timeline: { fps: 30, width: 320, height: 180 } }
const raw = { beats: [
  { label: 'A', placeholder: 3, voice: 'It worked?' },
  { label: 'B', placeholder: 3, voice: 'Really!' },
  { label: 'C', placeholder: 3, voice: 'Done.' },
] }
const lines = boothLines(raw, { config })
const voiceId = 'owner-clone'
function setup() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-tagtest-')))
  const cfg = { cache: path.join(dir, 'cache'), format: 'wav_48000', pronunciation: [], read: { model: 'eleven_v4', settings: { stability: 0.7 }, deliveryTag: '[deadpan]' } }
  const sent = []
  const client = {
    voice: async () => ({ category: 'cloned', name: 'Owner' }),
    speak: async (_id, body) => { sent.push(body.text); return wav16(new Float32Array(48000).fill(0.2)) },
  }
  const decode = (f) => {
    const b = fs.readFileSync(f)
    return Float32Array.from({ length: (b.length - 44) / 2 }, (_, i) => b.readInt16LE(44 + i * 2) / 32768)
  }
  return { dir, cfg, sent, client, decode, outDir: path.join(dir, 'audio') }
}

test('tags are bracketed and the file is named by beats and tags', () => {
  assert.equal(bracket('deadpan'), '[deadpan]')
  assert.equal(bracket('[flatly]'), '[flatly]')
  assert.equal(tagtestName([1, 3], ['deadpan', 'flatly']), 'tagtest-b1-3-deadpan-flatly.wav')
})

test('a dry run lists the order and counts characters, and sends nothing', async () => {
  const s = setup()
  const r = await tagTest({ lines, beats: [1, 3], tags: ['deadpan', 'flatly'], cfg: s.cfg, voiceId, outDir: s.outDir, dryRun: true, client: s.client })
  assert.deepEqual(r.order.map((o) => `${o.beat}:${o.tag}`), ['1:deadpan', '1:flatly', '3:deadpan', '3:flatly'])
  assert.equal(r.toMake, 4)
  assert.equal(r.chars, '[deadpan] It worked?'.length + '[flatly] It worked?'.length + '[deadpan] Done.'.length + '[flatly] Done.'.length)
  assert.deepEqual(s.sent, [])
  assert.ok(!fs.existsSync(s.outDir))
})

test('every beat is said with every tag in order, the wav joins them with 0.8 s gaps, a repeat is cached', async () => {
  const s = setup()
  const args = { lines, beats: [1, 2], tags: ['deadpan', 'dryly'], cfg: s.cfg, voiceId, outDir: s.outDir, client: s.client, decode: s.decode }
  const r = await tagTest(args)
  assert.deepEqual(s.sent, ['[deadpan] It worked?', '[dryly] It worked?', '[deadpan] Really!', '[dryly] Really!'])
  assert.equal(r.file, path.join(s.outDir, 'tagtest-b1-2-deadpan-dryly.wav'))
  const b = fs.readFileSync(r.file)
  const samples = (b.length - 44) / 3
  assert.ok(samples > 3 * 0.8 * 48000 && samples < 3 * 0.8 * 48000 + 4 * 1.2 * 48000, String(samples))
  const again = await tagTest(args)
  assert.equal(s.sent.length, 4)
  assert.ok(again.order.every((o) => o.cached))
})

test('a beat with no line is refused', async () => {
  const s = setup()
  await assert.rejects(tagTest({ lines, beats: [9], tags: ['x'], cfg: s.cfg, voiceId, outDir: s.outDir, dryRun: true, client: s.client }), /beat 9 has no voice line/)
})
