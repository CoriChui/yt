// yt voice assemble: one reading from the booth's chosen takes, the lines in script order. yt's own voice chain (cleanup,
// loudness, transcribe, script-check, retime) takes it from there, so voicePieces stays the one thing that places voice.
//
// The booth state (<output>/audio/booth.json): { version: 1, lines: [line], segments: [segment], approved, picked, cleared }
// (see lib/lines.mjs for line and segment; approved, picked and cleared are keyed by the line's slug).
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { voicedBeats } from '../../audio/lib/retime.mjs'
import { assignTakes, lineRegion, lineStretch } from './lines.mjs'

const RATE = 48000
const GUIDE = /^draft-guide-/

/** Problems with a booth state, as plain sentences (empty when it can be used). */
export function boothProblems(state) {
  const out = []
  if (!state || typeof state !== 'object') return ['booth.json is not an object']
  if (!Array.isArray(state.lines) || !state.lines.length) out.push('booth.json has no lines')
  if (!Array.isArray(state.segments)) out.push('booth.json has no segments list')
  for (const s of state.segments ?? []) {
    if (typeof s?.file !== 'string' || s.file !== path.basename(s.file)) out.push(`a segment's file must be a name in the takes folder: ${s?.file}`)
    else if (GUIDE.test(s.file)) out.push(`${s.file} is a guide reading, never a take`)
    if (!(Number.isFinite(s?.offset) && Number.isFinite(s?.dur) && s.dur > 0)) out.push(`segment ${s?.file}: offset and dur must be seconds`)
  }
  return out
}

const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()

/**
 * Lines recorded against an older cut: the booth's lines, in order, against the cut's voiced beats now (text compared the
 * way retime compares it). Returns [{ n, old, now }] for every line whose text or place changed, or that is new or gone.
 */
export function staleLines(state, beats) {
  const now = voicedBeats(beats ?? []).map((v) => v.voice)
  const was = (state.lines ?? []).map((l) => oneLine(l.text))
  const out = []
  for (let i = 0; i < Math.max(now.length, was.length); i++) {
    if (was[i] !== now[i]) out.push({ n: i + 1, old: was[i] ?? null, now: now[i] ?? null })
  }
  return out
}

/**
 * The plan: which take and stretch reads each line, and the pieces of the reading. cfg: { before, after, gapSec, runGapSec }.
 * Lines next to each other in the script that come from the same take, read in one run (the second line's voice starts within
 * runGapSec of the first one's end), make one piece with the take's own audio between them; every other pair gets gapSec of
 * silence. Returns { lines: [{ n, slug, file, from, to } | { n, slug, missing: true }], pieces: [{ file, offset, from, to, lines: [n] }], missing: [n] }.
 */
export function assemblePlan(state, { before = 0.12, after = 0.25, runGapSec = 1.5 } = {}) {
  const lines = state.lines
  const segments = (state.segments ?? []).filter((s) => !GUIDE.test(s.file))
  const assigned = assignTakes(lines, segments, state.approved ?? {}, state.cleared ?? {}, state.picked ?? {})
  const bySeg = new Map(segments.map((s) => [s.file, s]))
  const rows = lines.map((l, i) => {
    const a = assigned[l.n]
    const seg = a && bySeg.get(a.file)
    const st = seg && lineStretch(seg.voiced ?? [[seg.offset, seg.offset + seg.dur]], lineRegion(lines, i), { before, after })
    if (!st) return { n: l.n, slug: l.slug, missing: true }
    return { n: l.n, slug: l.slug, file: a.file, from: Math.max(st.from, seg.offset), to: Math.min(st.to, seg.offset + seg.dur), v0: st.v0, v1: st.v1, offset: seg.offset }
  })
  const pieces = []
  for (const r of rows) {
    if (r.missing) continue
    const last = pieces[pieces.length - 1]
    const prev = last && rows.find((x) => x.n === last.lines[last.lines.length - 1])
    // read in one run: the next line starts within runGapSec of the last one's end, or overlaps it (tight regions); the
    // piece only grows, so an overlap is never played twice
    if (last && last.file === r.file && prev && r.v0 - prev.v1 <= runGapSec) {
      last.from = Math.min(last.from, r.from)
      last.to = Math.max(last.to, r.to)
      last.lines.push(r.n)
    } else pieces.push({ file: r.file, offset: r.offset, from: r.from, to: r.to, lines: [r.n] })
  }
  const missing = rows.filter((r) => r.missing).map((r) => r.n)
  return { lines: rows.map(({ v0, v1, offset, ...r }) => r), pieces, missing }
}

const decode = (file, from, to) => {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-ss', String(Math.max(0, from)), '-to', String(Math.max(0, to)), '-i', file, '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'], { maxBuffer: 1 << 30 })
  if (r.status !== 0) throw new Error(`ffmpeg could not read ${file}: ${String(r.stderr).trim()}`)
  return new Float32Array(r.stdout.buffer, r.stdout.byteOffset, Math.floor(r.stdout.length / 4))
}

/** A 48 kHz mono 24-bit WAV. */
export function writeWav(file, samples) {
  const data = Buffer.alloc(samples.length * 3)
  for (let i = 0; i < samples.length; i++) data.writeIntLE(Math.max(-8388608, Math.min(8388607, Math.round(samples[i] * 8388607))), i * 3, 3)
  const h = Buffer.alloc(44)
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16)
  h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(RATE, 24); h.writeUInt32LE(RATE * 3, 28); h.writeUInt16LE(3, 32); h.writeUInt16LE(24, 34)
  h.write('data', 36); h.writeUInt32LE(data.length, 40)
  fs.writeFileSync(`${file}.part`, Buffer.concat([h, data]))
  fs.renameSync(`${file}.part`, file)
}

/**
 * Renders the plan: the pieces in order, 10 ms fades, gapSec of silence between pieces. takesDir: where the take files are.
 * Returns { samples, at: [{ lines, at, sec }] } (where each piece starts in the reading).
 */
export function renderReading(plan, takesDir, { gapSec = 0.6, fadeSec = 0.01, read = decode } = {}) {
  const parts = []
  const at = []
  let t = 0
  const gap = new Float32Array(Math.round(gapSec * RATE))
  plan.pieces.forEach((p, k) => {
    const x = Float32Array.from(read(path.join(takesDir, p.file), p.from - p.offset, p.to - p.offset))
    const f = Math.min(Math.floor(x.length / 2), Math.round(fadeSec * RATE))
    for (let i = 0; i < f; i++) { x[i] *= i / f; x[x.length - 1 - i] *= i / f }
    if (k) { parts.push(gap); t += gap.length }
    at.push({ lines: p.lines, at: +(t / RATE).toFixed(3), sec: +(x.length / RATE).toFixed(3) })
    parts.push(x)
    t += x.length
  })
  const samples = new Float32Array(t)
  let o = 0
  for (const x of parts) { samples.set(x, o); o += x.length }
  return { samples, at }
}
