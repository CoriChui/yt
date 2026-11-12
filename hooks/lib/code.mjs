// Reads inline python, node, perl and ruby code for the calls that delete or
// write a file, and says what path each call aims at. It does not run anything
// and it is not a parser: it finds the calls by name, takes their arguments by
// matching brackets, and reads the string literals in them.
import { isAbsolute, resolve } from 'node:path'
import { expandPath, hits, isInside, realish } from './shell.mjs'

// The interpreters whose inline code is read, and the flag that carries the code.
export const INTERPRETERS = [
  { lang: 'py', verb: /^python[0-9.]*$/, code: a => /^-[A-Za-z]*c$/.test(a), withValue: ['-m', '-W', '-X', '-Q'] },
  { lang: 'js', verb: /^(?:node|nodejs)$/, code: a => ['-e', '--eval', '-p', '--print', '-pe'].includes(a), withValue: ['-r', '--require', '--import', '--loader'] },
  { lang: 'pl', verb: /^perl[0-9.]*$/, code: a => /^-[A-Za-z]*[eE]$/.test(a), withValue: ['-I', '-M'] },
  { lang: 'rb', verb: /^ruby[0-9.]*$/, code: a => /^-[A-Za-z]*e$/.test(a), withValue: ['-I', '-r'] },
]

export function interpreterFor(verb) {
  return INTERPRETERS.find(i => i.verb.test(verb ?? '')) ?? null
}

// How an interpreter call gets its code: { inline: [code...], script, stdin }.
// script is the file it runs (or null); stdin is true when it reads code from stdin.
export function interpreterCode(it, args) {
  const inline = []
  let script = null
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (it.code(a)) { if (args[i + 1] !== undefined) inline.push(args[i + 1]); i++; continue }
    if (a === '--') { script = args[i + 1] ?? null; break }
    if (a === '-') { script = '-'; break }
    if (a.startsWith('-')) { if (it.withValue.includes(a)) i++; continue }
    script = a
    break
  }
  if (inline.length) return { inline, script: null, stdin: false }
  return { inline, script: script === '-' ? null : script, stdin: script === null || script === '-' }
}

