// yt voice clone revoice with a stubbed voice service: each piece of the booth reading comes back late and quieter, and
// the result keeps the piece's start, length and level. No network, no real key.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { writeWav } from '../lib/assemble.mjs'
import { fitPiece, runRevoice, wav16 } from '../lib/clone.mjs'

const RATE = 48000
const cfg = (dir) => ({ cache: path.join(dir, 'cache'), format: 'wav_48000', revoice: { model: 'eleven_multilingual_sts_v2', settings: { stability: 0.65, similarity_boost: 0.55, style: 0, use_speaker_boost: false } } })
const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-revoice-')))
const parse16 = (b) => Float32Array.from({ length: (b.length - 44) / 2 }, (_, i) => b.readInt16LE(44 + i * 2) / 32767)
const decode = (file) => parse16(fs.readFileSync(file))

/** A tone with a rising and falling loudness, so the loudness curve has a shape to line up on. */
function tone(sec, amp = 0.3, f = 220) {
  const n = Math.round(sec * RATE)
  return Float32Array.from({ length: n }, (_, i) => amp * Math.sin(Math.PI * i / n) ** 2 * Math.sin(2 * Math.PI * f * i / RATE))
}

const rms = (x) => Math.sqrt(x.reduce((a, v) => a + v * v, 0) / Math.max(1, x.length))
const db = (x) => 20 * Math.log10(rms(x) + 1e-12)
const onset = (x, floor = 0.02) => x.findIndex((v) => Math.abs(v) > floor)

/** The track: 0.5 s silence, piece 1 (1.2 s), 0.6 s silence, piece 2 (0.9 s), 0.5 s silence. */
function track() {
  const parts = [new Float32Array(0.5 * RATE), tone(1.2, 0.3), new Float32Array(0.6 * RATE), tone(0.9, 0.15, 330), new Float32Array(0.5 * RATE)]
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0))
  let o = 0
  for (const p of parts) { out.set(p, o); o += p.length }
  return out
}
const pieces = [{ lines: [1, 2], at: 0.5, sec: 1.2 }, { lines: [3], at: 2.3, sec: 0.9 }]
const booth = { lines: [{ n: 1, beat: 1, label: 'A', text: 'One,' }, { n: 2, beat: 2, label: 'B', text: 'two.' }, { n: 3, beat: 4, label: 'D', text: 'Three.' }] }

/** The stub service: the piece back 20 ms late, 6 dB quieter and 40 ms longer. */
function stubClient({ category = 'cloned' } = {}) {
  const calls = []
  return {
    calls,
    client: {
      async voice(id) { calls.push({ what: 'voice', id }); return { category } },
      async revoice(id, wav, opts, format) {
        calls.push({ what: 'revoice', id, opts, format, bytes: wav.length })
        const x = parse16(wav)
        const late = new Float32Array(Math.round(0.02 * RATE) + x.length + Math.round(0.02 * RATE))
        for (let i = 0; i < x.length; i++) late[Math.round(0.02 * RATE) + i] = x[i] * 0.5
        return wav16(late)
      },
    },
  }
}

test('fitPiece: lined up by the loudness curve, cut to the original length, at the original level, with 10 ms fades', () => {
  const orig = tone(1.2)
  const got = new Float32Array(orig.length + 0.05 * RATE)
  got.set(orig.map((v) => v * 0.5), Math.round(0.03 * RATE))
  const v = fitPiece(orig, got, RATE)
  assert.equal(v.length, orig.length)
  assert.ok(Math.abs(db(v) - db(orig)) < 0.5, `${db(v)} vs ${db(orig)}`)
  assert.ok(Math.abs(onset(v) - onset(orig)) <= 0.01 * RATE, `${onset(v)} vs ${onset(orig)}`)
  assert.equal(v[0], 0)
  assert.ok(Math.abs(v[v.length - 1]) < 1e-6)
})

