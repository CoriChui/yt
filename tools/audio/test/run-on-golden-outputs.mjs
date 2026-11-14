// The voice outputs of one cut list with no run-on lines, for run-on-golden.test.mjs. The fixture next to it was written by
// the code before voiceSpan and voiceContinues existed; `node tools/audio/test/run-on-golden-outputs.mjs --write` writes it
// again (only ever on purpose, after a change that is meant to alter old cut lists).
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { loadConfig } from '../../core/lib/project.mjs'
import { readCut } from '../../roughcut/lib/cut.mjs'
import { beatHashes } from '../../roughcut/lib/cut-hash.mjs'
import { estimateVoice } from '../../roughcut/lib/voice-estimate.mjs'
import { boothLines } from '../../voice/lib/booth-lines.mjs'
import { finalCaptions } from '../lib/final-captions.mjs'
import { retimePlan, voicePieces, voiceSpans } from '../lib/retime.mjs'
import { voiceoverScript } from '../lib/script.mjs'
import { tightenPlan } from '../lib/tighten.mjs'

export const FIXTURE = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'run-on-golden.json')

const say = (text, t0, per = 0.4) => text.split(' ').map((word, i) => ({ word, start: +(t0 + i * per).toFixed(3), end: +(t0 + i * per + 0.3).toFixed(3) }))

// a grown beat with a source cap, a joined slice that slows, a placeholder, a silent beat, a line never heard, an ownSound beat
export const CUT = {
  name: 'Golden',
  fps: 30,
  media: { A: '/m/a.mp4', B: '/m/b.mp4' },
  beats: [
    { label: 'Hook', src: 'A', in: 0, dur: 2, voice: 'It counts down.' },
    { label: 'Card', placeholder: 1 },
    { label: 'Ring', src: 'A', in: 10, dur: 2.5, voice: 'When it reaches zero, it rings loudly.' },
    { label: 'Pause', src: 'A', in: 12.5, dur: 3, voice: 'Then a pause key.' },
    { label: 'Short', src: 'B', in: 8, dur: 1, voice: 'This one runs out of source quickly.' },
    { label: 'Tune', src: 'B', in: 2, dur: 2, ownSound: true },
    { label: 'End', placeholder: 2, voice: 'That is the whole thing, start to finish.' },
    { label: 'Never', src: 'A', in: 40, dur: 6, voice: 'Nobody reads this one.' },
  ],
}
export const WORDS = [...say('It counts down.', 0.5), ...say('When it reaches zero, it rings loudly.', 3), ...say('Then a pause key.', 6.2), ...say('This one runs out of source quickly.', 9), ...say('That is the whole thing, start to finish.', 14)]

const plain = (pieces) => pieces.map(({ toTimeline, ...p }) => ({ ...p, firstWord: +toTimeline(p.from).toFixed(6) }))

/** Every output the run-on work touches, for `cut`, as plain JSON. */
export function outputs(cut = CUT) {
  const { config } = loadConfig(null)
  const opt = { lead: 0.25, tail: 0.3 }
  const paras = cut.beats.filter((b) => b.voice).map((b) => b.voice)
  const spans = voiceSpans(WORDS, paras, cut.beats)
  const script = voiceoverScript(cut, { maxWpm: 180, config })
  const plan = retimePlan(structuredClone(cut), spans, { ...opt, config, sourceLen: { B: 9.5 } })
  const timed = plan.cut
  const read = readCut(timed, { config })
  const pieces = voicePieces(timed, read, spans, opt)
  const caps = finalCaptions(WORDS, timed, read, spans, { ...opt, slack: 0.2 })
  const tight = tightenPlan(timed, spans, { ...opt, config, motion: () => 0.1 })
  return {
    script: { text: script.text, cues: script.cues, lines: script.lines },
    estimate: estimateVoice(cut, readCut(cut, { config }), { config }),
    retime: { cut: plan.cut, beats: plan.beats, report: plan.report, changed: plan.changed },
    pieces: plain(pieces),
    captions: caps,
    tighten: { cut: tight.cut, changes: tight.changes, skipped: tight.skipped, report: tight.report },
    booth: boothLines(cut, { config: { ...config, timeline: { fps: 30, width: 320, height: 180 } } }),
    hashes: beatHashes(cut),
  }
}

if (process.argv.includes('--write')) {
  writeFileSync(FIXTURE, `${JSON.stringify(outputs(), null, 1)}\n`)
  console.log(`wrote ${FIXTURE}`)
}
