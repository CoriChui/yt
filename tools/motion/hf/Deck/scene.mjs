// The Deck on HyperFrames, one to one with src/Deck.tsx: a deck of cards, one in front and the rest peeking out behind. Each card
// has a picture or a muted clip, a title and an optional line. The next card comes forward at its own `at`, else when its title is
// spoken (the `times` prop, less the voice lead, plus 0.4 s), else one `step` after the last; the first is in front when the deck
// arrives as one big card. Each card that comes forward pulses its edge once. Poses, shade and pulse are worked out here with the
// same helpers as the Remotion Deck (deckProgress, deckPose, bump) and written as one data-frames list a card, so every frame is
// the Remotion frame (test/hf-deck.test.mjs). A video card plays from its Sequence frame as frame PNGs on a canvas (the clip hook).
// On the 06 stage: flat cards, titles in weight 700 with no tight tracking, the line muted, the shade the stage colour.
import path from 'node:path'

import { CARD, deckPose, deckProgress } from '../../lib/deck.mjs'
import { deckExtent, fitToArea } from '../../lib/heading.mjs'
import { bump, onVoice, startsFor } from '../../lib/kit/timing.mjs'
import { mergeTokens } from '../../lib/kit/tokens.mjs'
import { fitSize, rowsOf } from '../../lib/layout.mjs'
import { clipFrames, clipInfo } from '../_shared/clip.mjs'
import { enterAttrs, headingHtml, kitFiles, kitPage, surfaceHtml } from '../_shared/kit.mjs'
import { lookOf, ratioOf } from '../_shared/look.mjs'
import { esc } from '../_shared/stage.mjs'

