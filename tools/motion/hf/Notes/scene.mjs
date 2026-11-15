// The Notes on HyperFrames, one to one with src/Notes.tsx: one or two sheets of paper with lines copied from real files, each
// tilting in from its own side, one short phrase lit like a marker. Words on the `cover` list (private text) are hidden under a
// solid patch in the sheet's colour. The sheets are the paper colours of the look (look.motion.paper), not the stage: documents are
// pictures. Positions, sizes and times come from the same helpers as the Remotion Notes; the tilt, slide, fade, marker and
// divider match it frame by frame (test/hf-notes.test.mjs). The sheet text is the look's mono face at 112.5% width, so a page
// holds fewer characters a row than on Remotion: a page that no longer fits is refused with a sentence.
import { notesExtent, fitToArea } from '../../lib/heading.mjs'
import { mergeTokens } from '../../lib/kit/tokens.mjs'
import { rowsOf } from '../../lib/layout.mjs'
import { pieces, sheetRows, sheetSize } from '../../lib/notesText.mjs'
import { enterAttrs, headingHtml, kitFiles, kitPage, surfaceHtml } from '../_shared/kit.mjs'
import { lookOf, ratioOf } from '../_shared/look.mjs'
import { esc } from '../_shared/stage.mjs'

const HEADING_AT = 0.1
const HEADING_STEP = 0.05
const GLOW_AT = 1.5
const attr = v => JSON.stringify(v).replace(/"/g, '&quot;')

const atOf = (p, i) => p.at ?? 0.2 + i * 0.8

/** The heading words, then when each sheet lands and when the marker sweeps (only when a page has a phrase to light). */
export function revealPlan(props, tokens) {
  const { heading, pages = [], glowAt = GLOW_AT } = props
  const words = heading && String(heading).trim() ? String(heading).split(' ').map((w, i) => ({ text: w, at: HEADING_AT + i * HEADING_STEP })) : []
  const marks = pages.map((p, i) => ({ what: 'sheet', at: atOf(p, i) }))
  if (pages.some(p => p?.glow && String(p.glow).trim())) marks.push({ what: 'marker', at: glowAt })
  return { words, marks }
}

/** When each sheet lands, one start per sheet, as the scene schedules it. */
export function itemTimes(props, tokens) {
  return (props.pages ?? []).map(atOf)
}

/** Pages whose wrapped rows no longer fit the sheet at the look's mono face, as sentences. Pages Remotion's own count already refuses are left to it. */
export function notesFitProblems(props, look) {
  const pages = props.pages ?? []
  const ratio = ratioOf(look, 'mono')
  const out = []
  pages.forEach((g, i) => {
    if (!Array.isArray(g?.lines) || !g.lines.every(l => typeof l === 'string')) return
    const s = sheetSize(pages.length)
    const rows = g.lines.reduce((n, l) => n + Math.max(1, rowsOf(l, s.font, s.w - 2 * s.pad, ratio)), 0)
    const { rows: base, room } = sheetRows(g.lines, pages.length)
    if (rows > room && base <= room) out.push(`pages[${i}] has ${rows} rows and the sheet holds ${room} at this face's width: cut lines`)
  })
  return out
}

export async function build(props, ctx) {
  const { pages, cover = [], glowAt = GLOW_AT, heading } = props
  const look = lookOf(ctx.look)
  if (!look.paper) throw new Error('Notes: the look has no paper (look.motion.paper: sheet, ink, graphite, rule)')
  const tok = mergeTokens(props.tokens)
  const bad = notesFitProblems(props, ctx.look)
  if (bad.length) throw new Error(`Notes: ${bad.join('; ')}`)
  const single = pages.length === 1
  const S = sheetSize(pages.length)
  const divider = single ? '' : `<div id="divider" data-tween="${attr([{ at: 0.2, dur: 0.4, ease: 'linear', from: { opacity: 0 }, to: { opacity: 1 } }])}" style="position:absolute;left:958px;top:120px;width:3px;height:840px;background-image:linear-gradient(var(--c-line) 50%, transparent 50%);background-size:3px 16px;opacity:0"></div>`
  const sheets = pages.map((p, i) => {
    const at = atOf(p, i)
    const from = p.from ?? (i === 0 ? 'left' : 'right')
    const dir = from === 'left' ? -1 : 1
    const restX = single ? (1920 - S.w) / 2 : from === 'left' ? 960 - 60 - S.w : 960 + 60
    const top = (1080 - S.h) / 2 + (i % 2) * 24
    const base = single ? -1 : dir
    const text = p.lines.map((ln, j) => `<div style="min-height:${S.font * S.lh}px">${pieces(ln, p.glow ?? '', cover).map((s, m) => {
      if (s.covered) return `<span style="background:var(--paper-sheet);color:transparent;box-shadow:0 0 0 3px var(--paper-sheet)">${esc(s.text)}</span>`
      if (s.lit) {
        const id = i === 0 && j === firstLit(p, cover) && m === firstLitPiece(ln, p.glow, cover) ? ' id="lit0"' : ''
        return `<span${id} data-tween="${attr([{ at: glowAt, dur: 0.5, ease: 'inOut', from: { '--lit': 0 }, to: { '--lit': 1 } }])}" style="--lit:0;background-image:linear-gradient(var(--h-point), var(--h-point));background-repeat:no-repeat;background-size:calc(var(--lit) * 100%) 100%;padding:0 4px">${esc(s.text)}</span>`
      }
      return `<span>${esc(s.text)}</span>`
    }).join('')}</div>`).join('')
    const inner = [
      `<div class="mono" style="font-size:${S.font * 0.8}px;color:var(--paper-graphite);padding-bottom:14px;margin-bottom:20px;border-bottom:2px solid var(--paper-rule);min-height:${S.font * 1.2}px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(p.file ?? '')}</div>`,
      `<div class="mono" style="font-size:${S.font}px;line-height:${S.lh};color:var(--paper-ink);white-space:pre-wrap;word-break:break-word">${text}</div>`,
    ].join('')
    // the tilt turns the box about its centre and the slide runs inside the turned frame, as the Remotion wrapper's rotate and transform do
    const tilt = attr([{ at, dur: tok.dur.dolly, ease: 'dolly', from: { rotation: base * 9.6 }, to: { rotation: base * 1.6 } }])
    const sheet = surfaceHtml({ x: 0, y: 0, w: S.w, h: S.h }, { level: 2, radius: 8, look: ctx.look, overflow: 'hidden', enter: { kind: 'big', at, dx: dir * 900, dy: 0 }, attrs: `id="enter${i}"`, extraStyle: ['background:var(--paper-sheet)', `padding:${S.pad}px`], inner })
    return `<div id="sheet${i}" data-tween="${tilt}" style="position:absolute;left:${restX}px;top:${top}px;width:${S.w}px;height:${S.h}px;transform-origin:50% 50%">${sheet}</div>`
  }).join('')
  const { s, ty } = fitToArea(notesExtent(pages.length), heading)
  const group = divider + sheets
  const fitted = s === 1 && ty === 0 ? group : `<div style="position:absolute;inset:0;transform-origin:960px 0px;transform:translateY(${ty}px) scale(${s})">${group}</div>`
  const body = headingHtml(heading, { at: HEADING_AT, look: ctx.look }) + fitted
  return { files: { 'index.html': kitPage(ctx, { tokens: props.tokens, body }), ...(await kitFiles()) } }
}

// the first lit span of the shot (the one the tests read the marker from)
const firstLit = (p, cover) => p.lines.findIndex(l => pieces(l, p.glow ?? '', cover).some(s => s.lit))
const firstLitPiece = (line, glow, cover) => pieces(line, glow ?? '', cover).findIndex(s => s.lit)
