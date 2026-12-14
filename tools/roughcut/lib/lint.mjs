// yt cut lint: the cut list against its schema and the reader's own checks. Every
// problem names the beat, its label and its timeline time, so the owner can find it.
import { validate } from '../../core/lib/validate.mjs'
import { existsSync } from 'node:fs'
import { expandHome } from '../../core/lib/project.mjs'
import { memeSettings } from '../../meme/lib/py.mjs'
import { memeDir, vaultIds } from '../../meme/lib/vault.mjs'
import { memeOverSpeech } from '../../meme/lib/gap.mjs'
import { join } from 'node:path'
import { standinFlagProblem } from '../../motion/lib/standin.mjs'
import { mergeSpeech } from '../../audio/lib/music-duck.mjs'
import { musicFollowWarnings } from '../../audio/lib/music-follow.mjs'
import { musicSettings } from '../../audio/lib/music-library.mjs'
import { budgetSettings, cueBudget } from '../../audio/lib/sfx-budget.mjs'
import { sfxSettings } from '../../audio/lib/sfx.mjs'
import { cloneMarkProblems, clonedLines } from '../../voice/lib/clone-mark.mjs'
import { readCut } from './cut.mjs'
import { fileSeconds } from './music.mjs'
import { fmtSource, fmtTimeline, rawStarts, timelineStarts } from './timeline.mjs'
import { shortLint } from './short-lint.mjs'
import { ownSoundCueProblems } from './own-sound-cue.mjs'
import { durScaleChecks } from './dur-scale.mjs'
import { sharedKeyWarnings, shotClashWarnings } from './media-share.mjs'

const DEFAULT_DUR = { ratio: 1.8, slackSec: 2, wpm: null }

// Messages for schema rules that encode a channel rule, so the reason is said, not just the field.
const REASONS = {
  'fx/chips': 'fx.chips is not allowed: no on-screen label chips (AGENTS.md, Look and sound); say it in the voice or in a graphic\'s heading',
}


function schemaProblem(raw, starts, line) {
  const m = line.match(/^cut\.json: \/beats\/(\d+)(\/\S*)? (.*)$/)
  if (!m) return line.replace(/^cut\.json: /, 'cut list: ')
  const i = Number(m[1])
  const label = raw.beats[i]?.label ? ` "${raw.beats[i].label}"` : ''
  const field = (m[2] ?? '').slice(1)
  // the schema's one "not" rule on a beat is dur with out
  const reason = !field && m[3] === 'must NOT be valid' ? 'dur and out are both set; keep one' : REASONS[field] ?? `${field ? `${field.replaceAll('/', '.')} ` : ''}${m[3]}`
  return `beat ${i + 1}${label} at ${fmtTimeline(starts[i] ?? 0)}: ${reason}`
}

/** For checks that read the raw cut list: i -> 'beat 3 "Ring" at 0:07.5 (source A 1:27:51)'. Works on a broken cut too. */
export function rawPlacer(raw, config) {
  const fps = Number.isInteger(raw?.fps) && raw.fps > 0 ? raw.fps : config.timeline.fps
  const starts = rawStarts(Array.isArray(raw?.beats) ? raw.beats : [], fps)
  return i => {
    const b = raw.beats?.[i]
    const s = starts[i]
    const source = b?.src && s?.span?.inSec != null ? ` (source ${b.src} ${fmtSource(s.span.inSec)})` : ''
    return `beat ${i + 1}${b?.label ? ` "${b.label}"` : ''} at ${fmtTimeline(s?.start ?? 0)}${source}`
  }
}

