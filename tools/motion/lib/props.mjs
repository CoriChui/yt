// What each generic scene needs in its props, checked before a render so a slip shows as a plain sentence
// ("Quote: needs source") and not as a blank frame or a crash inside the renderer. Pure: props in, a list of
// problems out. Scenes that are not listed here are not checked. BASE holds the shape checks every scene starts from;
// HF_CHECKS (the list sceneProblems uses) adds the rules of each scene in tools/motion/hf/<Scene>/.
import { faceOf, missingGlyphs } from '../hf/_shared/fonts.mjs'
import { ratioOf } from '../hf/_shared/look.mjs'
import { HEADING, headingFit, headingTooLong } from './heading.mjs'
import { deckFitProblems } from '../hf/Deck/scene.mjs'
import { dotPropProblems } from '../hf/Dot/scene.mjs'
import { mugPropProblems } from '../hf/Mug/scene.mjs'
import { starterDepthProblems } from '../hf/StarterDepth/scene.mjs'
import { starterLightProblems } from '../hf/StarterLight/scene.mjs'
import { starterShaderProblems } from '../hf/StarterShader/scene.mjs'
import { notesFitProblems } from '../hf/Notes/scene.mjs'
import { standInFitProblems } from '../hf/StandIn/scene.mjs'
import { quoteTooLong } from '../hf/Quote/scene.mjs'
import { oneRowProblems } from '../hf/Lines/scene.mjs'
import { MAX_COLUMNS, MAX_ROWS, barsFitProblems, tonesOf } from '../hf/Bars/scene.mjs'
import { MAX_MINUTES, MAX_ROWS as MG_MAX_ROWS, minuteGridFitProblems } from '../hf/MinuteGrid/scene.mjs'
import { isPortrait, portraitTextProblems } from './portrait.mjs'
import { MAX_FAILS, VALUE_TONES, ownerMarkProblems } from '../hf/_shared/devices.mjs'
import { markedWords, paceOf, timesOk } from './quoteMarks.mjs'
import { sheetRows } from './notesText.mjs'
import { MAX_PANES, footageRefs } from './standin.mjs'
import { shortShotProblems } from './short-props.mjs'
import { followProblems } from './track.mjs'

const isStr = v => typeof v === 'string' && v.trim() !== ''
const isNum = v => typeof v === 'number' && Number.isFinite(v)

