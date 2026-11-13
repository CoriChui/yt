// Reads inline python, node, perl and ruby code for the calls that delete or
// write a file, and for the shell commands it runs. It does not run anything
// and it is not a parser: it finds the calls by name (with string, regex and
// comment text blanked out, so a name inside them is no call), takes their
// arguments by matching brackets, and reads the string literals in them.
import { isAbsolute, resolve } from 'node:path'
import { expandPath, hits, isInside, realish } from './shell.mjs'

// The interpreters whose inline code is read. flag(a) says whether a word carries
// code: null when it doesn't, '' when the code is the next word, else the code
// itself (attached, like -c"..." or --eval=...).
const attached = (re) => (a) => { const m = re.exec(a); return m ? m[1] : null }
export const INTERPRETERS = [
  { lang: 'py', verb: /^python[0-9.]*$/, flag: attached(/^-[bBdEhiIOqsSuvVx]*c([\s\S]*)$/), withValue: ['-m', '-W', '-X', '-Q'] },
  { lang: 'js', verb: /^(?:node|nodejs|bun)$/, flag: attached(/^(?:--eval=|--print=|--eval$|--print$|-(?:pe|ep|e|p))([\s\S]*)$/), withValue: ['-r', '--require', '--import', '--loader'] },
  { lang: 'js', verb: /^deno$/, sub: 'eval', flag: () => null, withValue: [] },
  { lang: 'pl', verb: /^perl[0-9.]*$/, flag: attached(/^-[nplaswWTtUc0-9]*[eE]([\s\S]*)$/), withValue: ['-I', '-M'] },
  { lang: 'rb', verb: /^ruby[0-9.]*$/, flag: attached(/^-[nplawWdvcsx]*e([\s\S]*)$/), withValue: ['-I', '-r'] },
]

export function interpreterFor(verb) {
  return INTERPRETERS.find(i => i.verb.test(verb ?? '')) ?? null
}

// Tools that run a command inside a project environment: `uv run python -c ...`.
const RUNNERS = new Set(['uv', 'poetry', 'pipenv', 'pdm', 'rye', 'hatch', 'conda', 'mamba', 'micromamba', 'pixi'])
const RUNNER_VALUE = new Set(['--with', '--with-requirements', '--with-editable', '--python', '-p', '--project', '--directory', '--package', '--env-file',
  '--extra', '--group', '--index', '--from', '-n', '--name', '--prefix', '-e', '--env', '--environment', '--manifest-path'])

// The command a runner runs: { verb, args }, or the call itself when it is no runner.
export function peelRunner(verb, args) {
  for (let k = 0; k < 3 && RUNNERS.has(verb) && args[0] === 'run'; k++) {
    let i = 1
    while (i < args.length && args[i].startsWith('-')) {
      if (args[i] === '--') { i++; break }
      if (RUNNER_VALUE.has(args[i])) i++
      i++
    }
    if (i >= args.length) break
    verb = args[i].split('/').at(-1)
    args = args.slice(i + 1)
  }
  return { verb, args }
}