// Calls that delete or write. target: which arguments are paths it changes
// ('recv' is the object the method is called on, like Path('x').unlink()).
// mode: for open(), the argument that holds the mode.
const CALLS = {
  py: [
    { re: /\bos\s*\.\s*(?:remove|unlink|rmdir|removedirs|truncate)\s*\(/g, target: [0] },
    { re: /\bos\s*\.\s*(?:rename|replace|renames)\s*\(/g, target: [0, 1] },
    { re: /\bshutil\s*\.\s*rmtree\s*\(/g, target: [0] },
    { re: /\bshutil\s*\.\s*move\s*\(/g, target: [0, 1] },
    { re: /\bshutil\s*\.\s*(?:copy|copy2|copyfile|copytree)\s*\(/g, target: [1] },
    { re: /(?:^|[^.\w])(?:(?:io|codecs)\s*\.\s*)?open\s*\(/g, target: [0], mode: { index: 1, name: 'mode' } },
    { re: /\.\s*(?:unlink|rmdir|write_text|write_bytes|touch)\s*\(/g, target: ['recv'] },
    { re: /\.\s*rename\s*\(/g, target: ['recv', 0], recvOnly: true },
    { re: /\.\s*open\s*\(/g, target: ['recv'], mode: { index: 0, name: 'mode' }, recvOnly: true },
  ],
  js: [
    { re: /(?<![\w$])(?:rm|rmSync|rmdir|rmdirSync|unlink|unlinkSync|truncate|truncateSync)\s*\(/g, target: [0] },
    { re: /(?<![\w$])(?:writeFile|writeFileSync|appendFile|appendFileSync|createWriteStream)\s*\(/g, target: [0] },
    { re: /(?<![\w$])(?:rename|renameSync)\s*\(/g, target: [0, 1] },
    { re: /(?<![\w$])(?:copyFile|copyFileSync|cp|cpSync)\s*\(/g, target: [1] },
  ],
  pl: [
    { re: /(?<![\w$@%])unlink\b\s*\(?/g, target: ['all'], bare: true },
  ],
  rb: [
    { re: /(?<![\w$@])unlink\b\s*\(?/g, target: ['all'], bare: true },
    { re: /\bFile\s*\.\s*(?:delete|write)\s*\(?/g, target: [0], bare: true },
    { re: /\bFileUtils\s*\.\s*(?:rm|rm_r|rm_rf|rm_f|remove|remove_dir|remove_entry|rmtree|mv)\s*\(?/g, target: [0], bare: true },
  ],
}

const QUOTES = new Set(["'", '"', '`'])

// The end of the string literal that starts at i (the index of its closing quote).
function stringEnd(code, i) {
  const q = code[i]
  if (code.startsWith(q.repeat(3), i) && q !== '`') {
    const end = code.indexOf(q.repeat(3), i + 3)
    return end < 0 ? code.length : end + 2
  }
  for (let j = i + 1; j < code.length; j++) {
    if (code[j] === '\\') { j++; continue }
    if (code[j] === q) return j
    if (code[j] === '\n' && q !== '`') return j
  }
  return code.length
}

// String literals in a piece of code, without their quotes.
export function stringLiterals(code) {
  const out = []
  for (let i = 0; i < code.length; i++) {
    if (code[i] === '#' && /(^|\n)\s*$/.test(code.slice(0, i))) { const nl = code.indexOf('\n', i); i = nl < 0 ? code.length : nl; continue }
    if (!QUOTES.has(code[i])) continue
    const end = stringEnd(code, i)
    const triple = code.startsWith(code[i].repeat(3), i) && code[i] !== '`'
    out.push(code.slice(i + (triple ? 3 : 1), triple ? end - 2 : end))
    i = end
  }
  return out
}

// The index of the bracket that closes the one at `open`, skipping strings.
function closeAt(code, open) {
  const pairs = { '(': ')', '[': ']', '{': '}' }
  const stack = []
  for (let i = open; i < code.length; i++) {
    const c = code[i]
    if (QUOTES.has(c)) { i = stringEnd(code, i); continue }
    if (pairs[c]) stack.push(pairs[c])
    else if (c === stack.at(-1)) { stack.pop(); if (!stack.length) return i }
  }
  return code.length
}

// Top-level comma-separated pieces of an argument list.
function splitArgs(text) {
  const out = []
  let start = 0
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (QUOTES.has(c)) { i = stringEnd(text, i); continue }
    if ('([{'.includes(c)) { i = closeAt(text, i); continue }
    if (c === ',') { out.push(text.slice(start, i).trim()); start = i + 1 }
  }
  const last = text.slice(start).trim()
  if (last) out.push(last)
  return out
}

// The expression a method is called on, ending just before `at` (the dot).
function receiver(code, at) {
  let i = at - 1
  while (i >= 0 && /\s/.test(code[i])) i--
  if (code[i] === ')' || code[i] === ']') {
    // walk back to the matching open bracket, then over the name before it
    const close = code[i]
    const open = close === ')' ? '(' : '['
    let depth = 0
    for (; i >= 0; i--) {
      if (code[i] === close) depth++
      else if (code[i] === open && --depth === 0) break
    }
    let j = i - 1
    while (j >= 0 && /[\w.$]/.test(code[j])) j--
    return code.slice(j + 1, at)
  }
  let j = i
  while (j >= 0 && /[\w.$]/.test(code[j])) j--
  return code.slice(j + 1, i + 1)
}

const MODULES = /^(?:os|fs|fsp|promises|fs\s*\.\s*promises|shutil|io|codecs|pathlib|File|FileUtils|Dir)$/

// Calls that write or delete in `code`: [{ targets: [expression text] }].
export function writeCalls(lang, code) {
  const out = []
  for (const spec of CALLS[lang] ?? []) {
    spec.re.lastIndex = 0
    for (let m; (m = spec.re.exec(code));) {
      const callEnd = m.index + m[0].length
      let args
      if (code[callEnd - 1] === '(') args = splitArgs(code.slice(callEnd, closeAt(code, callEnd - 1)))
      else if (spec.bare) {
        // perl and ruby: unlink "a", "b"; the arguments run to the end of the statement
        const rest = code.slice(callEnd)
        const stop = rest.search(/[;\n]|\bor\b|\bif\b|\bunless\b/)
        args = splitArgs(stop < 0 ? rest : rest.slice(0, stop))
      } else continue
      const recv = spec.target.includes('recv') ? receiver(code, m.index) : null
      // os.unlink() and fs.rm() are read by their own rule; str.open() and the like are not paths
      if (recv !== null && MODULES.test(recv.trim())) continue
      if (spec.recvOnly && !/^(?:pathlib\s*\.\s*)?(?:Pure)?(?:Posix|Windows)?Path\s*\(|^\(|^[A-Za-z_]\w*$/.test(recv.trim())) continue
      if (spec.mode) {
        const mode = args.find(a => a.startsWith(`${spec.mode.name}=`))?.slice(spec.mode.name.length + 1) ?? args[spec.mode.index]
        // no mode is a read; a literal mode without w, a, x or + is a read
        if (mode === undefined) continue
        const lit = /^[rbuRBU]*(['"])(.*)\1$/.exec(mode.trim())
        if (lit && !/[wax+]/.test(lit[2])) continue
      }
      const targets = []
      for (const t of spec.target) {
        if (t === 'recv') targets.push(recv ?? '')
        else if (t === 'all') targets.push(...args)
        else if (args[t] !== undefined) targets.push(args[t])
      }
      if (targets.length) out.push({ targets })
    }
  }
  return out
}

// Simple assignments `name = 'literal'` (python, ruby) or `const name = '...'` (js)
// or `my $name = '...'` (perl): name -> expression.
export function assignments(code) {
  const out = new Map()
  const re = /(?:^|[;\n{(]|\b(?:const|let|var|my|our)\s)\s*(\$?[A-Za-z_]\w*)\s*=(?!=)\s*([^;\n]+)/g
  for (let m; (m = re.exec(code));) {
    const name = m[1].replace(/^\$/, '')
    out.set(name, out.has(name) ? null : m[2].trim())
  }
  return out
}

const WRAPPER = /^(?:(?:pathlib\s*\.\s*)?(?:Pure)?(?:Posix|Windows)?Path|os\s*\.\s*path\s*\.\s*(?:join|abspath|realpath|expanduser|normpath)|path\s*\.\s*(?:join|resolve|normalize)|join|resolve|glob(?:\s*\.\s*glob)?|File\s*\.\s*(?:join|expand_path)|Dir\s*\.\s*glob|String|str)\s*\(\s*/

// The first string literal an expression is built from, or null when it does not
// start with one (a variable, a call the reader does not know).
export function leadingLiteral(expr, vars = new Map(), depth = 0) {
  let e = expr.trim()
  for (let k = 0; k < 8; k++) {
    const w = WRAPPER.exec(e)
    if (w) { e = e.slice(w[0].length); continue }
    if (e[0] === '(' || e[0] === '[') { e = e.slice(1).trimStart(); continue }
    break
  }
  e = e.replace(/^\$/, '')
  const pre = /^(?:[rRbBuUfF]{1,2})?(['"`])/.exec(e)
  if (pre) {
    const i = pre[0].length - 1
    const end = stringEnd(e, i)
    return e.slice(i + 1, end)
  }
  const id = /^[A-Za-z_]\w*/.exec(e)
  if (id && depth < 3) {
    const v = vars.get(id[0])
    if (v) return leadingLiteral(v, vars, depth + 1)
  }
  return null
}

function hitsSafe(p, here, dirs, kind) {
  // a literal the glob reader can't take (a regex) is no path, unless a delete aims at it
  try { return hits(expandPath(p), here, dirs, kind) } catch { return kind === 'tree' }
}

// The raw path that code run from `here` deletes or writes, or null.
// - A call whose path starts with a literal in raw is a hit.
// - Inside a raw folder, a call whose path is relative or can't be read is a hit:
//   only an absolute path outside raw is allowed there.
// - Elsewhere, a call whose path can't be read is a hit when the code names a
//   raw path anywhere (a loop over glob('casts/*') that removes each file).
export function codeHit(lang, code, here, dirs) {
  const calls = writeCalls(lang, code)
  if (!calls.length) return null
  const inRaw = dirs.some(d => isInside(realish(here), d))
  const vars = assignments(code)
  const rawLiteral = () => stringLiterals(code).find(s => s && !s.includes('\n') && hitsSafe(s, here, dirs, 'write'))
  for (const call of calls) {
    for (const t of call.targets) {
      const lead = leadingLiteral(t, vars) || null
      if (lead !== null && hitsSafe(lead, here, dirs, 'tree')) return resolve(here, expandPath(lead))
      if (inRaw && (lead === null || !isAbsolute(expandPath(lead)))) return resolve(here, lead ?? '*')
      if (!inRaw && lead === null) {
        const named = stringLiterals(t).find(s => s && hitsSafe(s, here, dirs, 'write')) ?? rawLiteral()
        if (named !== undefined) return resolve(here, expandPath(named))
      }
    }
  }
  return null
}