const BASE = {
  Picture(p, bad) {
    if (!isStr(p.image)) bad('needs image ("file:~/path.png")')
    if (p.fit !== undefined && !['cover', 'contain'].includes(p.fit)) bad('fit is "cover" or "contain"')
    if (p.push !== undefined && !(isNum(p.push) && p.push >= 0 && p.push <= 0.2)) bad('push is a number from 0 to 0.2')
    const l = p.loop
    if (l !== undefined) {
      if (!['x', 'y', 'w', 'h', 'at'].every(k => isNum(l?.[k]))) bad('loop needs x, y, w, h (fractions of the frame) and at (seconds)')
      else if (l.x < 0 || l.y < 0 || l.x + l.w > 1 || l.y + l.h > 1) bad('loop box is inside the frame (x, y, w, h are fractions from 0 to 1)')
    }
  },
  Doodle(p, bad) {
    const o = p.pop
    if (!o || typeof o !== 'object') return bad('needs pop: { image, at, hold (optional), x, y, h, tilt }')
    if (!isStr(o.image)) bad('pop needs image ("file:~/path.png")')
    for (const k of ['at', 'x', 'y', 'h', 'tilt']) if (!isNum(o[k])) bad(`pop.${k} must be a number`)
    if (o.hold !== undefined && !isNum(o.hold)) bad('pop.hold must be a number (or left out: the card then leaves as the shot ends)')
    if (isNum(o.x) && (o.x < 0 || o.x > 1)) bad('pop.x is a fraction of the frame width (0 to 1)')
    if (isNum(o.y) && (o.y < 0 || o.y > 1)) bad('pop.y is a fraction of the frame height (0 to 1)')
    if (isNum(o.h) && (o.h <= 0 || o.h > 0.9)) bad('pop.h is a fraction of the frame height (up to 0.9)')
  },
  Lines(p, bad) {
    if (!Array.isArray(p.lines) || p.lines.length < 1 || p.lines.length > 6) return bad('needs 1 to 6 lines')
    p.lines.forEach((l, i) => {
      // an F row ({ fails: n }) has no text
      if (!isStr(l?.text) && l?.fails === undefined) bad(`lines[${i}] needs text`)
      if (l?.at !== undefined && !isNum(l.at)) bad(`lines[${i}].at must be a number (seconds)`)
    })
  },
  Quote(p, bad) {
    if (!isStr(p.text)) bad('needs text')
    if (!isStr(p.who)) bad('needs who (who said it, from the record)')
    if (!isStr(p.source)) bad('needs source (where the words are copied from: a file, a log line, a message id)')
    if (p.highlight !== undefined && !Array.isArray(p.highlight)) bad('highlight is a list of phrases')
    const words = isStr(p.text) ? p.text.split(/\s+/).filter(Boolean) : []
    for (const h of p.highlight ?? []) if (words.length && markedWords(words, [String(h)]).size === 0) bad(`highlight "${h}" is not in the text`)
  },
  Deck(p, bad) {
    if (!Array.isArray(p.cards) || p.cards.length < 2 || p.cards.length > 8) return bad('needs 2 to 8 cards')
    p.cards.forEach((c, i) => {
      if (!isStr(c?.title)) bad(`cards[${i}] needs title`)
      if (!isStr(c?.image) && !isStr(c?.video)) bad(`cards[${i}] needs image or video`)
      if (c?.at !== undefined && !isNum(c.at)) bad(`cards[${i}].at must be a number (seconds)`)
    })
    const ats = p.cards.slice(1).map(c => c?.at).filter(isNum)
    if (ats.some((a, i) => i && a <= ats[i - 1])) bad('card times (at) must rise from card to card')
  },
  StandIn(p, bad) {
    if (!Number.isInteger(p.panes) || p.panes < 1 || p.panes > MAX_PANES) bad(`panes is a whole number from 1 to ${MAX_PANES}`)
    if (!Array.isArray(p.captions) || !p.captions.every(c => typeof c === 'string')) bad('captions is a list of text, one per pane')
    else if (p.captions.length !== p.panes) bad(`captions needs one per pane (${p.panes} panes, ${p.captions.length} captions)`)
    if (!isStr(p.forWhat)) bad('needs forWhat (what footage this stands in for: it goes in the heading)')
    if (p.line !== undefined && typeof p.line !== 'string') bad('line is text')
  },
  Notes(p, bad) {
    if (!Array.isArray(p.pages) || p.pages.length < 1 || p.pages.length > 2) return bad('needs 1 or 2 pages')
    p.pages.forEach((g, i) => {
      if (!Array.isArray(g?.lines) || !g.lines.some(isStr) || !g.lines.every(l => typeof l === 'string')) return bad(`pages[${i}] needs lines (a list of text)`)
      if (g.from !== undefined && !['left', 'right'].includes(g.from)) bad(`pages[${i}].from is "left" or "right"`)
      if (isStr(g.glow) && !g.lines.some(l => l.toLowerCase().includes(g.glow.toLowerCase()))) bad(`pages[${i}].glow "${g.glow}" is not in its lines`)
      const { rows, room } = sheetRows(g.lines, p.pages.length)
      if (rows > room) bad(`pages[${i}] has ${rows} rows and the sheet holds ${room}: cut lines`)
    })
    if (p.pages.length === 2 && p.pages[0].from && p.pages[0].from === p.pages[1].from) bad('two sheets come in from different sides')
    if (p.cover !== undefined && !(Array.isArray(p.cover) && p.cover.every(isStr))) bad('cover is a list of words')
  },
}

// a character that would show as nothing between quotes is named by its code point
const UNSEEN = /[\p{C}\p{M}\p{Z}]/u
const named = ch => (UNSEEN.test(ch) ? `U+${ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')} (a character that does not show)` : `"${ch}"`)

/**
 * The characters a HyperFrames shot would draw with a face that has no glyph for them, as sentences. `texts` lists
 * [where, text, key]: where the text sits in the props (lines[1].text), the text, and the look.motion stack it draws
 * with ('font' or 'mono'). The stacks come from props.theme. A stack that is not an embedded face gives faceOf's
 * sentence once, and its texts are not checked further. A text that is not a string is left to the shape checks.
 */