// A meme sound plays in silence after the voice, never under it. Only with the timed voice (speech spans): before it is
// timed there is no real speech to test. A sound whose file length is unknown is skipped.
function memeSpeechProblems(raw, { config, speech, fileSec }) {
  const cues = Array.isArray(raw?.sfx) ? raw.sfx : []
  if (!speech || !cues.some((c) => typeof c?.meme === 'string')) return []
  const dir = memeDir(config)
  const timed = []
  for (const c of cues) {
    if (typeof c?.meme !== 'string' || typeof c.file !== 'string') continue
    const at = Number(c.at)
    const durSec = fileSec(join(dir, c.file))
    if (Number.isFinite(at) && durSec) timed.push({ name: c.meme, at, durSec })
  }
  return memeOverSpeech(timed, speech).map((x) => `meme sound "${x.name}" at ${fmtTimeline(x.at)} plays over the voice (${fmtTimeline(x.from)} to ${fmtTimeline(x.to)}). A meme sound goes in silence after the voice; for one after a word mid-line, set its anchor and run yt meme gap`)
}

// Meme beats and meme cues: the id is in the vault and the file is there. The vault is read only when the cut
// has a meme, so a video without memes never touches it. An injected vault (a Set of ids) wins.
function memeProblems(raw, { config, vault, where }) {
  const beats = Array.isArray(raw?.beats) ? raw.beats : []
  const cues = Array.isArray(raw?.sfx) ? raw.sfx : []
  const memeBeats = beats.map((b, i) => [b, i]).filter(([b]) => typeof b?.meme === 'string')
  const memeCues = cues.map((c, i) => [c, i]).filter(([c]) => typeof c?.meme === 'string')
  if (!memeBeats.length && !memeCues.length) return []
  const ids = vault ?? vaultIds(memeSettings(config).vault)
  const out = []
  for (const [b, i] of memeBeats) {
    if (!ids.has(b.meme)) out.push(`${where(i)}: meme "${b.meme}" is not in the vault; run yt meme get`)
    const file = typeof raw.media?.[b.src] === 'string' ? expandHome(raw.media[b.src]) : null
    if (file && !existsSync(file)) out.push(`${where(i)}: meme "${b.meme}" file is missing (${file}); run yt meme get`)
  }
  for (const [c, i] of memeCues) {
    if (!ids.has(c.meme)) out.push(`sfx cue ${i + 1} at ${c.at}: meme "${c.meme}" is not in the vault; run yt meme get`)
  }
  return out
}

// Music cues that play under the voice without underVoice: true (the render holds them silent there). speech: the
// timed voice as [{ start, end }] timeline seconds, or null before the voice is timed, when every beat with a voice
// line counts as speech. A sting with no "to" is counted over its first beat only (its file's length is not known here).
function musicOverlapWarnings(raw, read, speech, config) {
  const cues = Array.isArray(raw?.music) ? raw.music : []
  if (!cues.length || !read) return []
  const settings = musicSettings(config)
  const beats = timelineStarts(read)
  const spans = speech ?? raw.beats.map((b, i) => (typeof b?.voice === 'string' && b.voice.trim() ? { start: beats[i].start, end: beats[i].end } : null)).filter(Boolean)
  const talk = mergeSpeech(spans, speech ? settings.duck.minPauseSec : 0)
  const out = []
  cues.forEach((c, i) => {
    if (c?.underVoice === true || !beats[c?.from - 1]) return
    const start = beats[c.from - 1].start
    const end = (beats[(c.to ?? c.from) - 1] ?? beats[c.from - 1]).end
    let total = 0
    let first = null
    for (const t of talk) {
      const len = Math.min(end, t.end) - Math.max(start, t.start)
      if (len > 1e-9) {
        total += len
        first ??= Math.max(start, t.start)
      }
    }
    if (first === null || total < settings.overlapWarnSec) return
    const range = c.to && c.to !== c.from ? `beats ${c.from} to ${c.to}` : `beat ${c.from}`
    out.push(`music cue ${i + 1} (${range}) plays under the voice from ${fmtTimeline(first)} for ${total.toFixed(1)} s without underVoice: true. It is held silent there. AGENTS.md: music under the voice only when the owner asks.`)
  })
  return out
}

