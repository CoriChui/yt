// Words of a take, from whisper.cpp with the same settings as yt audio transcribe (audio.model, word timing, onset after a
// pause). The runner is injectable: tests pass a fake and never start whisper. Nothing leaves the Mac.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { checkWhisperModel } from '../../doctor/lib/checks.mjs'
import { dtwOn, modelPath, whisperArgs, whisperInputArgs } from '../../audio/lib/args.mjs'
import { onsetAfterPause, windowLevels } from '../../audio/lib/onset.mjs'
import { RATE, decodeMono } from '../../audio/lib/pcm.mjs'
import { wordsFromWhisper } from '../../audio/lib/whisper.mjs'

const tail = (s) => String(s ?? '').trim().split('\n').slice(-6).join('\n')

/** The default transcriber for a video: (wavFile) -> [{ word, start, end }]. Throws a plain sentence on a missing tool or model. */
export function whisperTranscriber({ config, root }) {
  return (file) => {
    const model = modelPath(config.audio, root)
    const m = checkWhisperModel(model, fs.existsSync)
    if (m.level !== 'ok') throw new Error(`whisper model ${m.detail}\nfix: ${m.fix}`)
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-free-'))
    try {
      const wav = path.join(tmp, 'voice.wav')
      const conv = spawnSync('ffmpeg', whisperInputArgs(file, wav), { encoding: 'utf8' })
      if (conv.status !== 0) throw new Error(`ffmpeg could not read ${file}:\n${tail(conv.stderr)}`)
      const w = spawnSync('whisper-cli', whisperArgs(wav, path.join(tmp, 'w'), config.audio, { model, terms: [] }), { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
      if (w.error || w.status !== 0) throw new Error(`whisper-cli failed (brew install whisper-cpp):\n${w.error?.message ?? tail(w.stderr)}`)
      const wt = config.audio.wordTiming
      let onsetAfter = null
      if (dtwOn(config.audio)) {
        const db = windowLevels(decodeMono(wav), RATE)
        onsetAfter = (t0, t1) => onsetAfterPause(db, t0, t1)
      }
      return wordsFromWhisper(JSON.parse(fs.readFileSync(path.join(tmp, 'w.json'), 'utf8')), dtwOn(config.audio) ? { offsetSec: wt.offsetSec ?? 0, onsetAfter } : {})
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  }
}
