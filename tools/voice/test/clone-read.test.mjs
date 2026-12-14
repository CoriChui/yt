// yt voice clone read with a stubbed voice service and a stubbed decoder: the body sent, the cache, the reading and its
// sidecar, the dry run. No network, no real key.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { loadConfig } from '../../core/lib/project.mjs'
import { boothLines } from '../lib/booth-lines.mjs'
import { cleanReadLine, parseBeats, readItems, runRead, sidecarFor, spokenText } from '../lib/clone.mjs'

const RATE = 48000
const config = { audio: { lead: 0.25, tail: 0.3 }, timeline: { fps: 30, width: 320, height: 180 } }
const cut = {
  name: 't',
  beats: [
    { label: 'HOOK 1: open', placeholder: 3, voice: 'The NES boots.' },
    { label: 'QUIET', placeholder: 2 },
    { label: 'HOOK 2: next', placeholder: 3, voice: 'Second line.' },
    { label: 'END', placeholder: 2, voice: 'Third.' },
  ],
}
const lines = boothLines(cut, { config })
const cfg = {
  cache: '', format: 'wav_48000',
  read: { model: 'eleven_v4', settings: { stability: 0.45, similarity_boost: 0.8, style: 0.3, use_speaker_boost: true } },
}

/** A 16-bit mono WAV: 0.1 s silence, `sec` of a 220 Hz tone, 0.1 s silence. */
function toneWav(sec) {
  const n = Math.round((sec + 0.2) * RATE)
  const data = Buffer.alloc(n * 2)
  for (let i = 0; i < n; i++) {
    const t = i / RATE
    const v = t >= 0.1 && t < 0.1 + sec ? 0.3 * Math.sin(2 * Math.PI * 220 * t) : 0
    data.writeInt16LE(Math.round(v * 32767), i * 2)
  }
  const h = Buffer.alloc(44)
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16)
  h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(RATE, 24); h.writeUInt32LE(RATE * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34)
  h.write('data', 36); h.writeUInt32LE(data.length, 40)
  return Buffer.concat([h, data])
}

/** The decoder stub: a 16-bit mono WAV file to float samples. */
const decode = (file) => {
  const b = fs.readFileSync(file)
  if (b.readUInt16LE(34) === 24) return Float32Array.from({ length: (b.length - 44) / 3 }, (_, i) => b.readIntLE(44 + i * 3, 3) / 8388607)
  const n = (b.length - 44) / 2
  return Float32Array.from({ length: n }, (_, i) => b.readInt16LE(44 + i * 2) / 32767)
}

function stubClient({ category = 'cloned', fail = null, status = 400 } = {}) {
  const calls = []
  return {
    calls,
    client: {
      async voice(id) { calls.push({ what: 'voice', id }); return { voice_id: id, name: 'Owner', category } },
      async speak(id, body, format) {
        calls.push({ what: 'speak', id, body, format })
        if (fail && fail(body)) throw Object.assign(new Error(`the voice service said HTTP ${status}: context too long`), { status })
        return toneWav(1)
      },
    },
  }
}

const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-clone-')))
const setup = () => {
  const dir = tmp()
  return { dir, cfg: { ...cfg, cache: path.join(dir, 'cache') }, outDir: path.join(dir, 'audio') }
}

test('parseBeats: single beats and ranges; a bad spec throws naming it', () => {
  assert.deepEqual([...parseBeats('3,7-9')], [3, 7, 8, 9])
  assert.deepEqual([...parseBeats(' 1 ')], [1])
  assert.throws(() => parseBeats('3,x'), /--beats "3,x": use beat numbers like 3,7-9/)
  assert.throws(() => parseBeats('9-7'), /--beats/)
})

test('spokenText: a pronounce entry replaces whole words only', () => {
  const pron = { NES: 'N E S' }
  assert.equal(spokenText('The NES boots.', pron), 'The N E S boots.')
  assert.equal(spokenText('NESTED and SNES', pron), 'NESTED and SNES')
})

