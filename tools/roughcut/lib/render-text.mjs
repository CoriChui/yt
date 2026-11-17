// The text on screen in the vertical renders of a portrait cut, per beat: what the viewer of a Short can read, which is not
// what the 16:9 source showed (the crop may cut it out). Line vs picture, honesty and yt audio picture read this on a
// portrait cut. Sampled every audio.pictureSync.ocrStepSec through the OCR cache at <output>/focus/render-ocr-cache.json.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { focusDir, pickFocus } from '../focus.mjs'
import { sampleText } from '../verify.mjs'
import { readCut } from './cut.mjs'
import { ocrCache } from './ocr.mjs'

/** The vertical render of a reframed beat (read cut beat) the timeline would use, or null. */
export const verticalRender = (config, beat) => pickFocus(focusDir(config), beat)?.file ?? null

/**
 * { [beat number]: text | null } for every reframed footage beat of a portrait cut: the OCR text of its render over the whole
 * beat, or null when it has no render yet. A landscape cut gives {}.
 */
export async function renderTextByBeat({ config, raw, step = config.audio?.pictureSync?.ocrStepSec ?? 0.5, sample = sampleText }) {
  const cut = readCut(raw, { config })
  if (!(cut.height > cut.width)) return {}
  const languages = config.privacy?.ocrLanguages ?? []
  const cacheFile = path.join(focusDir(config), 'render-ocr-cache.json')
  fs.mkdirSync(path.dirname(cacheFile), { recursive: true })
  const cache = ocrCache(cacheFile, { languages })
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-render-text-'))
  const out = {}
  try {
    for (const [i, b] of cut.beats.entries()) {
      if (b.kind !== 'clip' || b.frame === undefined) continue
      const file = verticalRender(config, b)
      if (!file) {
        out[i + 1] = null
        continue
      }
      const len = b.durSec / (b.speed ?? 1)
      const samples = await sample(file, 0, Math.max(0, len - step / 2), step, { cache, languages, jobs: config.verify?.jobs ?? 4, tmp, cacheDir: config.paths.cacheDir })
      out[i + 1] = samples.flatMap((s) => s.lines.map((l) => (typeof l === 'string' ? l : l.text))).join(' ')
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
  return out
}
