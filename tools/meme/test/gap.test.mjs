import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { insertGaps, memeOverSpeech, overlapFindings, peakOf, planGap, quietestPoint, soundGain } from '../lib/gap.mjs'
import { gapCmd, overlapCmd, writeWav } from '../lib/gap-cmd.mjs'

const R = 48000

// speech-like bursts: a tone at amp over [a, b) seconds, tiny noise floor elsewhere
function voice(sec, bursts, amp = 0.5) {
  const s = new Float32Array(Math.round(sec * R))
  for (let i = 0; i < s.length; i++) s[i] = 0.0005 * Math.sin(i * 0.9)
  for (const [a, b] of bursts) for (let i = Math.round(a * R); i < Math.round(b * R); i++) s[i] = amp * Math.sin((2 * Math.PI * 220 * i) / R)
  return s
}
const tone = (sec, amp) => Float32Array.from({ length: Math.round(sec * R) }, (_, i) => amp * Math.sin((2 * Math.PI * 440 * i) / R))

test('quietestPoint lands in the pause after a word, not in speech', () => {
  const v = voice(4, [[0.2, 1.5], [1.9, 3.5]])
  const t = quietestPoint(v, R, 1.4, 2.0)
  assert.ok(t > 1.5 && t < 1.9, `got ${t}`)
})

test('planGap puts the sound 0.25 s after the gap start and the gap holds the whole sound', () => {
  const v = voice(4, [[0.2, 1.5], [1.9, 3.5]])
  const p = planGap(v, R, { wordEnd: 1.5, soundSec: 1.2 })
  assert.equal(Math.round((p.soundAt - p.gapAt) * 1000), 250)
  assert.equal(p.gapSec, 1.45)
  assert.ok(p.gapAt > 1.5 && p.gapAt < 1.9)
  assert.equal(planGap(v, R, { wordEnd: 1.5, soundSec: 1.2, gapSec: 2 }).gapSec, 2)
  assert.throws(() => planGap(v, R, { wordEnd: 1.5, soundSec: 0 }), /soundSec/)
})

test('insertGaps adds silence at the pause, keeps the speech whole and shifts later times', () => {
  const v = voice(4, [[0.2, 1.5], [1.9, 3.5]])
  const { samples, shift } = insertGaps(v, R, [{ at: 1.7, sec: 1 }])
  assert.equal(samples.length, v.length + R)
  assert.equal(shift(1.0), 1.0)
  assert.equal(shift(1.7), 1.7)
  assert.equal(shift(1.9), 2.9)
  // the second burst now starts 1 s later, the gap is silent
  assert.ok(Math.abs(samples[Math.round(2.0 * R)]) < 0.01 && Math.abs(samples[Math.round(2.5 * R)]) < 0.01)
  assert.ok(peakOf(samples.subarray(Math.round(2.95 * R), Math.round(3.5 * R))) > 0.4)
})

test('soundGain puts the sound peak 6 dB under the voice peak', () => {
  const g = soundGain(0.8, 0.5, 6)
  assert.ok(Math.abs(0.5 * g - 0.8 * 10 ** (-6 / 20)) < 1e-9)
  assert.throws(() => soundGain(0, 0.5), /peak/)
})

test('overlapFindings flags a sound over speech with its timeline times, and passes one in silence', () => {
  const v = voice(6, [[0.5, 2.0], [4.0, 5.0]])
  const found = overlapFindings(v, R, [{ name: 'bruh', at: 1.5, durSec: 1.0 }, { name: 'boom', at: 2.5, durSec: 1.0 }])
  assert.equal(found.length, 1)
  assert.equal(found[0].name, 'bruh')
  assert.ok(found[0].from >= 1.5 && found[0].to <= 2.05 && found[0].to > 1.9)
  assert.ok(found[0].rmsDb > -45)
  assert.deepEqual(overlapFindings(v, R, [{ name: 'boom', at: 2.5, durSec: 1.0 }]), [])
})

test('after a planned gap, the sound no longer overlaps speech', () => {
  const v = voice(6, [[0.5, 2.0], [2.3, 5.0]])
  const p = planGap(v, R, { wordEnd: 2.0, soundSec: 1.0 })
  const { samples, shift } = insertGaps(v, R, [{ at: p.gapAt, sec: p.gapSec }])
  const at = shift(p.gapAt) + 0.25
  assert.deepEqual(overlapFindings(samples, R, [{ name: 'x', at, durSec: 1.0 }]), [])
  // the same sound at its old place, with no gap, runs into the second burst
  assert.equal(overlapFindings(v, R, [{ name: 'x', at: p.soundAt, durSec: 1.0 }]).length, 1)
})

