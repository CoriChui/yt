// Test helpers for the storyboard timeline: a small hand-written cut and a cut of any size.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { SHOWS } from '../../roughcut/lib/story.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const PEAKS = ['reveal', 'fail', 'twist', 'difference', 'joke', 'quote']

/** The trimmed 12-beat fixture, parsed fresh on every call so a test can change it freely. */
export function loadFixtureCut() {
  return JSON.parse(readFileSync(join(here, 'fixtures', 'placeholder-cut.json'), 'utf8'))
}

/** n placeholder beats adding up to totalSec: scenes of about 5 beats, a peak every 12th, voice on every 3rd. */
export function syntheticCut(n, totalSec) {
  const each = Math.round((totalSec / n) * 1000) / 1000
  const beats = Array.from({ length: n }, (_, i) => {
    const b = {
      scene: `S${String(Math.floor(i / 5) + 1).padStart(2, '0')}`,
      label: `Beat ${i + 1}`,
      placeholder: each,
      shows: SHOWS[i % SHOWS.length],
    }
    if ((i + 1) % 12 === 0) b.peak = PEAKS[Math.floor(i / 12) % PEAKS.length]
    if ((i + 1) % 3 === 0) b.voice = `Line ${i + 1}.`
    return b
  })
  // the rounding leftover goes on the last beat so the total is exact
  beats[n - 1].placeholder = Math.round((totalSec - each * (n - 1)) * 1000) / 1000
  return { name: `Synthetic ${n}`, fps: 30, media: {}, beats }
}
