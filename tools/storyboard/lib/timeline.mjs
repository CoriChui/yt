// The model behind the storyboard timeline: everything the page draws, as plain numbers and strings.
// buildTimeline is pure. It reads no file and runs no process; the story result, the voice planner, the
// frame plan and the draft state all come in as inputs.
import { beatHashes, cutHash } from '../../roughcut/lib/cut-hash.mjs'
import { coverage, decisionsFrom } from '../../roughcut/lib/coverage.mjs'
import { readCut } from '../../roughcut/lib/cut.mjs'
import { analyzeStory, storyOptions } from '../../roughcut/lib/story.mjs'
import { fmtTimeline, timelineStarts } from '../../roughcut/lib/timeline.mjs'
import { estimateVoice } from '../../roughcut/lib/voice-estimate.mjs'

const DEFAULT_WPM = 165
const DEFAULT_LEAD = 0.25
const STATUS_WORD = { card: 'card', standin: 'stand-in', final: 'final' }
const finite = v => typeof v === 'number' && Number.isFinite(v)
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi)

// Ruler step by total length: 10 s up to the first break, 30 s up to the second, else 60 s.
function tickList(totalSec, breaks) {
  const [a, b] = Array.isArray(breaks) && breaks.length === 2 ? breaks : [300, 900]
  const step = totalSec <= a ? 10 : totalSec <= b ? 30 : 60
  const ticks = []
  for (let sec = 0; sec <= totalSec + 1e-9; sec += step) ticks.push({ sec, label: fmtTimeline(sec) })
  return ticks
}

// Consecutive beats with the same scene make one band; a scene that comes back makes a second band.
function sceneBands(beats) {
  const bands = []
  for (const b of beats) {
    const last = bands.at(-1)
    if (last && last.scene === b.scene) {
      last.to = b.n
      last.end = b.end
    } else bands.push({ scene: b.scene, from: b.n, to: b.n, start: b.start, end: b.end })
  }
  return bands
}

// One voice block, kept inside the lane: start and end are clamped to 0..totalSec and never swap.
// rawEnd is where the line really ends, clamped says it was moved, over is how far it runs past its beat.
function segment(n, rawStart, rawEnd, beatEnd, totalSec) {
  const start = clamp(finite(rawStart) ? rawStart : 0, 0, totalSec)
  const end = clamp(finite(rawEnd) ? rawEnd : start, start, totalSec)
  const over = finite(rawEnd) && finite(beatEnd) ? Math.max(0, rawEnd - beatEnd) : 0
  return { n, start, end, over, clamped: start !== rawStart || end !== rawEnd, rawEnd: finite(rawEnd) ? rawEnd : end }
}

/**
 * Builds the timeline model for a raw cut list.
 * inputs: { config, file, root, motion?, story?, voicePlan?, frames?, draft?, verify?, approval?, scratchpad? }
 * verify is verify's report.json rows (or its text), approval is approvalStatus's answer, scratchpad is the text of scratchpad.md.
 * Each of the three may be missing or broken; that gives null statuses, state 'none' or decisions null, never a throw.
 * story is analyzeCut's { result, starts, shots }; without it the story numbers are computed from the cut alone.
 * voicePlan(({ root, config, raw }, read)) returns the measured voice plan or null, and may throw on a stale timing.
 * frames are the extracted frame entries ({ beat, kind, image, ... }); draft is { ok, voiceLines: [{ n, sec }] }.
 * Returns { title, name, hash8, totalSec, totalLabel, beatCount, beats, scenes, voice, share, ticks, numbers, findings, counts }.
 * voice.segments[i] is { n, start, end, over, clamped, rawEnd } where start is where the line starts (not the beat start).
 * Throws when the cut list does not read.
 */
export function buildTimeline(raw, inputs) {
  const { config, root = null, motion = null, story = null, voicePlan = null, frames = [], draft = null, verify = null, approval = null, scratchpad = null } = inputs
  const read = readCut(raw, { config })
  const starts = story?.starts ?? timelineStarts(read)
  const hashes = beatHashes(raw, { motion })
  const frameByBeat = new Map((frames ?? []).map(f => [f.beat, f]))
  const rawBeats = raw.beats ?? []
  const verifyRows = verifyRowsOf(verify)

  const beats = read.beats.map((b, i) => {
    const r = rawBeats[i] ?? {}
    const { start, end } = starts[i]
    return {
      n: i + 1,
      label: b.label,
      scene: b.scene,
      start,
      end,
      len: end - start,
      time: fmtTimeline(start),
      shows: r.shows ?? null,
      peak: r.peak ?? null,
      goal: r.goal === true,
      evidence: r.evidence ?? null,
      note: b.note,
      voice: typeof r.voice === 'string' && r.voice.trim() ? r.voice : null,
      decisions: Array.isArray(r.decisions) ? r.decisions : [],
      hash8: hashes[i].slice(0, 8),
      ...(frameByBeat.has(i + 1) ? { frame: frameByBeat.get(i + 1) } : {}),
      status: STATUS_WORD[frameByBeat.get(i + 1)?.status] ?? null,
      why: frameByBeat.get(i + 1)?.why ?? null,
      verify: verifyStatus(verifyRows, i + 1, r),
    }
  })
  const totalSec = beats.length ? beats.at(-1).end : 0

  const result = story?.result ?? analyzeStory(raw, { ...storyOptions(config), starts })

  return {
    title: String(raw.title ?? raw.name ?? ''),
    name: String(raw.name ?? ''),
    hash8: cutHash(raw, { motion }).slice(0, 8),
    totalSec,
    totalLabel: fmtTimeline(totalSec),
    beatCount: beats.length,
    beats,
    scenes: sceneBands(beats),
    voice: voiceLane(raw, read, starts, totalSec, { config, root, voicePlan, draft }),
    share: beats.map(b => ({ n: b.n, start: b.start, len: b.len, shows: b.shows ?? (rawBeats[b.n - 1]?.meme !== undefined ? 'meme' : null) })),
    ticks: tickList(totalSec, config?.storyboard?.timeline?.tickBreaks),
    numbers: result.stats,
    findings: result.findings,
    counts: countStatus(frameByBeat, beats.length),
    decisions: decisionsOf(raw, beats, scratchpad),
    approval: approvalOf(approval),
  }
}

