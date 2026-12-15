// The gold set (owner, 2026-12-15: "how do we get real golden sets"): real talk at the moments viewers replayed most (gold) and
// skipped (reject), cut from the auto captions of outlier videos with YouTube's Most Replayed heatmap. The writer reads it as
// the bar, the judge panel scores a line against it. No model and no disk here but readGold/writeGold, so tests run it as is.
// Heatmap: [{ start_time, end_time, value }] with value 0 to 1 (yt-dlp's info json `heatmap`). Captions: parseVtt cues.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

import { normalizeTalk, situationOf } from './passages.mjs'

export const GOLD_VERSION = 1
/** Defaults: gold peaks and reject dips per video, the least gap between two, the head and tail left out, the passage size. */
export const DEFAULTS = { top: 3, dips: 2, gapSec: 45, skipHead: 0.04, skipTail: 0.06, minPeak: 0.6, leadSec: 8, tailSec: 3, minWords: 14, maxWords: 80 }

const r2 = (x) => Math.round(x * 100) / 100
const words = (t) => String(t ?? '').split(/\s+/).filter(Boolean)

/** A heatmap as clean segments, or [] when it is missing or broken. */
export function segments(heatmap) {
  if (!Array.isArray(heatmap)) return []
  return heatmap.map((h) => ({ start: Number(h.start_time), end: Number(h.end_time), value: Number(h.value) })).filter((h) => [h.start, h.end, h.value].every(Number.isFinite) && h.end > h.start)
}

/**
 * The replay peaks and the lowest dips of a video: { peaks, dips }, each [{ start, end, value }]. The first seconds (everyone is
 * there) and the end screen are left out. Peaks need `minPeak` and sit `gapSec` apart; dips are below the video's mean.
 */
export function peaksOf(heatmap, durationSec, o = {}) {
  const c = { ...DEFAULTS, ...o }
  const segs = segments(heatmap)
  const total = durationSec || segs.at(-1)?.end || 0
  const body = segs.filter((s) => s.start >= total * c.skipHead && s.end <= total * (1 - c.skipTail))
  const spaced = (list, n) => {
    const out = []
    for (const s of list) {
      if (out.length >= n) break
      if (out.every((t) => Math.abs((t.start + t.end) / 2 - (s.start + s.end) / 2) >= c.gapSec)) out.push(s)
    }
    return out.sort((a, b) => a.start - b.start)
  }
  const mean = body.length ? body.reduce((x, s) => x + s.value, 0) / body.length : 0
  return {
    peaks: spaced([...body].filter((s) => s.value >= c.minPeak).sort((a, b) => b.value - a.value || a.start - b.start), c.top),
    dips: spaced([...body].filter((s) => s.value < mean).sort((a, b) => a.value - b.value || a.start - b.start), c.dips),
  }
}

/** The talk of the cues around a segment as one passage, or null when it holds fewer than minWords words (a silent stretch). */
export function passageAt(cues, seg, o = {}) {
  const c = { ...DEFAULTS, ...o }
  const from = seg.start - c.leadSec
  const to = seg.end + c.tailSec
  const text = normalizeTalk(cues.filter((q) => q.end > from && q.start < to).map((q) => q.text).join(' '))
  const w = words(text)
  if (w.length < c.minWords) return null
  return w.slice(0, c.maxWords).join(' ')
}

const TAGS = {
  reaction: /\b(?:oh|wow|whoa|no way|what the|oh no|ha+|lol|oops|yikes|come on|nice|gotcha|damn|wait what)\b/i,
  failure: /\b(?:broke|broken|crash(?:ed|es)?|fail(?:ed|s|ure)?|wrong|stuck|lost|dead|destroyed|disaster|nothing happened|doesn'?t work|didn'?t work)\b/i,
  turn: /\b(?:but then|turns? out|suddenly|instead|plot twist|out of nowhere|and then)\b/i,
  comeback: /\b(?:finally|it works|got it|fixed|there we go|comeback|just in time)\b/i,
  joke: /\b(?:funny|joke|ridiculous|absurd|of course|apparently|somehow|because why not)\b/i,
}
/** What kind of moment a passage is, from its words: any of reaction, failure, turn, comeback, joke. */
export const tagsOf = (text) => Object.entries(TAGS).filter(([, re]) => re.test(String(text).replace(/[’‘]/g, "'"))).map(([t]) => t)

const mmss = (sec) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`

/** One gold or reject entry. kind is "gold" or "reject". */
export function entryOf({ video, channel = '', title = '', views = null, kind, seg, text, durationSec = 0, source = 'heatmap', styles = [] }) {
  const mid = (seg.start + seg.end) / 2
  return {
    id: `${video}-${kind[0]}${Math.floor(seg.start)}`,
    kind, source, video, channel, title, ...(views != null ? { views } : {}), ...(styles.length ? { styles } : {}),
    t: mmss(seg.start), startSec: r2(seg.start), value: r2(seg.value),
    moment: situationOf(text, { startSec: mid, totalSec: durationSec }), tags: tagsOf(text),
    words: words(text).length, text,
    url: `https://www.youtube.com/watch?v=${video}&t=${Math.floor(seg.start)}s`,
  }
}

/**
 * The entries of one video: its gold peaks and reject dips as caption passages. info: { id, channel, title, view_count, duration,
 * heatmap }. cues: parseVtt output. A segment with no talk is skipped; counts say what was dropped and why.
 */
