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