const HEADING_AT = 0.1
const HEADING_STEP = 0.05
const PAD = 60
const MEDIA_H = 540
const INNER = CARD.w - 2 * PAD
const TITLE = { w: INNER, h: 110, max: 84, min: 40, lh: 1.15 }
const LINE = { w: INNER, h: 100, max: 40, min: 28, lh: 1.3 }
const attr = v => JSON.stringify(v).replace(/"/g, '&quot;')
const r5 = v => Math.round(v * 1e5) / 1e5

/** When each card comes to the front, in seconds: its own `at`, else the voice, else a step on; never earlier than the card before it. */
export function cardTimes(props, tokens) {
  const { cards, step = 1.6, times } = props
  const lead = mergeTokens(tokens).stagger.voiceLead
  let from = 0
  const ats = cards.map((c, i) => {
    const found = startsFor(c.title, times, from)
    from = found.next
    const voice = found.starts.find(s => s !== undefined)
    return c.at ?? (i === 0 ? 0 : voice !== undefined ? onVoice(voice, lead) + 0.4 : 0.8 + i * step)
  })
  ats.forEach((a, i) => { if (i > 1 && a <= ats[i - 1]) ats[i] = ats[i - 1] + 0.4 })
  return ats
}

/** The heading words in page order, and when each card comes forward. */
export function revealPlan(props, tokens) {
  const { heading, cards = [] } = props
  const words = heading && String(heading).trim() ? String(heading).split(' ').map((w, i) => ({ text: w, at: HEADING_AT + i * HEADING_STEP })) : []
  return { words, marks: cardTimes({ ...props, cards }, tokens).map(at => ({ what: 'card', at })) }
}

/** When each card comes forward, one start per card (the first is 0, there from the start), as the scene schedules it. */
export function itemTimes(props, tokens) {
  return cardTimes({ ...props, cards: props.cards ?? [] }, tokens)
}

/**
 * Titles and lines that cannot fit their card at the smallest size, as sentences with the prop path. Remotion lets them run
 * past their box; the wider face makes that likelier, so the shot is stopped instead. `look` gives the face's width ratio.
 */
export function deckFitProblems(props, look) {
  const ratio = ratioOf(look, 'font')
  const out = []
  const check = (path, text, size, box) => {
    if (typeof text !== 'string' || !text.trim()) return
    const rows = rowsOf(text, size, box.w, ratio)
    const most = Math.floor(box.h / (size * box.lh))
    if (rows > most) out.push(`${path} is too long for its card: at the smallest size (${size} px) it takes ${rows} rows and ${most} fit; shorten it`)
  }
  ;(props.cards ?? []).forEach((c, i) => {
    check(`cards[${i}].title`, c?.title, TITLE.min, TITLE)
    check(`cards[${i}].line`, c?.line, LINE.min, LINE)
  })
  return out
}

/** Each card's frames: [frame, changed props] with x, y, rotation, opacity and boxShadow, plus the shade's opacity, one entry a frame that changes. */
function poses(props, ats, { fps, seconds }, tokens) {
  const total = Math.max(1, Math.round(seconds * fps))
  const ends = [-10, ...ats.slice(1)]
  const accent = a => `rgb(from var(--c-accent) r g b / ${a})`
  return props.cards.map((_, i) => {
    const card = []
    const shade = []
    let last = {}
    let lastShade
    for (let f = 0; f < total; f++) {
      const t = f / fps
      const pos = i - deckProgress(t, ends)
      const pose = deckPose(pos)
      const pulse = i > 0 && pos < 0.5 ? bump(t, ats[i] - 0.05, 0.5) : 0
      const now = {
        x: r5(pose.x), y: r5(pose.y), rotation: r5(pose.rot), opacity: pos > -1 ? 1 : 0,
        boxShadow: pulse > 0 ? `inset 0 0 0 1.5px ${accent(0.8)}, 0 0 0 ${r5(5 * pulse)}px ${accent(r5(0.24 * (1 - pulse)))}` : 'none',
      }
      const changed = Object.fromEntries(Object.entries(now).filter(([k, v]) => last[k] !== v))
      if (Object.keys(changed).length) card.push([f, changed])
      last = now
      const sh = r5(pose.shade)
      if (sh !== lastShade) shade.push([f, { opacity: sh }])
      lastShade = sh
    }
    return { card, shade }
  })
}

export async function build(props, ctx) {
  const { cards, heading } = props
  const look = lookOf(ctx.look)
  const { fps, seconds } = ctx
  const long = deckFitProblems(props, ctx.look)
  if (long.length) throw new Error(`Deck: ${long.join('; ')}`)
  const ratio = ratioOf(ctx.look, 'font')
  const ats = cardTimes(props, props.tokens)
  const frames = poses(props, ats, { fps, seconds }, props.tokens)
  const total = Math.round(seconds * fps)
  const scale = Math.min(ctx.width / 1920, ctx.height / 1080)
  const files = {}
  const inner = i => {
    const c = cards[i]
    let media = ''
    if (c.video) {
      const file = ctx.media?.[c.video]
      if (!file) throw new Error(`Deck: cards[${i}].video "${c.video}" is not a clip the shot carries (video: "file:~/path.mp4")`)
      // it plays from its Sequence frame: Remotion starts it 0.4 s before the card comes forward
      const start = Math.round(Math.max(0, ats[i] - 0.4) * fps)
      const need = total - start
      const cw = Math.round(INNER * scale)
      const ch = Math.round(MEDIA_H * scale)
      let count = 0
      if (need > 0) {
        const info = clipInfo(file)
        const k = Math.max(cw / info.width, ch / info.height)
        const clip = clipFrames({ file, start: 0, count: need, fps, fit: { width: Math.ceil(info.width * k), height: Math.ceil(info.height * k) }, dir: path.join(ctx.scratch, `clip${i}`) })
        clip.files.forEach((f, n) => { files[`clips/c${i}/f${String(n).padStart(5, '0')}.png`] = { file: f } })
        count = clip.files.length
      }
      media = `<canvas data-clip data-dir="clips/c${i}" data-start="${start / fps}" data-count="${count}" data-fps="${fps}" width="${cw}" height="${ch}" style="width:${INNER}px;height:${MEDIA_H}px;display:block"></canvas>`
    } else if (c.image) {
      if (!ctx.media?.[c.image]) throw new Error(`Deck: cards[${i}].image "${c.image}" is not a picture the shot carries (image: "file:~/path.png")`)
      media = `<img src="./${esc(c.image)}" style="display:block;width:${INNER}px;height:${MEDIA_H}px;object-fit:cover">`
    }
    const tsize = fitSize(c.title, { ...TITLE, ratio })
    const lsize = c.line ? fitSize(c.line, { ...LINE, ratio }) : 0
    return [
      `<div id="shade${i}" data-frames="${attr(frames[i].shade)}" style="position:absolute;inset:0;background:var(--c-bg);opacity:0;z-index:2"></div>`,
      `<div style="position:absolute;inset:0;padding:${PAD}px">`,
      `<div style="position:relative;width:${INNER}px;height:${MEDIA_H}px;border-radius:12px;overflow:hidden;background:var(--c-bg)">${media}</div>`,
      `<div style="margin-top:28px;color:var(--c-ink);font-weight:700;line-height:1.15;font-size:${tsize}px">${esc(c.title)}</div>`,
      c.line ? `<div style="margin-top:8px;color:var(--c-muted);line-height:1.3;font-size:${lsize}px">${esc(c.line)}</div>` : '',
      '</div>',
    ].join('')
  }
  // the card behind first, so the front card draws last, on top
  const stack = cards.map((_, i) => i).reverse().map(i => surfaceHtml(CARD2, { level: 3, radius: 28, look: ctx.look, overflow: 'hidden', attrs: `id="card${i}" data-frames="${attr(frames[i].card)}"`, inner: inner(i) })).join('')
  const box = 'position:absolute;left:0;top:0;width:1920px;height:1080px'
  const deck = `<div id="enter" ${enterAttrs({ kind: 'big', at: 0, dy: 900, scale: 1 })} style="${box};transform-origin:50% 50%">${stack}</div>`
  const { s, ty } = fitToArea(deckExtent(), heading)
  const fitted = s === 1 && ty === 0 ? deck : `<div style="position:absolute;inset:0;transform-origin:960px 0px;transform:translateY(${ty}px) scale(${s})">${deck}</div>`
  const body = headingHtml(heading, { at: HEADING_AT, look: ctx.look }) + fitted
  return { files: { 'index.html': kitPage(ctx, { tokens: props.tokens, body }), ...(await kitFiles()), ...files } }
}

const CARD2 = { x: CARD.left, y: CARD.top, w: CARD.w, h: CARD.h }