test('fitPiece: near silence back is never lifted past the gain cap; over it the piece fails, naming the gain', () => {
  const orig = tone(1.2)
  const near = orig.map((v) => v * 10 ** (-30 / 20))
  assert.throws(() => fitPiece(orig, near, RATE), /near silence.*\+30\.\d dB.*12 dB.*voice\.clone\.revoice\.maxGainDb/)
  assert.throws(() => fitPiece(orig, near, RATE, { maxGainDb: 20 }), /20 dB/)
  // under the cap is fine
  const v = fitPiece(orig, near, RATE, { maxGainDb: 40 })
  assert.ok(Math.abs(db(v) - db(orig)) < 0.5)
})

test('runRevoice: a piece that comes back near silent fails with its time and lines', async () => {
  const dir = tmp()
  const s = stubClient()
  s.client.revoice = async (id, wav) => wav16(parse16(wav).map((v) => v * 0.001))
  await assert.rejects(runRevoice({ samples: track(), pieces, booth, cfg: cfg(dir), voiceId: 'v1', outDir: path.join(dir, 'audio'), client: s.client, decode }), /the piece at 0\.50 s \(lines 1, 2\): the clone sent back near silence/)
})

test('runRevoice: each piece keeps its start, its length and its level within 0.5 dB; silent between pieces', async () => {
  const dir = tmp()
  const samples = track()
  const s = stubClient()
  const r = await runRevoice({ samples, pieces, booth, cfg: cfg(dir), voiceId: 'v1', outDir: path.join(dir, 'audio'), client: s.client, decode })
  assert.deepEqual([r.made, r.cached], [2, 0])
  const out = decode16le24(fs.readFileSync(r.wrote))
  assert.equal(out.length, samples.length)
  for (const p of pieces) {
    const a = Math.round(p.at * RATE)
    const b = a + Math.round(p.sec * RATE)
    const o = out.subarray(a, b)
    const i = samples.subarray(a, b)
    assert.ok(Math.abs(db(o) - db(i)) < 0.5, `level ${db(o)} vs ${db(i)}`)
    assert.ok(Math.abs(onset(o) - onset(i)) <= 0.01 * RATE, `start ${onset(o)} vs ${onset(i)}`)
  }
  assert.equal(rms(out.subarray(0, 0.5 * RATE)), 0)
  assert.equal(rms(out.subarray(1.7 * RATE, 2.3 * RATE)), 0)
  assert.deepEqual(s.calls.map((c) => c.what), ['voice', 'revoice', 'revoice'])
  assert.deepEqual(s.calls[1].opts, cfg(dir).revoice)
  assert.equal(s.calls[1].format, 'wav_48000')
  const side = JSON.parse(fs.readFileSync(path.join(dir, 'audio', 'voice-revoiced.json'), 'utf8'))
  assert.equal(side.clone, true)
  assert.equal(side.mode, 'revoice')
  assert.deepEqual(side.lines.map((l) => [l.n, l.beat, l.label, l.line, l.start, l.end]), [[1, 1, 'A', 'One,', 0.5, 1.7], [2, 2, 'B', 'two.', 0.5, 1.7], [3, 4, 'D', 'Three.', 2.3, 3.2]])
  // a second run: zero calls
  const again = stubClient()
  const r2 = await runRevoice({ samples, pieces, booth, cfg: cfg(dir), voiceId: 'v1', outDir: path.join(dir, 'audio'), client: again.client, decode })
  assert.deepEqual([r2.made, r2.cached, again.calls.length], [0, 2, 0])
})

test('runRevoice --dry-run: pieces to make, cached and seconds of audio, with no call; a stock voice is refused first', async () => {
  const dir = tmp()
  const s = stubClient()
  const dry = await runRevoice({ samples: track(), pieces, booth, cfg: cfg(dir), voiceId: 'v1', outDir: path.join(dir, 'audio'), client: s.client, decode, dryRun: true })
  assert.deepEqual([dry.toMake, dry.cached, dry.seconds], [2, 0, 2.1])
  assert.equal(s.calls.length, 0)
  const stock = stubClient({ category: 'premade' })
  await assert.rejects(runRevoice({ samples: track(), pieces, booth, cfg: cfg(dir), voiceId: 'v1', outDir: path.join(dir, 'audio'), client: stock.client, decode }), /stock voice/)
  assert.deepEqual(stock.calls.map((c) => c.what), ['voice'])
})