// A music cue with an end ("to") whose track is shorter than the cue: the music stops while the cue still runs. fileSec(path):
// the track's length, or null when it can't be read (a missing file is skipped; the build says so).
function shortTrackWarnings(read, fileSec) {
  const cues = read?.music ?? []
  if (!cues.length) return []
  const beats = timelineStarts(read)
  const out = []
  cues.forEach((c, i) => {
    if (c.to === null || !beats[c.to - 1]) return
    const file = read.media[c.src]
    const len = file ? fileSec(file) : null
    if (!Number.isFinite(len)) return
    const start = beats[c.from - 1].start
    const end = beats[c.to - 1].end
    const stopsAt = start + (len - c.inSec)
    if (stopsAt < end - 0.05) out.push(`music cue ${i + 1} (${c.from === c.to ? `beat ${c.from}` : `beats ${c.from} to ${c.to}`}): the track stops at ${fmtTimeline(Math.max(start, stopsAt))}; extend it (yt audio music extend) or shorten the cue`)
  })
  return out
}

// A beat overlay (kinetic type) that runs past its beat's end: the timeline cuts it there, so its exit is lost. fileSec(path):
// the file's length, or null when it can't be read (a missing file is skipped; the build says so). A media key not in media is
// readCut's problem.
function overlayFitProblems(read, fileSec, where) {
  if (!read) return []
  const beats = timelineStarts(read)
  return read.beats.flatMap((b, i) => {
    if (!b.overlay) return []
    const len = fileSec(read.media[b.overlay.src])
    const room = beats[i].end - beats[i].start
    if (b.overlay.atSec >= room) return [`${where(i)}: overlay "${b.overlay.src}" starts at ${b.overlay.atSec} s, after the beat ends (${room.toFixed(2)} s long)`]
    if (!Number.isFinite(len) || b.overlay.atSec + len <= room + 0.5 / read.fps) return []
    return [`${where(i)}: overlay "${b.overlay.src}" runs ${(b.overlay.atSec + len - room).toFixed(2)} s past the beat's end (at ${b.overlay.atSec} s + ${len.toFixed(2)} s, the beat is ${room.toFixed(2)} s on the timeline); start it earlier or trim the file`]
  })
}

// A beat marked ownSound plays its own sound (a game's tune): a voice line over it talks over the thing the beat is for.
function ownSoundWarnings(raw, where) {
  const beats = Array.isArray(raw?.beats) ? raw.beats : []
  return beats.flatMap((b, i) => (b?.ownSound === true && typeof b.voice === 'string' && b.voice.trim() ? [`${where(i)}: has a voice line and is marked ownSound; its own sound is the point of the beat, so move the line to a beat next to it (the voice is mixed over the clip's sound at -12 dB)`] : []))
}

// The effects budget (audio.sfx.budget, owner decision D5): story moments only, about 4 a minute. Reads the sfx list as
// written, on the forgiving raw clock, so it runs even when another part of the cut is broken. A role that is not one of the
// house kinds is a warning: the house page can add kinds that config does not list. The total comes from the raw clock while a
// cue's `at` is a timeline time, so on a cut with speedBy or tighten changes the average can be a little off; fine for a budget.
function soundCueChecks(raw, config, fps) {
  const cues = Array.isArray(raw?.sfx) ? raw.sfx : []
  if (!cues.length) return { problems: [], warnings: [] }
  const beats = Array.isArray(raw?.beats) ? raw.beats : []
  const totalSec = rawStarts([...beats, { placeholder: 0 }], fps).at(-1).start
  const r = cueBudget(cues, { totalSec, settings: budgetSettings(config) })
  const say = x => `sfx cue ${x.cue} at ${fmtTimeline(x.at)}: ${x.text}`
  const kinds = sfxSettings(config).house.kinds
  const roles = cues.flatMap((c, i) => (typeof c?.role === 'string' && c.role && !kinds.includes(c.role) ? [`sfx cue ${i + 1} at ${c.at}: role "${c.role}" is not one of the house kinds (${kinds.join(', ')})`] : []))
  return { problems: r.problems.map(say), warnings: [...r.warnings.map(say), ...roles] }
}

const defaultFileSec = file => {
  try {
    return existsSync(file) ? fileSeconds(file) : null
  } catch {
    return null
  }
}