// verify's rows as a list, from the parsed file or its text; anything else is no rows.
function verifyRowsOf(verify) {
  let rows = verify
  if (typeof rows === 'string') {
    try {
      rows = JSON.parse(rows)
    } catch {
      return []
    }
  }
  return Array.isArray(rows) ? rows : []
}

// A row counts only for the beat with its number, label and source, as the paper edit matches them.
function verifyStatus(rows, n, raw) {
  const row = rows.find(r => r && typeof r === 'object' && r.beat === n && r.label === String(raw.label ?? '') && (r.src ?? null) === (raw.src ?? null))
  return typeof row?.status === 'string' ? row.status : null
}

// null when there is no Decisions list: the lane is dropped. open: decisions on no beat and in no cut.
function decisionsOf(raw, beats, scratchpad) {
  if (typeof scratchpad !== 'string') return null
  const list = decisionsFrom(scratchpad)
  if (!list.length) return null
  return {
    ticks: beats.filter(b => b.decisions.length).map(b => ({ n: b.n, ids: b.decisions })),
    texts: Object.fromEntries(list.map(d => [d.id, d.text])),
    open: coverage(list, raw).uncovered.map(d => ({ id: d.id, text: d.text })),
  }
}

// What the approval says, as of when the page was made.
function approvalOf(a) {
  const state = a?.state
  const changed = Array.isArray(a?.changed) ? a.changed.map(String) : []
  if (state === 'approved') return { state, changed: [], line: `approved ${String(a.approval?.at ?? '').slice(0, 10)}`.trim() }
  if (state === 'stale') return { state, changed, line: `changed since it was approved: ${changed.join(', ') || 'the cut as a whole'}` }
  if (state === 'broken') return { state, changed: [], line: String(a.message ?? 'the approval could not be read') }
  return { state: 'none', changed: [], line: 'not approved yet' }
}

function countStatus(frameByBeat, n) {
  const counts = { final: 0, standin: 0, card: 0 }
  for (let i = 1; i <= n; i++) {
    const s = frameByBeat.get(i)?.status
    if (s in counts) counts[s]++
  }
  return counts
}

// Voice source, best first: the recording (measured), a current draft (measured), then the estimate.
// A source that fails or is out of date falls to the next one and says why in the title.
function voiceLane(raw, read, starts, totalSec, { config, root, voicePlan, draft }) {
  const wpm = finite(config?.preview?.voice?.wpm) && config.preview.voice.wpm > 0 ? config.preview.voice.wpm : DEFAULT_WPM
  const lead = finite(config?.audio?.lead) ? config.audio.lead : DEFAULT_LEAD
  let why = ''

  if (typeof voicePlan === 'function') {
    try {
      const plan = voicePlan({ root, config, raw }, read)
      if (plan) {
        const segments = (plan.pieces ?? [])
          .filter(p => starts[p.beat - 1])
          .map(p => segment(p.beat, p.startFrame / read.fps, (p.startFrame + p.durFrames) / read.fps, starts[p.beat - 1].end, totalSec))
        return { source: 'recording', title: 'recording, measured', segments }
      }
    } catch {
      why = 'recording timing is out of date'
    }
  }

  if (draft) {
    // a draft with no voice lines (say missing or failing) measured nothing: the estimate stands, with the reason
    if (draft.ok === true && Array.isArray(draft.voiceLines) && draft.voiceLines.length) {
      const segments = draft.voiceLines
        .filter(l => starts[l?.n - 1] && finite(l.sec))
        .map(l => {
          const i = l.n - 1
          const at = finite(raw.beats[i]?.voiceAt) ? raw.beats[i].voiceAt : lead
          const lineStart = starts[i].start + at
          return segment(l.n, lineStart, lineStart + l.sec, starts[i].end, totalSec)
        })
      return { source: 'draft', title: 'draft voice, measured', segments }
    }
    why ||= draft.why || (draft.ok === true ? 'the draft has no voice' : 'the draft voice is out of date')
  }

  const segments = estimateVoice(raw, read, { config })
    .filter(Boolean)
    .map(e => segment(e.n, e.lineStart, e.end, e.beatEnd, totalSec))
  return { source: 'estimated', title: `estimated, ${wpm} words a minute${why ? `; ${why}` : ''}`, segments }
}