test('gapCmd writes the gapped voice and overlapCmd checks sounds by file@time', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-gap-cli-'))
  writeWav(join(dir, 'voice.wav'), voice(6, [[0.5, 2.0], [2.3, 5.0]]))
  writeWav(join(dir, 'boom.wav'), tone(1.0, 0.9))
  writeFileSync(join(dir, 'words.json'), JSON.stringify([{ word: 'one', start: 0.5, end: 1.0 }, { word: 'Two,', start: 1.2, end: 2.0 }]))
  writeFileSync(join(dir, 'plan.json'), JSON.stringify([{ name: 'boom', sound: 'boom.wav', word: 'two', nth: 1 }]))
  const ctx = { config: {}, root: null }
  const call = (fn, args) => {
    const logs = []
    const errs = []
    const [ol, oe] = [console.log, console.error]
    console.log = (x) => logs.push(x)
    console.error = (x) => errs.push(x)
    try {
      return { status: fn(args, ctx), stdout: logs.join('\n'), stderr: errs.join('\n') }
    } finally {
      console.log = ol
      console.error = oe
    }
  }
  const p = (f) => join(dir, f)
  const g = call(gapCmd, ['--voice', p('voice.wav'), '--plan', p('plan.json'), '--words', p('words.json'), '--out', p('gapped.wav')])
  assert.equal(g.status, 0)
  const out = JSON.parse(g.stdout)
  assert.equal(out.sounds[0].durSec, 1)
  assert.ok(out.gaps[0].sec > 1.2 && out.gaps[0].at > 2.0 && out.gaps[0].at < 2.3)
  assert.ok(Math.abs(out.sounds[0].gainDb - 20 * Math.log10((0.5 * 0.5012) / 0.9)) < 0.3, `gain ${out.sounds[0].gainDb}`)
  assert.ok(Math.abs(out.voiceSec - (6 + out.gaps[0].sec)) < 0.01)
  const ok = call(overlapCmd, ['--voice', p('gapped.wav'), '--sound', `${p('boom.wav')}@${out.sounds[0].at}`])
  assert.equal(ok.status, 0, ok.stderr)
  assert.match(ok.stdout, /1 meme sounds checked, 0 over speech/)
  const bad = call(overlapCmd, ['--voice', p('voice.wav'), '--sound', `${p('boom.wav')}@1.5`])
  assert.equal(bad.status, 1)
  assert.match(bad.stderr, /plays over speech/)
})

test('memeOverSpeech flags a sound sharing time with a speech span and passes one in a pause', () => {
  const speech = [{ start: 0, end: 5 }, { start: 8, end: 12 }]
  const found = memeOverSpeech([{ name: 'a', at: 4.5, durSec: 1 }, { name: 'b', at: 5.5, durSec: 1 }, { name: 'c', at: 7.5, durSec: 1 }], speech)
  assert.deepEqual(found.map((x) => x.name), ['a', 'c'])
  assert.deepEqual([found[0].from, found[0].to], [4.5, 5])
})

test('a meme anchor flows from the proposal into the cut cue, and the schemas and checks accept it', async () => {
  const { insertMemes } = await import('../lib/insert.mjs')
  const { checkProposal } = await import('../lib/proposal.mjs')
  const { validate } = await import('../../core/lib/validate.mjs')
  const beats = [{ n: 1, start: 0, end: 5, voiceEnd: 4 }]
  const raw = { beats: [{ label: 'x', src: 's', in: 0, dur: 5, voice: 'now what' }], media: { s: '/x.mp4' } }
  const m = { n: 1, kind: 'sound', name: 'Crickets', id: 'crickets', after: 1, pick: 0, candidates: [{ title: 't', url: 'u', source: 'youtube' }], file: '/m/crickets.wav', durSec: 1, anchor: { word: 'now', nth: 1 } }
  const { cut } = insertMemes(raw, null, { memes: [m] }, { memeDir: '/m', beats })
  assert.deepEqual(cut.sfx[0].anchor, { word: 'now', nth: 1 })
  assert.deepEqual(validate('meme-proposal', { memes: [m] }), [])
  assert.ok(!validate('cut', { ...raw, sfx: cut.sfx }).some((p) => /anchor/.test(JSON.stringify(p))))
  assert.deepEqual(checkProposal({ memes: [m] }, { beats }), [])
  assert.match(checkProposal({ memes: [{ ...m, at: 2 }] }, { beats }).join(), /anchor word and an "at"/)
  assert.match(checkProposal({ memes: [{ ...m, kind: 'clip' }] }, { beats }).join(), /only a sound/)
})

test('cut lint fails a meme sound over the timed voice and passes one in the pause', async () => {
  const { lint } = await import('../../roughcut/lib/lint.mjs')
  const { loadConfig } = await import('../../core/lib/project.mjs')
  const config = { ...loadConfig(null).config, paths: { output: '/out' } }
  const raw = { beats: [{ label: 'a', src: 's', in: 0, dur: 6, voice: 'hello there' }], media: { s: '/x.mp4' }, sfx: [{ at: 1, file: 'boom.wav', meme: 'boom', gain: -6 }] }
  const run = (at, speech) => lint({ ...raw, sfx: [{ ...raw.sfx[0], at }] }, { config, vault: new Set(['boom']), speech, musicFileSec: () => 1 }).problems.filter((p) => /plays over the voice/.test(p))
  assert.equal(run(1, [{ start: 0.5, end: 3 }]).length, 1)
  assert.equal(run(4, [{ start: 0.5, end: 3 }]).length, 0)
  assert.equal(run(1, null).length, 0, 'before the voice is timed nothing is flagged')
})