test('runRevoice: a piece under 0.3 s or silent is skipped and stays silent', async () => {
  const dir = tmp()
  const samples = track()
  const s = stubClient()
  const r = await runRevoice({ samples, pieces: [{ lines: [1], at: 0.5, sec: 0.2 }, { lines: [2], at: 0.0, sec: 0.45 }], booth, cfg: cfg(dir), voiceId: 'v1', outDir: path.join(dir, 'audio'), client: s.client, decode })
  assert.deepEqual([r.made, r.skipped], [0, 2])
  assert.equal(s.calls.length, 0)
})

test('runRevoice: a seed for a line re-rolls only the piece that holds it; no seed keeps the old cache', async () => {
  const dir = tmp()
  const samples = track()
  const out = path.join(dir, 'audio')
  await runRevoice({ samples, pieces, booth, cfg: cfg(dir), voiceId: 'v1', outDir: out, client: stubClient().client, decode })
  const seeded = { ...cfg(dir), revoice: { ...cfg(dir).revoice, seeds: { 3: 5 } } }
  const dry = await runRevoice({ samples, pieces, booth, cfg: seeded, voiceId: 'v1', outDir: out, client: stubClient().client, decode, dryRun: true })
  assert.deepEqual([dry.toMake, dry.cached, dry.seconds], [1, 1, 0.9])
  const s = stubClient()
  const r = await runRevoice({ samples, pieces, booth, cfg: seeded, voiceId: 'v1', outDir: out, client: s.client, decode })
  assert.equal(r.made, 1)
  const sent = s.calls.filter((c) => c.what === 'revoice')
  assert.equal(sent.length, 1)
  assert.equal(sent[0].opts.seed, 5)
  const again = await runRevoice({ samples, pieces, booth, cfg: cfg(dir), voiceId: 'v1', outDir: out, client: stubClient().client, decode, dryRun: true })
  assert.equal(again.toMake, 0)
})

/** The 24-bit mono WAV writeWav makes, to float samples. */
function decode16le24(b) {
  const n = (b.length - 44) / 3
  return Float32Array.from({ length: n }, (_, i) => b.readIntLE(44 + i * 3, 3) / 8388607)
}

const yt = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'yt', 'yt.mjs')
const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0

test('the CLI: revoice --dry-run on the assembled reading counts pieces with no key and no network; a missing reading is named', { skip: !hasFfmpeg && 'ffmpeg not installed' }, () => {
  const dir = tmp()
  const root = path.join(dir, 'video')
  const audio = path.join(dir, 'out', 'audio')
  fs.mkdirSync(root)
  fs.writeFileSync(path.join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { output: path.join(dir, 'out') }, voice: { clone: { voiceId: 'owner-clone', cache: path.join(dir, 'cache') } } }))
  const run = (...a) => spawnSync(process.execPath, [yt, 'voice', 'clone', 'revoice', ...a], { cwd: root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
  assert.match(run('--dry-run').stderr, /no reading at .*voice-assembled\.wav; run yt voice assemble first/)
  fs.mkdirSync(audio, { recursive: true })
  writeWav(path.join(audio, 'voice-assembled.wav'), track())
  fs.writeFileSync(path.join(audio, 'booth.json'), JSON.stringify(booth))
  fs.writeFileSync(path.join(audio, 'voice-assembled.json'), JSON.stringify({ booth: path.join(audio, 'booth.json'), pieces }))
  const r = run('--dry-run')
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /dry run: 2 pieces to make \(2\.1 s of audio\), 0 cached; nothing was sent/)
})