// musicFileSec(path): a file's length in seconds (the music tracks and the beat overlays), or null.
// root: the video folder (voice.file is relative to it). cloned: the lines in the owner's cloned voice; left out, they are
// read from the sidecar of voice.file. A cloned beat with no synthetic mark is a problem with no waiver.
// file: the list's own path; with root it tells a Short (shorts/<name>/cut.json), which gets the Short rules (short-lint.mjs).
// No camera push on footage (channel rule, owner 2026-12-14, C295). fx.drift scales the picture over the beat and snaps back at the
// cut. A designed shot (type "graphic") may drift on a hold; footage may not. An fx with no drift still gives the sidebar crop.
function footageDriftProblems(raw, where) {
  const out = []
  ;(Array.isArray(raw?.beats) ? raw.beats : []).forEach((b, i) => {
    if (typeof b?.src !== 'string' || b.type === 'graphic' || !(Number(b.fx?.drift) > 0)) return
    out.push(`${where(i)}: fx.drift is a push on footage, and footage gets no camera push; use fx {} for the crop (a slow push is for stills and designed holds)`)
  })
  return out
}

export function lint(raw, { config, vault = null, motion = [], speech = null, musicFileSec = defaultFileSec, root = null, cloned = undefined, file = null }) {
  const fps = Number.isInteger(raw?.fps) && raw.fps > 0 ? raw.fps : config.timeline.fps
  const starts = rawStarts(Array.isArray(raw?.beats) ? raw.beats : [], fps).map(s => s.start)
  const problems = validate('cut', raw).map(l => {
    // name the unknown field, which ajv keeps in params rather than the message
    return schemaProblem(raw, starts, l)
  })
  let read = null
  try {
    read = readCut(raw, { config })
  } catch (e) {
    problems.push(...e.message.split('\n').slice(1).map(s => s.trim()).filter(Boolean))
  }
  const dur = durScaleChecks(raw, read, { fileSec: musicFileSec, where: rawPlacer(raw, config), th: { ...DEFAULT_DUR, ...(config.qa?.durScale ?? {}) }, wpm: config.preview?.voice?.wpm })
  problems.push(...dur.problems)
  problems.push(...memeProblems(raw, { config, vault, where: rawPlacer(raw, config) }))
  problems.push(...memeSpeechProblems(raw, { config, speech, fileSec: musicFileSec }))
  problems.push(...cloneMarkProblems(raw, { lines: cloned ?? clonedLines({ config, root }), vendorNames: config.packaging?.vendorNames ?? [], where: rawPlacer(raw, config) }))
  // the motion shots: a standin flag is true or false, nothing else
  for (const shot of motion ?? []) {
    const bad = standinFlagProblem(shot)
    if (bad) problems.push(bad)
  }
  const sound = soundCueChecks(raw, config, fps)
  problems.push(...sound.problems)
  problems.push(...ownSoundCueProblems(raw, rawPlacer(raw, config)))
  problems.push(...footageDriftProblems(raw, rawPlacer(raw, config)))
  problems.push(...overlayFitProblems(read, musicFileSec, rawPlacer(raw, config)))
  const warnings = [...dur.warnings, ...musicOverlapWarnings(raw, read, speech, config), ...shortTrackWarnings(read, musicFileSec), ...musicFollowWarnings(raw, { config, file }), ...ownSoundWarnings(raw, rawPlacer(raw, config)), ...sound.warnings, ...sharedKeyWarnings(raw, rawPlacer(raw, config)), ...shotClashWarnings(raw, rawPlacer(raw, config))]
  const notes = []
  if (root) {
    const s = shortLint(raw, { config, root, file, motion })
    problems.push(...s.problems)
    warnings.push(...s.warnings)
    notes.push(...s.notes)
  }
  // notes (a stack apart on purpose) are said, never counted as warnings; the key is there only when there is one
  return { problems: [...new Set(problems)], warnings, ...(notes.length ? { notes } : {}) }
}