test('readItems: the body sent (spoken text, model, settings, neighbours as context), cache key and file', () => {
  const items = readItems({ lines, cfg: { ...cfg, cache: '/c' }, voiceId: 'v1', pron: { NES: 'N E S' } })
  assert.equal(items.length, 3)
  assert.deepEqual(items[0].body, { text: 'The N E S boots.', model_id: 'eleven_v4', voice_settings: cfg.read.settings, next_text: 'Second line.' })
  assert.deepEqual(items[1].body, { text: 'Second line.', model_id: 'eleven_v4', voice_settings: cfg.read.settings, previous_text: 'The N E S boots.', next_text: 'Third.' })
  assert.equal(items[2].body.previous_text, 'Second line.')
  assert.equal(items[2].body.next_text, undefined)
  assert.match(items[0].key, /^[0-9a-f]{16}$/)
  assert.equal(items[0].file, path.join('/c', `${items[0].key}.wav`))
  // the key moves with the voice, the settings and the text
  const other = readItems({ lines, cfg: { ...cfg, cache: '/c' }, voiceId: 'v2', pron: {} })
  assert.notEqual(other[1].key, items[1].key)
  const slower = readItems({ lines, cfg: { ...cfg, cache: '/c', read: { ...cfg.read, settings: { stability: 0.5 } } }, voiceId: 'v1', pron: { NES: 'N E S' } })
  assert.notEqual(slower[1].key, items[1].key)
})

test('runRead: the first run checks the voice once and makes each line; a second run makes zero calls', async () => {
  const { cfg: c, outDir } = setup()
  const s = stubClient()
  const r = await runRead({ lines, cfg: c, voiceId: 'v1', pron: {}, outDir, client: s.client, decode, gapSec: 0.6 })
  assert.deepEqual([r.made, r.cached, r.wrote], [3, 0, path.join(outDir, 'voice-clone.wav')])
  assert.deepEqual(s.calls.map((x) => x.what), ['voice', 'speak', 'speak', 'speak'])
  assert.ok(s.calls.slice(1).every((x) => x.id === 'v1' && x.format === 'wav_48000'))
  assert.equal(fs.readdirSync(c.cache).filter((f) => f.endsWith('.part')).length, 0)
  const again = stubClient()
  const r2 = await runRead({ lines, cfg: c, voiceId: 'v1', pron: {}, outDir, client: again.client, decode, gapSec: 0.6 })
  assert.deepEqual([r2.made, r2.cached], [0, 3])
  assert.equal(again.calls.length, 0)
})

test('runRead: the reading has the lines in order, trimmed of the model silence, with gapSec between; the sidecar says where', async () => {
  const { cfg: c, outDir } = setup()
  await runRead({ lines, cfg: c, voiceId: 'v1', pron: {}, outDir, client: stubClient().client, decode, gapSec: 0.6 })
  const side = JSON.parse(fs.readFileSync(path.join(outDir, 'voice-clone.json'), 'utf8'))
  assert.equal(side.clone, true)
  assert.equal(side.mode, 'read')
  assert.deepEqual(side.lines.map((l) => [l.n, l.beat, l.label, l.line]), [[1, 1, 'HOOK 1: open', 'The NES boots.'], [2, 3, 'HOOK 2: next', 'Second line.'], [3, 4, 'END', 'Third.']])
  // each line: 1 s of tone plus 30 ms kept before and 80 ms after (within a sample or two)
  for (const l of side.lines) assert.ok(Math.abs(l.end - l.start - 1.11) < 0.002, `${l.end - l.start}`)
  assert.ok(Math.abs(side.lines[1].start - side.lines[0].end - 0.6) < 0.002)
  assert.ok(fs.existsSync(side.lines[0].file))
  const wav = fs.readFileSync(path.join(outDir, 'voice-clone.wav'))
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF')
  assert.ok(Math.abs((wav.length - 44) / 3 / RATE - side.lines[2].end) < 0.002)
})

test('runRead --dry-run: lines to make, cached and characters, with no call at all', async () => {
  const { cfg: c, outDir } = setup()
  const s = stubClient()
  const dry = await runRead({ lines, cfg: c, voiceId: 'v1', pron: {}, outDir, client: s.client, decode, dryRun: true })
  assert.deepEqual([dry.toMake, dry.cached, dry.chars], [3, 0, 'The NES boots.'.length + 'Second line.'.length + 'Third.'.length])
  assert.equal(s.calls.length, 0)
  assert.equal(fs.existsSync(path.join(outDir, 'voice-clone.wav')), false)
})