export function glyphProblems(props, texts) {
  const out = []
  const faces = new Map()
  for (const [where, text, key] of texts) {
    if (typeof text !== 'string') continue
    if (!faces.has(key)) {
      // 'serif' is the blue stage's accent, always italic; a look with no serif draws accent text in the root face
      const [k, style] = key === 'serif' ? (props?.theme?.serif === undefined ? ['font', 'normal'] : ['serif', 'italic']) : [key, 'normal']
      try { faces.set(key, faceOf(props?.theme?.[k], k, style)) } catch (e) { faces.set(key, null); out.push(e.message) }
    }
    const face = faces.get(key)
    if (!face) continue
    for (const ch of missingGlyphs(text, face)) out.push(`${where} has ${named(ch)}, which ${face.family} does not draw: use another character`)
  }
  return out
}

const TONES = ['ink', 'dim', 'match', 'fail', 'accent']

// No heading may be written as a falsy value or blank text (no heading is drawn); anything else must be text.
// A step of null is step 0 (null * i is 0), so it passes.
// The heading band is one row high (headingBox), in small tracked capitals across 1600 px, so a heading that would wrap would
// run into the card: the most characters that fit one row come from the look's face (the layout's width ratio) plus the 0.08 em tracking.
function headingProblems(p, bad) {
  if (p.heading && typeof p.heading !== 'string') bad('heading is text (leave it out, or write "", for no heading)')
  else if (isStr(p.heading)) {
    const fit = headingFit(p.heading, ratioOf(p.theme, 'font'))
    if (!fit.fits) bad(headingTooLong(fit))
  }
}

function headingAndStep(p, bad) {
  headingProblems(p, bad)
  if (p.step != null && !(isNum(p.step) && p.step >= 0)) bad('step is a number of seconds, 0 or more')
}

// the texts a heading-and-lines shot draws, for glyphProblems; a blank heading draws nothing, so it is not checked
const textsOf = p => [['heading', isStr(p.heading) ? p.heading : undefined, 'font'], ...p.lines.map((l, i) => [`lines[${i}].text`, l?.text, l?.tone === 'accent' ? 'serif' : 'font'])]

// the colour names a Quote tone may take: the theme's eight, and any the shot's theme adds (each is a look variable)
const LOOK_COLORS = ['bg', 'panel', 'line', 'ink', 'dim', 'match', 'fail', 'accent']
const quoteTones = p => [...new Set([...LOOK_COLORS, ...Object.keys(p.theme?.colors ?? {})])].filter(k => /^[a-z][\w-]*$/i.test(k))

// Whether the Quote's sums (paceOf, as hf/Quote/scene.mjs revealPlan uses them) give every word a start and the lit
// time a value (a lit time that is not a number stops it, phrases or not). Lead 0: the voice lead never makes a heard word
// not a number.
function quotePaced(p) {
  const { starts, done } = paceOf(p, 0)
  return starts.every(Number.isFinite) && Number.isFinite(done)
}

// the highlight kinds a Focus underline draws in (look highlight colours)
const FOCUS_KINDS = ['fail', 'point', 'pass', 'quote', 'number']

