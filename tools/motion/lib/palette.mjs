import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

// Paths under tools/motion/hf/ that may hold colour literals: the 3D scene and its stage.
export const PALETTE_EXEMPT = Object.freeze(['IntoTheScreen/', '_shared/three-stage.js'])

// The CSS named colours. `transparent`, `currentColor` and `inherit` are not here on purpose: they are allowed.
export const CSS_COLOUR_NAMES = Object.freeze(('aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen').split(' '))

const NAMES = CSS_COLOUR_NAMES.join('|')
const HEX = /(?<!&)#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{4}|[0-9a-f]{3})(?![\w])/gi
const FUNC = /(?<![\w$.-])(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(\s*[\d.][^)]*\)?/gi
const MIX = /(?<![\w$.-])color-mix\([^)]*\)?/gi
const COLOR_FN = /(?<![\w$.-])color\(\s*(?:srgb|srgb-linear|display-p3|a98-rgb|prophoto-rgb|rec2020|xyz|xyz-d50|xyz-d65|from)\b[^)]*\)?/gi
// a relative colour (CSS `rgb(from ...)`), with up to two levels of brackets inside it
const RELATIVE = /(?<![\w$.-])(?:rgb|hsl)a?\(\s*from\b(?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)?/gi
// the one relative colour that is not a literal: a look variable with its own channels, at most an alpha. In source a
// template may fill the variable name and the alpha (the kit's tint()), never the colour or a channel.
const SEE_THROUGH = /^(?:rgb|hsl)a?\(from var\((?:--[\w-]+|\$\{\w+\})\) (?:r g b|h s l)(?: \/ (?:[\d.]+|\$\{[^{}]*\}))?\)$/i
// a whole quoted string that is one colour name
const QUOTED = new RegExp(`(["'\`])\\s*(${NAMES})\\s*\\1`, 'gi')
// a colour name as a CSS value: after a colon, among plain value words, ending the declaration or string
const AFTER_COLON = new RegExp(`:[ \\t]*(?:[\\w.%#()-]+[ \\t]+)*?(${NAMES})(?![\\w-])(?=[ \\t]*(?:[;}"'\`!,)]|$))`, 'gim')

// a colour anywhere in a piece of CSS: a hex, a colour function (even a templated one) or a colour name as a whole word
const HAS_COLOUR = new RegExp(`#[0-9a-f]{3,8}(?![\\w])|(?<![\\w$.-])(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color-mix|color)\\(|(?<![\\w$.-])(?:${NAMES})(?![\\w-])`, 'i')
// a string that is a var() name with a fallback ('--ink, red'), which a template can drop into `var(${v})`
const VAR_STRING = /(["'`])\s*(--[\w-]+\s*,[^"'`\n]*)\1/g

/** The fallback of every `var(` in `text` (what follows its first top-level comma), with the whole var() and its offset. */
function varFallbacks(text) {
  const out = []
  for (const m of text.matchAll(/(?<![\w$.-])var\(/gi)) {
    let depth = 1
    let comma = -1
    let i = m.index + m[0].length
    for (; i < text.length && depth > 0; i++) {
      const c = text[i]
      if (c === '(') depth++
      else if (c === ')') depth--
      else if (c === ',' && depth === 1 && comma < 0) comma = i
    }
    if (comma >= 0) out.push({ at: m.index, whole: text.slice(m.index, i), fallback: text.slice(comma + 1, depth === 0 ? i - 1 : i) })
  }
  return out
}

/** `text` with comments blanked out and every newline kept, so offsets and line numbers stay true. */
function stripComments(text) {
  const blank = s => s.replace(/[^\n]/g, ' ')
  return text
    .replace(/\/\*[\s\S]*?\*\//g, blank)
    .replace(/<!--[\s\S]*?-->/g, blank)
    .replace(/(^|[^:\\\w'"`])\/\/[^\n]*/g, (m, pre) => pre + blank(m.slice(pre.length)))
}

/** Colour literals in `text`, with their 1-based line, in file order. Comments are ignored. */
export function colourLiterals(text) {
  const clean = stripComments(text)
  const hits = []
  const add = (re, group) => {
    for (const m of clean.matchAll(re)) {
      const literal = (group ? m[group] : m[0]).replace(/\s+/g, ' ')
      const at = m.index + (group ? m[0].indexOf(m[group]) : 0)
      hits.push({ at, line: clean.slice(0, at).split('\n').length, literal })
    }
  }
  for (const re of [HEX, FUNC, MIX, COLOR_FN]) add(re)
  for (const m of clean.matchAll(RELATIVE)) {
    const literal = m[0].replace(/\s+/g, ' ')
    if (!SEE_THROUGH.test(literal)) hits.push({ at: m.index, line: clean.slice(0, m.index).split('\n').length, literal })
  }
  add(QUOTED, 2)
  add(AFTER_COLON, 1)
  // a var() fallback is a colour in waiting: the variable is unset and the literal draws
  const lineOf = at => clean.slice(0, at).split('\n').length
  // a quoted fallback is a font or some text, never a colour ('Red Hat Display')
  const unquoted = s => s.replace(/(["'])[^"'\n]*\1/g, '')
  for (const v of varFallbacks(clean)) if (HAS_COLOUR.test(unquoted(v.fallback))) hits.push({ at: v.at, line: lineOf(v.at), literal: v.whole.replace(/\s+/g, ' ') })
  for (const m of clean.matchAll(VAR_STRING)) {
    const at = m.index + m[0].indexOf(m[2])
    if (HAS_COLOUR.test(m[2].slice(m[2].indexOf(',') + 1))) hits.push({ at, line: lineOf(at), literal: m[2].replace(/\s+/g, ' ') })
  }
  hits.sort((a, b) => a.at - b.at)
  const seen = new Set()
  return hits.filter(h => !seen.has(h.at) && seen.add(h.at)).map(({ line, literal }) => ({ line, literal }))
}

function walk(dir, rel = '') {
  return readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    if (e.name.startsWith('.')) return []
    const r = rel + e.name
    if (e.isDirectory()) return walk(join(dir, e.name), r + '/')
    return /\.(mjs|js|html|css)$/.test(e.name) ? [r] : []
  })
}

/** One sentence per colour literal in the HyperFrames code under `hfDir`, exempt paths skipped. */
export function paletteProblems(hfDir, exempt = PALETTE_EXEMPT) {
  const out = []
  for (const rel of walk(hfDir).sort()) {
    if (exempt.some(x => (x.endsWith('/') ? rel.startsWith(x) : rel === x))) continue
    for (const { line, literal } of colourLiterals(readFileSync(join(hfDir, rel), 'utf8'))) {
      out.push(`${rel}:${line} ${literal}: take colours from the look (hf/_shared/look.mjs), never a literal`)
    }
  }
  return out
}