test('runRead --beats: only those lines are made; the reading waits for the rest; a beat with no line is named', async () => {
  const { cfg: c, outDir } = setup()
  const s = stubClient()
  const r = await runRead({ lines, cfg: c, voiceId: 'v1', pron: {}, outDir, client: s.client, decode, only: new Set([3]) })
  assert.equal(r.made, 1)
  assert.equal(r.wrote, null)
  assert.deepEqual(r.missing, [1, 3])
  assert.equal(s.calls.filter((x) => x.what === 'speak')[0].body.text, 'Second line.')
  await assert.rejects(runRead({ lines, cfg: c, voiceId: 'v1', pron: {}, outDir, client: s.client, decode, only: new Set([2]) }), /beat 2 has no voice line/)
})

test('runRead: a stock voice is refused before any line is sent', async () => {
  const { cfg: c, outDir } = setup()
  const s = stubClient({ category: 'premade' })
  await assert.rejects(runRead({ lines, cfg: c, voiceId: 'v1', pron: {}, outDir, client: s.client, decode }), /stock voice/)
  assert.deepEqual(s.calls.map((x) => x.what), ['voice'])
})

test('runRead: a line refused with its neighbours is tried once without them (as episode 1); a second refusal names the line', async () => {
  const { cfg: c, outDir } = setup()
  const s = stubClient({ fail: (b) => b.text === 'Second line.' && 'previous_text' in b })
  const r = await runRead({ lines, cfg: c, voiceId: 'v1', pron: {}, outDir, client: s.client, decode })
  assert.equal(r.made, 3)
  const tries = s.calls.filter((x) => x.what === 'speak' && x.body.text === 'Second line.')
  assert.equal(tries.length, 2)
  assert.equal(tries[1].body.previous_text, undefined)
  const { cfg: c2, outDir: out2 } = setup()
  const bad = stubClient({ fail: (b) => b.text === 'Third.' })
  await assert.rejects(runRead({ lines, cfg: c2, voiceId: 'v1', pron: {}, outDir: out2, client: bad.client, decode }), /line 3 \(beat 4 "END"\): the voice service said HTTP 400/)
})

test('runRead: only a 400 or 422 is retried without context; 401, 429 and 5xx fail at once (a 5xx may already be billed)', async () => {
  for (const status of [422, 401, 429, 500, 503]) {
    const { cfg: c, outDir } = setup()
    const s = stubClient({ status, fail: (b) => b.text === 'Second line.' && 'previous_text' in b })
    const run = runRead({ lines, cfg: c, voiceId: 'v1', pron: {}, outDir, client: s.client, decode })
    if (status === 422) await run
    else await assert.rejects(run, new RegExp(`line 2 .*HTTP ${status}`))
    const tries = s.calls.filter((x) => x.what === 'speak' && x.body.text === 'Second line.')
    assert.equal(tries.length, status === 422 ? 2 : 1, `HTTP ${status}`)
  }
  // an error with no status (the service unreachable) is not retried either
  const { cfg: c, outDir } = setup()
  const s = stubClient({ fail: (b) => b.text === 'Second line.' })
  s.client.speak = async (id, body) => { s.calls.push({ what: 'speak', body }); throw new Error('could not reach the voice service: timeout') }
  await assert.rejects(runRead({ lines, cfg: c, voiceId: 'v1', pron: {}, outDir, client: s.client, decode }), /could not reach/)
  assert.equal(s.calls.filter((x) => x.what === 'speak').length, 1)
})

test('the vendor client puts the HTTP status on its error', async () => {
  const { vendorClient } = await import('../lib/clone-vendor.mjs')
  const fetch = async () => ({ ok: false, status: 503, text: async () => 'busy' })
  const v = vendorClient({ keychain: { service: 's', account: null }, secret: () => 'not-a-key', fetch })
  await assert.rejects(v.speak('v1', { text: 'x' }, 'pcm'), (e) => e.status === 503 && /HTTP 503/.test(e.message))
})

test('sidecarFor: the stem before the first dot, so the chain\'s .clean and .loud files find it', () => {
  assert.equal(sidecarFor('/o/audio/voice-clone.loud.wav'), '/o/audio/voice-clone.json')
  assert.equal(sidecarFor('/o/audio/voice-revoiced.clean.loud.wav'), '/o/audio/voice-revoiced.json')
  assert.equal(sidecarFor('/o/audio/voice-clone.wav'), '/o/audio/voice-clone.json')
})

const yt = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'yt', 'yt.mjs')

