// One ease and one set of durations per video. A video.json `motionStyle` names them:
//   "motionStyle": { "ease": "out", "durations": [0.25, 0.5, 0.9], "tolerance": 0.04, "why": "<the owner's words>" }
// A designed shot built from declarative tweens (data-tween on its page, see hf/_shared/kit-browser.mjs) is read back
// against it: a move that eases with another curve, or lasts a time that is not one of the set, is a warning. The render
// goes on. Pure opacity ramps may stay linear, and tweens under MIN_SEC are hits and pops, not moves; neither is checked.
import { EASE } from './kit/ease.mjs'

export const MIN_SEC = 0.12
export const DEFAULT_TOLERANCE = 0.04
const MAX_SHOWN = 4

const decode = (s) => s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'").replace(/&amp;/g, '&')

/** What is wrong with a motionStyle setting itself, as sentences (empty when it is fine). `known` are the ease names a page may use. */
export function motionStyleProblems(style, known = [...Object.keys(EASE), 'reveal']) {
  if (style === undefined || style === null) return []
  const p = []
  if (typeof style !== 'object' || Array.isArray(style)) return ['motionStyle must be an object with "ease" and "durations"']
  if (!known.includes(style.ease)) p.push(`motionStyle.ease "${style.ease}" is not an ease the kit has (${known.join(', ')})`)
  if (!Array.isArray(style.durations) || !style.durations.length || !style.durations.every((d) => Number.isFinite(d) && d > 0)) p.push('motionStyle.durations must be a list of seconds, each above 0')
  return p
}

/** The declarative tweens of a page: [{ ease, dur, from, to }], moves only (a `set` and anything under MIN_SEC left out). */
export function tweensOf(html) {
  const out = []
  for (const m of String(html).matchAll(/data-tween="([^"]*)"/g)) {
    let list
    try { list = JSON.parse(decode(m[1])) } catch { continue }
    if (!Array.isArray(list)) continue
    for (const t of list) if (t && Number.isFinite(t.dur) && t.dur >= MIN_SEC && t.set === undefined) out.push({ ease: t.ease ?? 'linear', dur: t.dur, from: t.from ?? {}, to: t.to ?? {} })
  }
  return out
}

const opacityOnly = (t) => Object.keys({ ...t.from, ...t.to }).every((k) => k === 'opacity')
const secs = (list) => [...new Set(list.map((d) => +d.toFixed(2)))].sort((a, b) => a - b).slice(0, MAX_SHOWN).join(', ')

/** Warnings (sentences) for one shot's page against the video's motionStyle. No style, no warnings. */
export function tweenStyleWarnings(html, style, shot = 'a shot') {
  if (!style || motionStyleProblems(style).length) return []
  const tol = style.tolerance ?? DEFAULT_TOLERANCE
  const moves = tweensOf(html)
  const out = []
  const wrongEase = moves.filter((t) => t.ease !== style.ease && !(t.ease === 'linear' && opacityOnly(t)))
  if (wrongEase.length) {
    const names = [...new Set(wrongEase.map((t) => t.ease))].slice(0, MAX_SHOWN).join(', ')
    out.push(`${shot}: ${wrongEase.length} of ${moves.length} tweens ease with ${names}; this video's ease is ${style.ease} (video.json motionStyle)`)
  }
  const wrongDur = moves.filter((t) => !opacityOnly(t) || t.ease !== 'linear').filter((t) => !style.durations.some((d) => Math.abs(d - t.dur) <= tol))
  if (wrongDur.length) out.push(`${shot}: ${wrongDur.length} of ${moves.length} tweens last ${secs(wrongDur.map((t) => t.dur))} s; this video's durations are ${style.durations.join(', ')} s, within ${tol} (video.json motionStyle)`)
  return out
}
