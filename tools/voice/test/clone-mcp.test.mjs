// The MCP path of yt voice clone read: the jobs list, the import of saved files into the cache, the API as a choice only.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { boothLines } from '../lib/booth-lines.mjs'
import { runRead } from '../lib/clone.mjs'
import { buildJobs, importInbox, inboxDir, inboxFile, mcpSettings } from '../lib/clone-mcp.mjs'

const RATE = 48000
const config = { audio: { lead: 0.25, tail: 0.3 }, timeline: { fps: 30, width: 320, height: 180 } }
const cut = { name: 't', beats: [
  { label: 'A', placeholder: 3, voice: 'First line.' },
  { label: 'B', placeholder: 3, voice: 'Second line.' },
] }
const lines = boothLines(cut, { config })
const settings = { stability: 0.7, similarity_boost: 0.85, style: 0 }
const mk = () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-mcp-')))
  return { cfg: { cache: path.join(dir, 'cache'), format: 'wav_48000', read: { model: 'eleven_v4', settings } }, outDir: path.join(dir, 'audio') }
}
const wavBytes = () => {
  const n = RATE
  const d = Buffer.alloc(n * 2)
  for (let i = 0; i < n; i++) d.writeInt16LE(Math.round(8000 * Math.sin(i / 20)), i * 2)
  const h = Buffer.alloc(44)
  h.write('RIFF', 0); h.writeUInt32LE(36 + d.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16)
  h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(RATE, 24); h.writeUInt32LE(RATE * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34)
  h.write('data', 36); h.writeUInt32LE(d.length, 40)
  return Buffer.concat([h, d])
}
const decode = (f) => { const b = fs.readFileSync(f); const w = b.readUInt16LE(34) === 24 ? 3 : 2; return Float32Array.from({ length: (b.length - 44) / w }, (_, i) => (w === 3 ? b.readIntLE(44 + i * 3, 3) / 8388607 : b.readInt16LE(44 + i * 2) / 32767)) }
const noClient = { voice() { throw new Error('API used') }, speak() { throw new Error('API used') } }
const copyConvert = (from, to) => fs.copyFileSync(from, to)

test('mcpSettings: stability and similarity pass; style 0 is fine, a non-zero style is named as unsupported', () => {
  assert.deepEqual(mcpSettings({ stability: 0.7, similarity_boost: 0.85, style: 0 }), { settings: { stability: 0.7, similarity: 0.85 }, unsupported: [] })
  assert.deepEqual(mcpSettings({ stability: 0.5, style: 0.3, use_speaker_boost: true }).unsupported, ['style', 'use_speaker_boost'])
})

test('jobs mode: lists every line to make with its key and save path, sends nothing, no API call', async () => {
  const { cfg, outDir } = mk()
  const r = await runRead({ lines, cfg, voiceId: 'v1', pron: {}, outDir, client: noClient, mcp: { mode: 'jobs' } })
  assert.equal(r.jobs.jobs.length, 2)
  assert.deepEqual(r.jobs.voice_settings, { stability: 0.7, similarity: 0.85 })
  assert.equal(r.jobs.model, 'eleven_v4')
  assert.equal(r.jobs.jobs[0].text, 'First line.')
  assert.equal(r.jobs.jobs[0].save_as, path.join(inboxDir(outDir), r.jobs.jobs[0].key))
  assert.equal(fs.existsSync(cfg.cache), false)
})

test('jobs mode: a cached line is not listed; a line with dictionary rules is API only', () => {
  const items = [
    { line: { n: 1, beat: 1 }, key: 'aaaa', body: { text: 'x' }, rules: null },
    { line: { n: 2, beat: 2 }, key: 'bbbb', body: { text: 'y' }, rules: 'h' },
  ]
  const d = buildJobs({ toMake: items, voiceId: 'v', cfg: { read: { model: 'm', settings } }, outDir: '/o' })
  assert.deepEqual(d.jobs.map((j) => j.n), [1])
  assert.deepEqual(d.apiOnly.map((j) => j.n), [2])
})

test('import mode: saved files become cache files, the reading is written, the API is never called', async () => {
  const { cfg, outDir } = mk()
  const { jobs } = (await runRead({ lines, cfg, voiceId: 'v1', pron: {}, outDir, client: noClient, mcp: { mode: 'jobs' } })).jobs && { jobs: (await runRead({ lines, cfg, voiceId: 'v1', pron: {}, outDir, client: noClient, mcp: { mode: 'jobs' } })).jobs }
  fs.mkdirSync(inboxDir(outDir), { recursive: true })
  for (const j of jobs.jobs) fs.writeFileSync(`${j.save_as}.wav`, wavBytes())
  const r = await runRead({ lines, cfg, voiceId: 'v1', pron: {}, outDir, client: noClient, decode, mcp: { mode: 'import', convert: copyConvert } })
  assert.equal(r.wrote, path.join(outDir, 'voice-clone.wav'))
  assert.equal(fs.readdirSync(cfg.cache).filter((f) => f.endsWith('.wav')).length, 2)
  // a second plain read finds both cached and sends nothing
  const again = await runRead({ lines, cfg, voiceId: 'v1', pron: {}, outDir, client: noClient, decode })
  assert.deepEqual([again.made, again.cached], [0, 2])
})

test('import mode: a line missing from the inbox stops the run unless the API is allowed', async () => {
  const { cfg, outDir } = mk()
  const jobs = (await runRead({ lines, cfg, voiceId: 'v1', pron: {}, outDir, client: noClient, mcp: { mode: 'jobs' } })).jobs
  fs.mkdirSync(inboxDir(outDir), { recursive: true })
  fs.writeFileSync(`${jobs.jobs[0].save_as}.mp3`, wavBytes())
  await assert.rejects(() => runRead({ lines, cfg, voiceId: 'v1', pron: {}, outDir, client: noClient, decode, mcp: { mode: 'import', convert: copyConvert } }), /1 line\(s\) not in the MCP inbox \(2\).*--allow-api/)
  // the imported line stays cached; with --allow-api only the missing one goes to the API
  const calls = []
  const client = { async voice(id) { return { voice_id: id, category: 'cloned' } }, async speak(id, body) { calls.push(body.text); return wavBytes() } }
  const r = await runRead({ lines, cfg, voiceId: 'v1', pron: {}, outDir, client, decode, mcp: { mode: 'import', convert: copyConvert, allowApi: true } })
  assert.deepEqual(calls, ['Second line.'])
  assert.ok(r.wrote)
})

test('inboxFile and importInbox: any extension, .part ignored, a bad file names the line and leaves no part', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-inbox-'))
  fs.writeFileSync(path.join(dir, 'k1.mp3'), 'x')
  fs.writeFileSync(path.join(dir, 'k2.mp3.part'), 'x')
  assert.equal(inboxFile(dir, 'k1'), path.join(dir, 'k1.mp3'))
  assert.equal(inboxFile(dir, 'k2'), null)
  const outDir = path.dirname(dir)
  fs.mkdirSync(path.join(outDir, 'mcp-inbox'), { recursive: true })
  fs.writeFileSync(path.join(outDir, 'mcp-inbox', 'k1.mp3'), 'bad')
  const it = { line: { n: 7 }, key: 'k1', file: path.join(dir, 'c', 'k1.wav') }
  assert.throws(() => importInbox({ toMake: [it], outDir, convert: () => { throw new Error('could not read') } }), /line 7: could not read/)
  assert.equal(fs.existsSync(`${it.file}.part`), false)
})