test('the CLI: --dry-run counts with no key and no network; no voiceId names the key to set; usage', () => {
  const dir = tmp()
  const root = path.join(dir, 'video')
  fs.mkdirSync(root)
  const video = (clone) => fs.writeFileSync(path.join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { output: path.join(dir, 'out') }, voice: { clone } }))
  fs.writeFileSync(path.join(root, 'cut.json'), JSON.stringify(cut))
  const run = (...a) => spawnSync(process.execPath, [yt, 'voice', 'clone', ...a], { cwd: root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
  video({ voiceId: null, cache: path.join(dir, 'cache') }) // null: the channel's voice is switched off for this video
  const none = run('read', '--dry-run')
  assert.equal(none.status, 1)
  assert.match(none.stderr, /voice\.clone\.voiceId is not set/)
  video({ voiceId: 'owner-clone', cache: path.join(dir, 'cache') })
  const dry = run('read', '--dry-run')
  assert.equal(dry.status, 0, dry.stderr)
  assert.match(dry.stdout, /dry run: 3 lines to make \(32 characters\), 0 cached; nothing was sent/)
  const some = run('read', '--beats', '3-4', '--dry-run')
  assert.match(some.stdout, /dry run: 2 lines to make/)
  assert.match(run('nope').stderr, /usage: yt voice clone/)
  assert.ok(loadConfig(root).config.voice.clone.voiceId === 'owner-clone')
})

test('read and revoice count as heavy commands while OBS records; a dry run and mark do not', () => {
  const { config: c } = loadConfig(null)
  const heavy = (cmd) => c.guard.heavyCommands.some((p) => new RegExp(p).test(cmd))
  assert.ok(heavy('yt voice clone read'))
  assert.ok(heavy('yt voice clone read cut.json --beats 3'))
  assert.ok(heavy('yt voice clone revoice ~/Movies/yt/v/audio/voice-assembled.wav'))
  assert.ok(!heavy('yt voice clone read --dry-run'))
  assert.ok(!heavy('yt voice clone revoice --dry-run'))
  assert.ok(heavy('yt voice clone apply --beats 3'))
  assert.ok(heavy('yt voice clone takes --beat 3 -n 2'))
  assert.ok(!heavy('yt voice clone apply --dry-run'))
  assert.ok(!heavy('yt voice clone mark --write'))
})

// gta6, 2026-11-23, owner: "there are many outlier noise in the voice tracks". 15 of 57 read lines ended with a 10 to
// 70 ms click after a lull of about 0.4 s, and it survived the limiter and the loudness fix.
const SR = 48000
const tone = (sec, amp = 0.3) => Float32Array.from({ length: Math.round(sec * SR) }, (_, i) => amp * Math.sin(i / 7))
const join = (...xs) => { const out = new Float32Array(xs.reduce((n, x) => n + x.length, 0)); let o = 0; for (const x of xs) { out.set(x, o); o += x.length } return out }
const quiet = (sec) => new Float32Array(Math.round(sec * SR))

test('a read line loses a click after its last word, and one before its first word', () => {
  const speech = tone(1.2)
  const tail = cleanReadLine(join(quiet(0.05), speech, quiet(0.42), tone(0.03, 0.2), quiet(0.05)))
  assert.ok(tail.length < (0.05 + 1.2 + 0.2) * SR, `the click is gone (${(tail.length / SR).toFixed(3)} s left)`)
  assert.ok(tail.length > 1.2 * SR, 'the speech stays')
  const head = cleanReadLine(join(tone(0.02, 0.2), quiet(0.4), speech, quiet(0.05)))
  assert.ok(head.length < (1.2 + 0.2) * SR, `the leading click is gone (${(head.length / SR).toFixed(3)} s left)`)
})

test('a pop in the last samples of the file goes, as the service makes it: 3 ms near -41 dB, nothing after', () => {
  const pop = quiet(0.01); pop[470] = 0.009; pop[471] = -0.009; pop[472] = 0.009
  const x = cleanReadLine(join(quiet(0.03), tone(1.2), quiet(0.42), pop))
  assert.ok(x.length < (1.2 + 0.2) * SR, `kept ${(x.length / SR).toFixed(3)} s`)
})

test('a short last sound right after the word stays: a t or a k is not a click', () => {
  const x = cleanReadLine(join(tone(1), quiet(0.08), tone(0.04, 0.2), quiet(0.1)))
  assert.ok(x.length >= (1 + 0.08 + 0.04) * SR, `kept ${(x.length / SR).toFixed(3)} s`)
})