// How an interpreter call gets its code: { inline: [code...], script, stdin }.
// script is the file it runs (or null); stdin is true when it reads code from stdin.
export function interpreterCode(it, args) {
  const inline = []
  let script = null
  if (it.sub) {
    // deno eval 'code'
    if (args[0] !== it.sub) return { inline, script: null, stdin: false }
    const code = args.slice(1).find(a => !a.startsWith('-'))
    return { inline: code === undefined ? [] : [code], script: null, stdin: false }
  }
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    const f = it.flag(a)
    if (f !== null) {
      if (f !== '') inline.push(f)
      else if (args[i + 1] !== undefined) { inline.push(args[i + 1]); i++ }
      continue
    }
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
// ('recv' is the object the method is called on, like Path('x').unlink();
// 'all' every argument). mode: for open(), the argument that holds the mode.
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
    { re: /(?<![\w$])(?:rm|rmSync|rmdir|rmdirSync|unlink|unlinkSync|truncate|truncateSync|remove|removeSync)\s*\(/g, target: [0] },
    { re: /(?<![\w$])(?:writeFile|writeFileSync|appendFile|appendFileSync|createWriteStream|writeTextFile|writeTextFileSync)\s*\(/g, target: [0] },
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

// Calls that run a shell command or a program. The text: string arguments joined by spaces.
const SHELL_OUTS = {
  py: [/\bos\s*\.\s*(?:system|popen|exec[lv]p?e?|spawn[lv]p?e?)\s*\(/g, /\bsubprocess\s*\.\s*(?:run|call|check_call|check_output|Popen|getoutput|getstatusoutput)\s*\(/g],
  js: [/(?<![\w$])(?:exec|execSync|execFile|execFileSync|spawn|spawnSync)\s*\(/g, /\b(?:Bun\s*\.\s*spawn(?:Sync)?|\$)\s*\(/g],
  pl: [/(?<![\w$@%])(?:system|exec)\b\s*\(?/g],
  rb: [/(?<![\w$@.])(?:system|exec|spawn)\b\s*\(?/g, /\b(?:Open3\s*\.\s*(?:capture[23e]?|popen[23e]?)|IO\s*\.\s*popen)\s*\(/g],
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

// String literals with where they sit: [{ start, end, text, quote }]; start is the
// opening quote, end the closing one. Comments are skipped.
function literalSpans(code, lang) {
  const out = []
  const hashComments = lang !== 'js'
  for (let i = 0; i < code.length; i++) {
    const c = code[i]
    if (hashComments && c === '#' && code[i - 1] !== '$') { const nl = code.indexOf('\n', i); i = nl < 0 ? code.length : nl; continue }
    if (!hashComments && c === '/' && code[i + 1] === '/') { const nl = code.indexOf('\n', i); i = nl < 0 ? code.length : nl; continue }
    if (!QUOTES.has(c)) continue
    const end = stringEnd(code, i)
    const triple = code.startsWith(c.repeat(3), i) && c !== '`'
    out.push({ start: i, end, text: code.slice(i + (triple ? 3 : 1), triple ? end - 2 : end), quote: c })
    i = end
  }
  return out
}

// String literals in a piece of code, without their quotes.
export function stringLiterals(code, lang = 'py') {
  return literalSpans(code, lang).map(s => s.text)
}

// Words after which a / starts a regex in perl, ruby and js, not a division.
const REGEX_AFTER = /(?:^|[(,=!~{};&|?:+\-*%<>[]|\b(?:if|unless|and|or|not|return|split|grep|when|while|until|map))\s*$/

// The code with the inside of strings, regexes and comments blanked to spaces,
// same length, so call names are only found in real code.
export function masked(code, lang) {
  const a = code.split('')
  const blank = (from, to) => { for (let k = from; k < to && k < a.length; k++) if (a[k] !== '\n') a[k] = ' ' }
  const regexy = lang !== 'py'
  for (let i = 0; i < code.length; i++) {
    const c = code[i]
    if (lang !== 'js' && c === '#' && code[i - 1] !== '$') { const nl = code.indexOf('\n', i); blank(i, nl < 0 ? code.length : nl); i = nl < 0 ? code.length : nl; continue }
    if (lang === 'js' && c === '/' && code[i + 1] === '/') { const nl = code.indexOf('\n', i); blank(i, nl < 0 ? code.length : nl); i = nl < 0 ? code.length : nl; continue }
    if (lang === 'js' && c === '/' && code[i + 1] === '*') { const e = code.indexOf('*/', i + 2); const to = e < 0 ? code.length : e + 2; blank(i, to); i = to - 1; continue }
    if (QUOTES.has(c)) { const end = stringEnd(code, i); blank(i + 1, end); i = end; continue }
    if (!regexy) continue
    // perl and ruby quote-like regexes: m/../, qr/../, s/../../, tr/../../, y/../../
    const ql = lang === 'js' ? null : /^(?:m|qr|s|tr|y)\//.exec(code.slice(i))
    if (ql && !/[\w$@%]/.test(code[i - 1] ?? '')) {
      let j = i + ql[0].length
      let parts = /^(?:s|tr|y)\//.test(ql[0]) ? 2 : 1
      for (; j < code.length && parts > 0; j++) { if (code[j] === '\\') { j++; continue } if (code[j] === '/') parts-- }
      blank(i + ql[0].length, j - 1)
      i = j - 1
      continue
    }
    if (c === '/' && REGEX_AFTER.test(code.slice(Math.max(0, i - 12), i))) {
      let j = i + 1
      for (; j < code.length && code[j] !== '/' && code[j] !== '\n'; j++) if (code[j] === '\\') j++
      blank(i + 1, j)
      i = j
    }
  }
  return a.join('')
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

// The arguments of the call whose name ends at `callEnd` (just after `(`, or
// after the name for a perl or ruby call without brackets).
function callArgs(code, callEnd, bare) {
  if (code[callEnd - 1] === '(') return splitArgs(code.slice(callEnd, closeAt(code, callEnd - 1)))
  if (!bare) return null
  // perl and ruby: unlink "a", "b"; the arguments run to the end of the statement
  const rest = code.slice(callEnd)
  const stop = masked(rest, 'pl').search(/[;\n}]|\bor\b|\bif\b|\bunless\b|\band\b/)
  return splitArgs(stop < 0 ? rest : rest.slice(0, stop))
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
  const m0 = masked(code, lang)
  for (const spec of CALLS[lang] ?? []) {
    spec.re.lastIndex = 0
    for (let m; (m = spec.re.exec(m0));) {
      const args = callArgs(code, m.index + m[0].length, spec.bare)
      if (args === null) continue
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
        // perl's unlink with no list unlinks $_
        else if (t === 'all') targets.push(...(args.length ? args : ['$_']))
        else if (args[t] !== undefined) targets.push(args[t])
      }
      if (targets.length) out.push({ targets })
    }
  }
  return out
}

// Shell text that code runs: os.system('rm x'), subprocess.run(['rm', 'x']),
// execSync('rm x'), system("rm x"), `rm x` in perl or ruby. A cwd= literal
// becomes a cd in front.
export function shellOuts(lang, code) {
  const out = []
  const m0 = masked(code, lang)
  for (const re of SHELL_OUTS[lang] ?? []) {
    re.lastIndex = 0
    for (let m; (m = re.exec(m0));) {
      const args = callArgs(code, m.index + m[0].length, lang === 'pl' || lang === 'rb')
      if (!args?.length) continue
      const words = []
      let cd = null
      for (const a of args) {
        const kw = /^(\w+)\s*=(?!=)\s*([\s\S]*)$/.exec(a) ?? /^(\w+)\s*:\s*([\s\S]*)$/.exec(a)
        if (kw) { if (kw[1] === 'cwd') cd = stringLiterals(kw[2], lang)[0] ?? null; continue }
        words.push(...stringLiterals(a, lang))
      }
      if (words.length) out.push(`${cd ? `cd ${JSON.stringify(cd)} && ` : ''}${words.join(' ')}`)
    }
  }
  if (lang === 'pl' || lang === 'rb') {
    for (const s of literalSpans(code, lang)) if (s.quote === '`') out.push(s.text)
    for (const m of m0.matchAll(/(?<![\w$@%])(?:qx|%x)\s*([({[])/g)) {
      const open = m.index + m[0].length - 1
      out.push(code.slice(open + 1, closeAt(code, open)))
    }
  }
  return out
}

// Simple assignments `name = 'literal'` (python, ruby) or `const name = '...'` (js)
// or `my $name = '...'` (perl): name -> expression.
export function assignments(code) {
  const out = new Map()
  const re = /(?:^|[;\n{(,]|\b(?:const|let|var|my|our)\s)\s*(\$?[A-Za-z_]\w*)\s*=(?!=)\s*([^;\n]+)/g
  for (let m; (m = re.exec(code));) {
    const name = m[1].replace(/^\$/, '')
    out.set(name, out.has(name) ? null : m[2].trim())
  }
  return out
}

const WRAPPER = /^(?:(?:pathlib\s*\.\s*)?(?:Pure)?(?:Posix|Windows)?Path|os\s*\.\s*path\s*\.\s*(?:join|abspath|realpath|expanduser|normpath)|path\s*\.\s*(?:join|resolve|normalize)|join|resolve|glob(?:\s*\.\s*glob)?|File\s*\.\s*(?:join|expand_path)|Dir\s*\.\s*glob|String|str)\s*\(\s*/

// Paths that are never in raw whatever they hold: the null device and the temp folder.
const OUTSIDE = /^(?:os\s*\.\s*devnull|subprocess\s*\.\s*DEVNULL|tempfile\s*\.|os\s*\.\s*environ\s*(?:\[|\.\s*get\s*\()\s*['"]TMPDIR|os\s*\.\s*getenv\s*\(\s*['"]TMPDIR|(?:os\s*\.\s*)?tmpdir\s*\(|process\s*\.\s*env\s*(?:\.\s*TMPDIR|\[\s*['"]TMPDIR)|Dir\s*\.\s*tmpdir|\$?ENV\s*[[{]\s*['"]?TMPDIR|File::Spec->tmpdir|['"]\/dev\/null['"])/

// What an expression's path starts with: { literal } for a string literal (or a
// variable set to one), { outside: true } for the null device or the temp folder,
// else {} when it can't be read.
export function leadOf(expr, vars = new Map(), depth = 0) {
  let e = expr.trim()
  for (let k = 0; k < 8; k++) {
    if (OUTSIDE.test(e)) return { outside: true }
    const w = WRAPPER.exec(e)
    if (w) { e = e.slice(w[0].length); continue }
    if (e[0] === '(' || e[0] === '[') { e = e.slice(1).trimStart(); continue }
    break
  }
  e = e.replace(/^\$/, '')
  const pre = /^(?:[rRbBuUfF]{1,2})?(['"`])/.exec(e)
  if (pre) {
    const i = pre[0].length - 1
    const text = e.slice(i + 1, stringEnd(e, i))
    return text ? { literal: text } : {}
  }
  const id = /^[A-Za-z_]\w*/.exec(e)
  if (id && depth < 3) {
    const v = vars.get(id[0])
    if (v) return leadOf(v, vars, depth + 1)
  }
  return {}
}

// The first string literal an expression is built from, or null.
export function leadingLiteral(expr, vars = new Map()) {
  return leadOf(expr, vars).literal ?? null
}

// Calls a literal path can sit in and still name files that flow on to other
// calls: listings (glob, listdir, readdir) and path builders (join, Path).
const FLOWS_THROUGH = /(?:^|\.)(?:glob|iglob|rglob|listdir|scandir|walk|iterdir|readdir|readdirSync|opendir|opendirSync|children|entries|each_child|join|resolve|normalize|abspath|realpath|expanduser|normpath|Path|PurePath|PosixPath|str|String|sorted|list|set|tuple|reversed|filter|map)$/
const PATH_READS = /^\s*\.\s*(?:read_text|read_bytes|stat|exists|is_file|is_dir|lstat|resolve)\s*\(/

// Whether the literal at `span` names files that may flow into another call: it
// sits in no call (an assignment, a list), or in a listing or path builder. A
// literal that is only what a call reads (open(x), readFileSync(x), copy(src, ..))
// is used up there.
function flows(code, m0, span) {
  let depth = 0
  for (let i = span.start - 1; i >= 0; i--) {
    const c = m0[i]
    if (c === ')' || c === ']' || c === '}') depth++
    else if (c === '[' || c === '{') { if (depth) depth--; }
    else if (c === '(') {
      if (depth) { depth--; continue }
      let j = i - 1
      while (j >= 0 && /\s/.test(m0[j])) j--
      let k = j
      while (k >= 0 && /[\w.$]/.test(m0[k])) k--
      const name = m0.slice(k + 1, j + 1)
      if (!name) continue
      if (!FLOWS_THROUGH.test(name)) return false
      if (/(?:^|\.)(?:Pure|Posix)?Path$/.test(name) && PATH_READS.test(code.slice(closeAt(code, i) + 1))) return false
      return true
    }
  }
  return true
}

function hitsSafe(p, here, dirs, kind) {
  // a literal the glob reader can't take (a regex) is no path, unless a delete aims at it
  try { return hits(expandPath(p), here, dirs, kind) } catch { return kind === 'tree' }
}

// The raw path that code run from `here` deletes or writes, or null.
// - A call whose path starts with a literal in raw is a hit.
// - Inside a raw folder, a call whose path is relative or can't be read is a hit:
//   only an absolute path outside raw (or the null device, the temp folder) is
//   allowed there.
// - Elsewhere, a call whose path can't be read is a hit when the code names a
//   raw path that can flow into it (a loop over glob('casts/*') that removes
//   each file). A raw path only read or copied from does not count.
export function codeHit(lang, code, here, dirs) {
  const calls = writeCalls(lang, code)
  if (!calls.length) return null
  const inRaw = dirs.some(d => isInside(realish(here), d))
  const vars = assignments(code)
  const flowing = () => {
    const m0 = masked(code, lang)
    return literalSpans(code, lang).find(s => s.text && !s.text.includes('\n') && hitsSafe(s.text, here, dirs, 'write') && flows(code, m0, s))?.text
  }
  for (const call of calls) {
    for (const t of call.targets) {
      const lead = leadOf(t, vars)
      if (lead.outside) continue
      if (lead.literal !== undefined && hitsSafe(lead.literal, here, dirs, 'tree')) return resolve(here, expandPath(lead.literal))
      if (inRaw && (lead.literal === undefined || !isAbsolute(expandPath(lead.literal)))) return resolve(here, lead.literal ?? '*')
      if (!inRaw && lead.literal === undefined) {
        const named = stringLiterals(t, lang).find(s => s && hitsSafe(s, here, dirs, 'write')) ?? flowing()
        if (named !== undefined) return resolve(here, expandPath(named))
      }
    }
  }
  return null
}