const HF_CHECKS = {
  // the story channel's host (hf/Dot/scene.mjs): dots, their actions and moves; the shot's length is checked at build
  Dot(p, bad) { for (const m of dotPropProblems(p)) bad(m) },
  // the ai-stories channel's host (hf/Mug/scene.mjs): mugs, their actions and moves; the shot's length is checked at build
  Mug(p, bad) { for (const m of mugPropProblems(p)) bad(m) },
  // the starter scenes (hf/Starter*/scene.mjs): optional props only
  StarterDepth(p, bad) { for (const m of starterDepthProblems(p)) bad(m) },
  StarterLight(p, bad) { for (const m of starterLightProblems(p)) bad(m) },
  StarterShader(p, bad) { for (const m of starterShaderProblems(p)) bad(m) },
  // a whole Short drawn with the kit (hf/Short/scene.mjs): its pieces per beat
  Short(p, bad) {
    for (const m of shortShotProblems(p)) bad(m)
  },
  // a footage clip with its focus move (hf/Focus/scene.mjs, made by yt cut focus); the rate is the range the engine plays a clip at
  Focus(p, bad) {
    if (!isStr(p.video)) bad('needs video ("file:~/clip.mp4")')
    if (!['x', 'y', 'w', 'h'].every(k => isNum(p.fit?.[k]))) bad('fit needs x, y, w and h (frame pixels)')
    if (!Array.isArray(p.samples)) bad('samples is a list')
    if (p.rate !== undefined && !(isNum(p.rate) && p.rate >= 0.1 && p.rate <= 10)) bad('rate is a number from 0.1 to 10')
    if (p.kind !== undefined && !FOCUS_KINDS.includes(p.kind)) bad(`kind is one of ${FOCUS_KINDS.join(', ')}`)
    for (const m of followProblems(p.follow)) bad(m)
  },
  // two real panels of one moment (hf/Stack/scene.mjs, made by yt cut focus for a Short's stack frame): each panel is Focus props
  Stack(p, bad) {
    for (const k of ['top', 'bottom']) {
      const q = p[k]
      if (!q || typeof q !== 'object') { bad(`${k} is a panel's Focus props`); continue }
      HF_CHECKS.Focus(q, m => bad(`${k}: ${m}`))
    }
    if (!(isNum(p.rule?.y) && isNum(p.rule?.h))) bad('rule needs y and h (frame pixels)')
  },
  // a drawn stand-in for footage (hf/StandIn/scene.mjs): the base StandIn checks, then the glyph check on forWhat,
  // captions and line, and the heading, caption and line text-fit rules at the look's face
  StandIn(p, bad) {
    BASE.StandIn(p, bad)
    const texts = [['forWhat', isStr(p.forWhat) ? p.forWhat : undefined, 'font'], ['line', p.line, 'font']]
    if (Array.isArray(p.captions)) p.captions.forEach((c, i) => texts.push([`captions[${i}]`, c, 'font']))
    texts.sort((a, b) => (a[0] === 'line') - (b[0] === 'line'))
    for (const m of glyphProblems(p, texts)) bad(m)
    for (const m of standInFitProblems(p, p.theme)) bad(m)
  },
  // real documents sliding in (hf/Notes/scene.mjs): the base Notes checks, then the heading rules, the glyph check on
  // each file name and line, and a page whose rows no longer fit the sheet at the look's mono face
  Notes(p, bad) {
    BASE.Notes(p, bad)
    headingProblems(p, bad)
    if (!Array.isArray(p.pages)) return
    const texts = [['heading', isStr(p.heading) ? p.heading : undefined, 'font']]
    p.pages.forEach((g, i) => {
      texts.push([`pages[${i}].file`, g?.file, 'mono'])
      if (Array.isArray(g?.lines)) g.lines.forEach((l, j) => texts.push([`pages[${i}].lines[${j}]`, l, 'mono']))
    })
    for (const m of glyphProblems(p, texts)) bad(m)
    for (const m of notesFitProblems(p, p.theme)) bad(m)
  },
  // a deck of cards (hf/Deck/scene.mjs): the base Deck checks, then the heading rules, the glyph check on the heading,
  // titles and lines, and a title or line that cannot fit its card at the smallest size
  Deck(p, bad) {
    BASE.Deck(p, bad)
    headingProblems(p, bad)
    if (!Array.isArray(p.cards)) return
    const texts = [['heading', isStr(p.heading) ? p.heading : undefined, 'font']]
    p.cards.forEach((c, i) => texts.push([`cards[${i}].title`, c?.title, 'font'], [`cards[${i}].line`, c?.line, 'font']))
    for (const m of glyphProblems(p, texts)) bad(m)
    for (const m of deckFitProblems(p, p.theme)) bad(m)
  },
  // one picture card that comes in, holds and leaves (hf/Doodle/scene.mjs): the base Doodle checks, then the heading
  // rules and the glyph check on the heading
  Doodle(p, bad) {
    BASE.Doodle(p, bad)
    headingProblems(p, bad)
    for (const m of glyphProblems(p, [['heading', isStr(p.heading) ? p.heading : undefined, 'font']])) bad(m)
  },
  // one picture held on screen (hf/Picture/scene.mjs): the base Picture checks, then the heading rules, the loop's
  // tone (any look highlight: point, fail, pass, quote or number) and the glyph check
  // on the heading
  Picture(p, bad) {
    BASE.Picture(p, bad)
    headingProblems(p, bad)
    if (isNum(p.loop?.at) && p.loop.tone !== undefined && !['point', 'fail', 'pass', 'quote', 'number'].includes(p.loop.tone)) bad('loop.tone is one of point, fail, pass, quote, number')
    for (const m of glyphProblems(p, [['heading', isStr(p.heading) ? p.heading : undefined, 'font']])) bad(m)
  },
  // a heading and one or more lines on one card (hf/Card/scene.mjs)
  // An empty line (text '') is accepted, and so are no heading written as '' or null, and step 0 (every line at once).
  Card(p, bad) {
    if (isPortrait(p.format)) for (const m of portraitTextProblems(p, 'Card')) bad(m)
    if (!Array.isArray(p.lines) || p.lines.length < 1) return bad('needs lines (a list of one or more, each with text)')
    p.lines.forEach((l, i) => {
      if (typeof l?.text !== 'string') bad(`lines[${i}] needs text`)
      if (l?.at !== undefined && !isNum(l.at)) bad(`lines[${i}].at must be a number (seconds)`)
      if (l?.tone !== undefined && !TONES.includes(l.tone)) bad(`lines[${i}].tone is one of ${TONES.join(', ')}`)
    })
    headingAndStep(p, bad)
    for (const m of ownerMarkProblems(p.ownerMark, p.lines.length)) bad(m)
    for (const m of glyphProblems(p, textsOf(p))) bad(m)
  },
  // one to six lines that stack one at a time, on the voice's word times (hf/Lines/scene.mjs)
  // The base Lines checks run first. On top: a heading that is not text, a step that is set but is not 0 or more seconds, a tone
  // the look does not know, and the glyph check. A step left out or null is fine.
  // The 06 devices: a value makes a line a dot leader (valueTone colours the value), and { fails: n } is an F row of n
  // marks with no text. Each is one row, so one that would wrap is refused at the look's face.
  Lines(p, bad) {
    if (isPortrait(p.format)) for (const m of portraitTextProblems(p, 'Lines')) bad(m)
    const n = []
    const say = m => { n.push(m); bad(m) }
    BASE.Lines(p, say)
    if (!Array.isArray(p.lines)) return
    const tones = Object.keys(VALUE_TONES)
    p.lines.forEach((l, i) => {
      if (l?.tone !== undefined && !TONES.includes(l.tone)) say(`lines[${i}].tone is one of ${TONES.join(', ')}`)
      if (l?.fails !== undefined) {
        if (!(Number.isInteger(l.fails) && l.fails >= 1 && l.fails <= MAX_FAILS)) say(`lines[${i}].fails is a whole number from 1 to ${MAX_FAILS}`)
        if (l.text !== undefined || l.value !== undefined) say(`lines[${i}] is an F row (fails), so it has no text or value`)
        return
      }
      if (l?.value !== undefined && !isStr(l.value)) say(`lines[${i}].value is text`)
      if (l?.valueTone !== undefined && l?.value === undefined) say(`lines[${i}].valueTone needs a value`)
      else if (l?.valueTone !== undefined && !tones.includes(l.valueTone)) say(`lines[${i}].valueTone is one of ${tones.join(', ')}`)
    })
    headingAndStep(p, say)
    for (const m of ownerMarkProblems(p.ownerMark, p.lines.length)) say(m)
    const texts = textsOf(p)
    p.lines.forEach((l, i) => { if (l?.fails === undefined) texts.push([`lines[${i}].value`, l?.value, 'font']) })
    for (const m of glyphProblems(p, texts)) say(m)
    // the one-row rule needs a shape it can lay out
    if (!n.length) for (const m of oneRowProblems(p, p.theme)) bad(m)
  },
  // who said it and the words, a few at a time, then the chosen phrases light (hf/Quote/scene.mjs)
  // The base Quote checks run first. On top: a phrase that is not text. A tone that is not a look colour, when there is a
  // phrase to colour. A face that is not sans or mono. A time that is not text or a number. A wps that leaves a word, or the
  // lit time, with no time. A time, tone or face written as "" or null is fine (no time, the quote colour, sans), as is a wps
  // written as text. Then the glyph check.
  Quote(p, bad) {
    BASE.Quote(p, bad)
    const marking = Array.isArray(p.highlight) && p.highlight.length > 0
    if (marking) p.highlight.forEach((h, i) => { if (typeof h !== 'string') bad(`highlight[${i}] is text`) })
    if (marking && p.tone && !quoteTones(p).includes(p.tone)) bad(`tone is one of ${quoteTones(p).join(', ')}`)
    if (p.face && p.face !== 'sans' && p.face !== 'mono') bad('face is "sans" or "mono"')
    if (p.time && typeof p.time !== 'string' && !isNum(p.time)) bad('time is text, as it is in the record ("15:04")')
    if (!timesOk(p.times)) bad('times is a list of { word, at }')
    else if (isStr(p.text) && p.wps !== undefined && !quotePaced(p)) bad('wps is words a second, a number above 0')
    if (isStr(p.text)) {
      const long = quoteTooLong(p.text, p.face === 'mono', p.theme, p.highlight, p.ownerMark !== undefined && p.ownerMark !== false)
      if (long) bad(long)
    }
    // the marked words are drawn whole in the accent serif (with any symbol stuck to them), so each is checked against it,
    // split on whitespace as the Quote splits its text
    const words = isStr(p.text) ? p.text.split(/\s+/).filter(Boolean) : []
    const strings = marking && p.highlight.every(h => typeof h === 'string')
    const marked = strings ? [...markedWords(words, p.highlight)].map(i => [`text (the marked word "${words[i]}")`, words[i], 'serif']) : []
    for (const m of ownerMarkProblems(p.ownerMark, null)) bad(m)
    const texts = [['text', p.text, p.face === 'mono' ? 'mono' : 'font'], ['who', p.who, 'font'], ['time', p.time || undefined, 'mono'], ...marked]
    for (const m of glyphProblems(p, texts)) bad(m)
  },
  // one card of rows with one or two bars each, on a shared scale per column (hf/Bars/scene.mjs). Every colour is a name from
  // the theme's colors. A value past its column's max is refused (the scale is shared, so it would run off the bar's room),
  // and so is a column with no room for a bar at the look's face.
  Bars(p, bad) {
    headingProblems(p, bad)
    const cols = Array.isArray(p.columns) ? p.columns : null
    if (!cols || cols.length < 1 || cols.length > MAX_COLUMNS) bad(`needs 1 to ${MAX_COLUMNS} columns: [{ max, unit?, prefix?, digits? }]`)
    else {
      cols.forEach((c, k) => {
        if (!isNum(c?.max) || !(c.max > 0)) bad(`columns[${k}].max is the shared scale, a number above 0`)
        if (c?.unit !== undefined && typeof c.unit !== 'string') bad(`columns[${k}].unit is text`)
        if (c?.prefix !== undefined && typeof c.prefix !== 'string') bad(`columns[${k}].prefix is text`)
        if (c?.digits !== undefined && !(Number.isInteger(c.digits) && c.digits >= 0 && c.digits <= 3)) bad(`columns[${k}].digits is a whole number from 0 to 3`)
      })
    }
    const rows = Array.isArray(p.rows) ? p.rows : null
    if (!rows || rows.length < 1 || rows.length > MAX_ROWS) bad(`needs 1 to ${MAX_ROWS} rows: [{ label, values, tone?, at? }]`)
    const tones = tonesOf(p.theme)
    const texts = [['heading', isStr(p.heading) ? p.heading : undefined, 'font']]
    let shaped = Boolean(cols && rows)
    rows?.forEach((r, i) => {
      if (!isStr(r?.label)) { bad(`rows[${i}] needs label`); shaped = false }
      if (r?.tone !== undefined && !tones.includes(r.tone)) bad(`rows[${i}].tone is one of ${tones.join(', ')}`)
      if (r?.at !== undefined && !isNum(r.at)) bad(`rows[${i}].at must be a number (seconds)`)
      if (!Array.isArray(r?.values) || (cols && r.values.length !== cols.length) || !r.values.every(v => isNum(v) && v >= 0)) { bad(`rows[${i}].values is one number (0 or more) for each column${cols ? `, ${cols.length} here` : ''}`); shaped = false }
      else cols?.forEach((c, k) => { if (isNum(c?.max) && r.values[k] > c.max) bad(`rows[${i}].values[${k}] is ${r.values[k]}, over the column's max ${c.max}: raise the max, every card of the series shares it`) })
      texts.push([`rows[${i}].label`, r?.label, 'font'])
    })
    cols?.forEach((c, k) => { texts.push([`columns[${k}].unit`, c?.unit, 'font'], [`columns[${k}].prefix`, c?.prefix, 'font']) })
    for (const m of glyphProblems(p, texts)) bad(m)
    if (shaped && cols.every(c => isNum(c?.max) && c.max > 0)) for (const m of barsFitProblems(p, p.theme)) bad(m)
  },
  // a "how long each tool took" card: a film frame, name, minutes, tokens and one bar per row on one shared scale, rows in the order
  // given (hf/MinuteGrid/scene.mjs). Each row needs a picture (frame: or file:); minutes may be fractional, the figure rounds.
  MinuteGrid(p, bad) {
    headingProblems(p, bad)
    const rows = Array.isArray(p.rows) ? p.rows : null
    if (!rows || rows.length < 1 || rows.length > MG_MAX_ROWS) return bad(`needs 1 to ${MG_MAX_ROWS} rows: [{ label, minutes, tokens?, note?, frame, at? }]`)
    const texts = [['heading', isStr(p.heading) ? p.heading : undefined, 'font']]
    let shaped = true
    rows.forEach((r, i) => {
      if (!isStr(r?.label)) { bad(`rows[${i}] needs label`); shaped = false }
      if (!(isNum(r?.minutes) && r.minutes >= 0.5 && r.minutes <= MAX_MINUTES)) { bad(`rows[${i}].minutes is a number of minutes, 0.5 to ${MAX_MINUTES} (one bar a row, on one scale for the card)`); shaped = false }
      if (r?.tokens !== undefined && !(isNum(r.tokens) && r.tokens >= 0)) { bad(`rows[${i}].tokens is millions of tokens, a number (0 or more): 8.1 draws "8.1M tokens"`); shaped = false }
      if (r?.note !== undefined && !isStr(r.note)) { bad(`rows[${i}].note is text`); shaped = false }
      if (!isStr(r?.frame)) { bad(`rows[${i}] needs frame ("frame:~/film.mp4@12.5" or "file:~/path.png")`); shaped = false }
      if (r?.at !== undefined && !isNum(r.at)) bad(`rows[${i}].at must be a number (seconds)`)
      texts.push([`rows[${i}].label`, r?.label, 'font'], [`rows[${i}].note`, r?.note, 'font'])
    })
    for (const m of glyphProblems(p, texts)) bad(m)
    if (shaped) for (const m of minuteGridFitProblems(p, p.theme)) bad(m)
  },
  // the small scene the render tests use
  TestCard(p, bad) {
    if (!isStr(p.heading)) bad('needs heading')
    if (p.image !== undefined && !isStr(p.image)) bad('image is a picture ("file:~/path.png")')
  },
  // the game on a small TV, a push in, and a hard cut to the clip at full frame
  IntoTheScreen(p, bad) {
    if (!isStr(p.clip)) bad('needs clip')
    if (p.clipStart !== undefined && !(isNum(p.clipStart) && p.clipStart >= 0)) bad('clipStart is where the clip starts playing, in seconds (0 or more)')
    if (p.cutAt !== undefined && !(isNum(p.cutAt) && p.cutAt > 0 && (!isNum(p.seconds) || p.cutAt <= p.seconds))) bad(`cutAt is a time inside the shot, in seconds (more than 0, up to ${isNum(p.seconds) ? +p.seconds.toFixed(3) : 'the shot length'}); left out, it is 85% of the shot`)
    if (p.device !== undefined && p.device !== 'crt-grey') bad('device is "crt-grey" (the only one so far)')
  },
}

/**
 * The problems with a shot's props for scene `comp`: [string] (empty when it is fine or the scene is not listed).
 * A stand-in (the StandIn scene, or any shot with `standin: true` in `opts`) never points at footage: no file:, dir: or
 * frame: value at any depth.
 */
export function sceneProblems(comp, props, opts = {}) {
  const check = HF_CHECKS[comp]
  const out = []
  if (check) check(props ?? {}, m => out.push(`${comp}: ${m}`))
  if (comp === 'StandIn' || opts?.standin) {
    for (const r of footageRefs(props ?? {})) out.push(`${comp}: a stand-in never points at footage, but ${r.path} is "${r.text}" (no file:, dir: or frame: value)`)
  }
  return out
}

export const CHECKED_HF_SCENES = Object.keys(HF_CHECKS)