test('every read line fades in and out over 10 ms, so a seam never clicks', () => {
  const x = cleanReadLine(tone(0.5, 0.5).map(() => 0.5))
  assert.equal(x[0], 0)
  assert.equal(x[x.length - 1], 0)
  assert.ok(Math.abs(x[Math.round(0.005 * SR)]) < 0.3, 'still rising 5 ms in')
  assert.ok(Math.abs(x[Math.round(0.25 * SR)] - 0.5) < 1e-6, 'the middle is untouched')
})

test('a 3 ms click whose 10 ms RMS is under -50 dB still goes: its peak gives it away', () => {
  const sparse = new Float32Array(Math.round(0.01 * SR)); sparse[100] = 0.02; sparse[101] = -0.02
  const x = cleanReadLine(join(tone(1), quiet(0.45), sparse, quiet(0.05)))
  assert.ok(x.length < (1 + 0.2) * SR, `kept ${(x.length / SR).toFixed(3)} s`)
})

test('runRead --beats on a saved reading: a one-line edit makes one line, the neighbours keep their takes, later lines shift', async () => {
  const { cfg: c, outDir } = setup()
  await runRead({ lines, cfg: c, voiceId: 'v1', pron: {}, outDir, client: stubClient().client, decode, gapSec: 0.6 })
  const before = JSON.parse(fs.readFileSync(path.join(outDir, 'voice-clone.json'), 'utf8'))
  before.wavCopy = path.join(outDir, 'before.wav')
  fs.copyFileSync(path.join(outDir, 'voice-clone.wav'), before.wavCopy)
  const decode2 = decode
  const edited = lines.map((l) => (l.beat === 3 ? { ...l, text: 'A longer second line.' } : l))
  const long = { calls: [], client: null }
  long.client = {
    async voice(id) { return { voice_id: id, name: 'Owner', category: 'cloned' } },
    async speak(id, body) { long.calls.push(body); return toneWav(2) },
  }
  // dry run: one line to make
  const dry = await runRead({ lines: edited, cfg: c, voiceId: 'v1', pron: {}, outDir, client: long.client, decode, only: new Set([3]), dryRun: true })
  assert.deepEqual([dry.toMake, dry.cached], [1, 0])
  const r = await runRead({ lines: edited, cfg: c, voiceId: 'v1', pron: {}, outDir, client: long.client, decode, only: new Set([3]), gapSec: 0.6 })
  assert.equal(r.made, 1)
  assert.equal(long.calls.length, 1)
  assert.equal(long.calls[0].text, 'A longer second line.')
  assert.equal(r.wrote, path.join(outDir, 'voice-clone.wav'))
  const after = JSON.parse(fs.readFileSync(path.join(outDir, 'voice-clone.json'), 'utf8'))
  assert.equal(after.lines.length, 3)
  assert.equal(after.lines[0].file, before.lines[0].file)
  assert.equal(after.lines[2].file, before.lines[2].file, 'the neighbour after keeps its old take')
  assert.notEqual(after.lines[1].file, before.lines[1].file)
  assert.equal(after.lines[1].line, 'A longer second line.')
  assert.ok(after.lines[1].end - after.lines[1].start > 2.1)
  assert.ok(after.lines[2].start > before.lines[2].start + 0.9, 'the later line moved')
  assert.ok(Math.abs(after.lines[2].end - after.lines[2].start - (before.lines[2].end - before.lines[2].start)) < 1e-6)
  assert.equal(after.sec, after.lines[2].end)
  const wav = fs.readFileSync(path.join(outDir, 'voice-clone.wav'))
  assert.ok(Math.abs((wav.length - 44) / 3 / RATE - after.sec) < 0.002)
  assert.deepEqual(after.splice, { beats: [3] })
  // kept lines are cut from the saved reading itself: the last line's samples are the same before and after, just later
  const oldWav = decode2(before.wavCopy)
  const newWav = decode2(path.join(outDir, 'voice-clone.wav'))
  const seg = (w, l) => w.subarray(l.samples[0], l.samples[1])
  assert.deepEqual(Array.from(seg(newWav, after.lines[2]).slice(0, 2000)), Array.from(seg(oldWav, before.lines[2]).slice(0, 2000)))
  // the same edit again costs nothing
  const again = await runRead({ lines: edited, cfg: c, voiceId: 'v1', pron: {}, outDir, client: long.client, decode, only: new Set([3]), gapSec: 0.6 })
  assert.equal(again.made, 0)
  assert.equal(long.calls.length, 1)
})