export function entriesFor(info, cues, o = {}) {
  const dur = Number(info.duration) || 0
  const { peaks, dips } = peaksOf(info.heatmap, dur, o)
  const out = []
  const count = { peaks: peaks.length, dips: dips.length, silent: 0 }
  for (const [kind, list] of [['gold', peaks], ['reject', dips]]) {
    for (const seg of list) {
      const text = passageAt(cues, seg, o)
      if (!text) {
        count.silent++
        continue
      }
      out.push(entryOf({ video: info.id, channel: info.channel ?? '', title: info.title ?? '', views: info.view_count ?? null, kind, seg, text, durationSec: dur, styles: o.styles ?? [] }))
    }
  }
  return { entries: out, count }
}

/** The gold file as { version, entries } with `fresh` added; an entry with the same id is replaced. Sorted by video then time. */
export function mergeGold(cur, fresh, { replaceVideos = [] } = {}) {
  const drop = new Set(replaceVideos)
  const keep = (cur?.entries ?? []).filter((e) => !drop.has(e.video) || e.source !== 'heatmap')
  const by = new Map(keep.map((e) => [e.id, e]))
  for (const e of fresh) by.set(e.id, e)
  return { version: GOLD_VERSION, entries: [...by.values()].sort((a, b) => a.video.localeCompare(b.video) || a.startSec - b.startSec) }
}

export function readGold(file) {
  if (!file || !existsSync(file)) return { version: GOLD_VERSION, entries: [] }
  try {
    const j = JSON.parse(readFileSync(file, 'utf8'))
    return { version: GOLD_VERSION, entries: Array.isArray(j.entries) ? j.entries : [] }
  } catch {
    return { version: GOLD_VERSION, entries: [] }
  }
}

export function writeGold(file, gold) {
  mkdirSync(dirname(file), { recursive: true })
  const part = `${file}.part-${process.pid}`
  writeFileSync(part, `${JSON.stringify(gold, null, 2)}\n`)
  renameSync(part, file)
}

/** { gold, reject, videos } counts. */
export function goldCounts(gold) {
  const es = gold.entries ?? []
  return { gold: es.filter((e) => e.kind === 'gold').length, reject: es.filter((e) => e.kind === 'reject').length, videos: new Set(es.map((e) => e.video)).size }
}

const clip = (t, n) => {
  const w = words(t)
  return w.length <= n ? t : `${w.slice(0, n).join(' ')} ...`
}

/**
 * The text for the writer and the judges: real talk at replayed peaks (the bar) and at skipped dips (what to stay away from).
 * `moment` (a situation or a tag) picks the matching ones first; `max` of each kind, each clipped to `clipWords` words. '' when empty.
 * Own lines (source "retention") are marked as this channel's own viewers.
 */
export function goldText(gold, { moment = null, max = 4, clipWords = 45 } = {}) {
  const es = gold.entries ?? []
  const pick = (kind) => {
    const all = es.filter((e) => e.kind === kind)
    const fit = (e) => (moment && (e.moment === moment || (e.tags ?? []).includes(moment) ? 0 : 1)) || 0
    return [...all].sort((a, b) => fit(a) - fit(b) || b.value * (kind === 'gold' ? 1 : -1) - a.value * (kind === 'gold' ? 1 : -1) || a.id.localeCompare(b.id)).slice(0, max)
  }
  const g = pick('gold')
  const r = pick('reject')
  if (!g.length && !r.length) return ''
  const line = (e) => `- [${e.moment}${e.tags?.length ? `, ${e.tags.join('/')}` : ''}${e.source === 'retention' ? ', this channel\'s own viewers' : ''}] "${clip(e.text, clipWords)}"`
  return `Real talk from videos like this, cut where viewers replayed (Most Replayed) or left. Gold is the bar for how a moment is carried by the words: learn the move, never copy a line. Reject is what viewers skipped.\n${g.length ? `Gold:\n${g.map(line).join('\n')}\n` : ''}${r.length ? `Reject:\n${r.map(line).join('\n')}\n` : ''}`
}

/**
 * A shipped video's own retention as gold and reject lines. reading: a measure reading ({ replays, dips } with beat and label);
 * cut: { beats: [{ label, voice }] }. A replay peak on a beat with a voice line is gold, a dip on one is a reject; a beat with no
 * line is skipped. Returns { entries, skipped } where entries are verdict-style rows (like or reject, source retention).
 */
export function retentionEntries(reading, cut, { video = '' } = {}) {
  const byLabel = new Map((cut?.beats ?? []).map((b) => [b.label, b]))
  const out = []
  const skipped = []
  for (const [list, kind] of [[reading?.replays ?? [], 'like'], [reading?.dips ?? [], 'reject']]) {
    for (const e of list) {
      const b = byLabel.get(e.label)
      const line = String(b?.voice ?? '').replace(/\s+/g, ' ').trim()
      if (!line) {
        skipped.push({ label: e.label ?? null, why: 'no voice line on that beat' })
        continue
      }
      out.push({ kind, type: kind === 'reject' ? 'flat' : 'funny', text: line, beat: e.label, words: `${kind === 'like' ? 'replay peak' : 'viewers left'} at ${e.at ?? mmss(e.sec ?? 0)} in ${video || reading?.videoId || 'the shipped video'} (${reading?.label ?? 'reading'})`, source: 'retention' })
    }
  }
  return { entries: out, skipped }
}