test('runRead after beats were removed: the saved lines match by id, --beats <n> makes exactly one line, a neighbour edit does not remake the next line', async () => {
  const { cfg: c, outDir } = setup()
  const first = stubClient()
  await runRead({ lines, cfg: c, voiceId: 'v1', pron: {}, outDir, client: first.client, decode, gapSec: 0.6 })
  const saved = JSON.parse(fs.readFileSync(path.join(outDir, 'voice-clone.json'), 'utf8'))
  assert.ok(saved.lines.every((l) => typeof l.id === 'string'), 'every saved line has an id')
  // the first beat is dropped: the others are renumbered (n and beat both shift), and the second line's words change
  const [, l2, l3] = lines
  const renumbered = [{ ...l2, n: 1, beat: 1, text: 'An edited second line.' }, { ...l3, n: 2, beat: 2 }]
  const calls = []
  const client = { async voice(id) { return { voice_id: id, name: 'Owner', category: 'cloned' } }, async speak(id, body) { calls.push(body); return toneWav(1) } }
  const dry = await runRead({ lines: renumbered, cfg: c, voiceId: 'v1', pron: {}, outDir, client, decode, only: new Set([1]), dryRun: true })
  assert.deepEqual([dry.toMake, dry.cached], [1, 0])
  const r = await runRead({ lines: renumbered, cfg: c, voiceId: 'v1', pron: {}, outDir, client, decode, only: new Set([1]), gapSec: 0.6 })
  assert.equal(r.made, 1)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].text, 'An edited second line.')
  const after = JSON.parse(fs.readFileSync(path.join(outDir, 'voice-clone.json'), 'utf8'))
  assert.equal(after.lines.length, 2)
  assert.equal(after.lines[1].file, saved.lines[2].file, 'the untouched line keeps its old take')
  // a whole read with another edit: only the changed line is made, its neighbour (whose own words are the same) is not
  const again = renumbered.map((l) => (l.n === 1 ? { ...l, text: 'Edited a second time.' } : l))
  const w = await runRead({ lines: again, cfg: c, voiceId: 'v1', pron: {}, outDir, client, decode, gapSec: 0.6 })
  assert.equal(w.made, 1)
  assert.equal(calls.length, 2)
  // --neighbours brings the old behaviour back: the line after a changed one is made again
  const n = await runRead({ lines: again.map((l) => (l.n === 1 ? { ...l, text: 'Edited a third time.' } : l)), cfg: c, voiceId: 'v1', pron: {}, outDir, client, decode, gapSec: 0.6, neighbours: true })
  assert.equal(n.made, 2)
})

test('runRead --beats on a beat whose voice line was deleted: its entry and audio leave the reading, nothing is made, the others stay', async () => {
  const { cfg: c, outDir } = setup()
  await runRead({ lines, cfg: c, voiceId: 'v1', pron: {}, outDir, client: stubClient().client, decode, gapSec: 0.6 })
  const saved = JSON.parse(fs.readFileSync(path.join(outDir, 'voice-clone.json'), 'utf8'))
  const gone = lines[1]
  const rest = lines.filter((l) => l !== gone)
  const calls = []
  const client = { async voice(id) { return { voice_id: id, name: 'Owner', category: 'cloned' } }, async speak(id, body) { calls.push(body); return toneWav(1) } }
  // a beat that never had a line is still an error
  await assert.rejects(runRead({ lines: rest, cfg: c, voiceId: 'v1', pron: {}, outDir, client, decode, only: new Set([999]) }), /beat 999 has no voice line/)
  const r = await runRead({ lines: rest, cfg: c, voiceId: 'v1', pron: {}, outDir, client, decode, only: new Set([gone.beat]), gapSec: 0.6 })
  assert.equal(r.made, 0)
  assert.equal(calls.length, 0)
  const after = JSON.parse(fs.readFileSync(path.join(outDir, 'voice-clone.json'), 'utf8'))
  assert.equal(after.lines.length, saved.lines.length - 1)
  assert.ok(!after.lines.some((l) => l.beat === gone.beat))
  const wav = fs.readFileSync(path.join(outDir, 'voice-clone.wav'))
  assert.ok(Math.abs((wav.length - 44) / 3 / RATE - after.sec) < 0.002)
  assert.ok(after.sec < saved.sec - 0.9, 'the line left the audio')
})
