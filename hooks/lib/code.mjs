// Reads inline python, node, perl and ruby code for the calls that delete or
// write a file, and for the shell commands it runs. It does not run anything
// and it is not a parser: it finds the calls by name (with string, regex and
// comment text blanked out, so a name inside them is no call), takes their
// arguments by matching brackets, and reads the string literals in them.
import { homedir, tmpdir } from 'node:os'
import { isAbsolute, resolve } from 'node:path'
import { expandPath, hits, isInside, realish, touchedPaths, unwrap } from './shell.mjs'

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

// ---- reading the code: strings, regexes, comments --------------------------

const QUOTES = new Set(["'", '"', '`'])
const PAIRS = { '(': ')', '[': ']', '{': '}', '<': '>' }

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

// The index of the delimiter that closes the one at i (brackets nest).
function delimEnd(code, i) {
  const open = code[i]
  const close = PAIRS[open] ?? open
  let depth = 0
  for (let j = i + 1; j < code.length; j++) {
    const c = code[j]
    if (c === '\\') { j++; continue }
    if (close !== open && c === open) depth++
    else if (c === close) { if (!depth) return j; depth-- }
  }
  return code.length
}

// perl quote-like operators: q qq qw qx qr m s tr y, with any delimiter (# too).
const PERL_QL = /(qq|qw|qx|qr|q|m|s|tr|y)\b(\s*)([^\w\s)\]}>,;=])/y
// ruby percent literals: %q() %Q{} %w[] %x() %r{}
const RUBY_QL = /%([qQwWiIrxs])([^\w\s])/y
// Text after which a / starts a regex in perl, ruby and js, not a division.
const REGEX_AFTER = /(?:^|[(,=!~{};&|?:+\-*%<>[]|\b(?:if|unless|and|or|not|return|split|grep|when|while|until|map))\s*$/

// One pass over the code: [{ type: 'comment'|'str'|'ql'|'regex', start, end, bodies: [[from, to]], quote, op }].
// end is the index of the last character of the token.
function tokens(code, lang) {
  const out = []
  const hash = lang !== 'js'
  for (let i = 0; i < code.length; i++) {
    const c = code[i]
    if (hash && c === '#' && code[i - 1] !== '$') {
      const nl = code.indexOf('\n', i)
      const end = (nl < 0 ? code.length : nl) - 1
      out.push({ type: 'comment', start: i, end, bodies: [[i, end + 1]] })
      i = end
      continue
    }
    if (lang === 'js' && c === '/' && (code[i + 1] === '/' || code[i + 1] === '*')) {
      const e = code[i + 1] === '/' ? code.indexOf('\n', i) : code.indexOf('*/', i + 2) + 1
      const end = e <= 0 ? code.length - 1 : code[i + 1] === '/' ? e - 1 : e
      out.push({ type: 'comment', start: i, end, bodies: [[i, end + 1]] })
      i = end
      continue
    }
    if (QUOTES.has(c)) {
      const end = stringEnd(code, i)
      const triple = code.startsWith(c.repeat(3), i) && c !== '`'
      out.push({ type: 'str', start: i, end, quote: c, bodies: [[i + (triple ? 3 : 1), triple ? end - 2 : end]] })
      i = end
      continue
    }
    if (lang === 'pl' && !/[\w$@%&>-]/.test(code[i - 1] ?? ' ')) {
      PERL_QL.lastIndex = i
      const m = PERL_QL.exec(code)
      // q #...: with a space before it, # starts a comment
      if (m && !(m[3] === '#' && m[2])) {
        const op = m[1]
        let at = i + m[0].length - 1
        const bodies = []
        let end = delimEnd(code, at)
        bodies.push([at + 1, end])
        if (op === 's' || op === 'tr' || op === 'y') {
          if (PAIRS[code[at]]) {
            let j = end + 1
            while (/\s/.test(code[j] ?? '')) j++
            at = j
            end = delimEnd(code, at)
            bodies.push([at + 1, end])
          } else {
            const e2 = delimEnd(code, end)
            bodies.push([end + 1, e2])
            end = e2
          }
        }
        while (/[a-z]/.test(code[end + 1] ?? '')) end++
        out.push({ type: 'ql', op, start: i, end, bodies })
        i = end
        continue
      }
    }
    if (lang === 'rb' && c === '%') {
      RUBY_QL.lastIndex = i
      const m = RUBY_QL.exec(code)
      if (m) {
        const at = i + 2
        const end = delimEnd(code, at)
        out.push({ type: 'ql', op: `%${m[1]}`, start: i, end, bodies: [[at + 1, end]] })
        i = end
        continue
      }
    }
    if (lang !== 'py' && c === '/' && REGEX_AFTER.test(code.slice(Math.max(0, i - 12), i))) {
      let j = i + 1
      for (; j < code.length && code[j] !== '/' && code[j] !== '\n'; j++) if (code[j] === '\\') j++
      out.push({ type: 'regex', start: i, end: j, bodies: [[i + 1, j]] })
      i = j
    }
  }
  return out
}

// A read of a piece of code: its tokens, its masked text, string literals.
function reading(code, lang) {
  const toks = tokens(code, lang)
  const a = code.split('')
  for (const t of toks) for (const [from, to] of t.bodies) for (let k = from; k < to && k < a.length; k++) if (a[k] !== '\n') a[k] = ' '
  const spans = []
  for (const t of toks) {
    if (t.type === 'str') spans.push({ start: t.start, end: t.end, text: code.slice(...t.bodies[0]), quote: t.quote })
    else if (t.type === 'ql' && /^(?:q|qq|qw|%q|%Q|%w|%W)$/.test(t.op)) spans.push({ start: t.start, end: t.end, text: code.slice(...t.bodies[0]), quote: t.op })
  }
  return { code, lang, toks, m0: a.join(''), spans }
}

// The code with the inside of strings, regexes and comments blanked to spaces,
// same length, so call names are only found in real code.
export function masked(code, lang) {
  return reading(code, lang).m0
}

// String literals in a piece of code, without their quotes.
export function stringLiterals(code, lang = 'py') {
  return reading(code, lang).spans.map(s => s.text)
}

// The index of the bracket that closes the one at `open`, skipping strings.
function closeAt(code, open) {
  const stack = []
  for (let i = open; i < code.length; i++) {
    const c = code[i]
    if (QUOTES.has(c)) { i = stringEnd(code, i); continue }
    if (PAIRS[c] && c !== '<') stack.push(PAIRS[c])
    else if (c === stack.at(-1)) { stack.pop(); if (!stack.length) return i }
  }
  return code.length
}

// Top-level pieces of a text split on a separator.
function splitTop(text, sep) {
  const out = []
  let start = 0
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (QUOTES.has(c)) { i = stringEnd(text, i); continue }
    if ('([{'.includes(c)) { i = closeAt(text, i); continue }
    if (text.startsWith(sep, i)) { out.push(text.slice(start, i).trim()); start = i + sep.length; i += sep.length - 1 }
  }
  const last = text.slice(start).trim()
  if (last) out.push(last)
  return out
}
const splitArgs = text => splitTop(text, ',')

// The arguments of the call whose name ends at `callEnd` (just after `(`, or
// after the name for a perl or ruby call without brackets).
function callArgs(code, callEnd, bare) {
  if (code[callEnd - 1] === '(') return splitArgs(code.slice(callEnd, closeAt(code, callEnd - 1)))
  if (!bare) return null
  // perl and ruby: unlink "a", "b"; the arguments run to the end of the statement
  const rest = code.slice(callEnd, callEnd + 4000)
  const stop = reading(rest, 'pl').m0.search(/[;\n}]|\bor\b|\bif\b|\bunless\b|\band\b/)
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

// ---- aliases and code inside code -------------------------------------------

// python: import x as y, from x import a as b; js: const {a: b} = require(..),
// import {a as b} from ..; __import__('os'). The code with each alias written
// as the real name, so `s.call(..)` reads as `subprocess.call(..)`.
const PY_NAMES = /^(?:remove|unlink|rmdir|removedirs|rename|replace|renames|truncate|system|popen|rmtree|move|copy|copy2|copyfile|copytree|run|call|check_call|check_output|Popen|getoutput|getstatusoutput|Path|open)$/
export function dealias(code, lang) {
  if (lang === 'py') code = code.replace(/__import__\(\s*(['"])(\w+)\1\s*\)/g, '$2')
  const { m0 } = reading(code, lang)
  const names = new Map()
  if (lang === 'py') {
    for (const m of m0.matchAll(/(?:^|[\n;])[ \t]*import[ \t]+([^\n;]+)/g)) {
      for (const part of m[1].split(',')) { const x = /^\s*([\w.]+)\s+as\s+(\w+)\s*$/.exec(part); if (x) names.set(x[2], { to: x[1], module: true }) }
    }
    for (const m of m0.matchAll(/(?:^|[\n;])[ \t]*from[ \t]+([\w.]+)[ \t]+import[ \t]+\(?([^\n;)]+)/g)) {
      for (const part of m[2].split(',')) {
        const x = /^\s*(\w+)(?:\s+as\s+(\w+))?\s*$/.exec(part)
        if (x && PY_NAMES.test(x[1])) names.set(x[2] ?? x[1], { to: `${m[1]}.${x[1]}` })
      }
    }
  } else if (lang === 'js') {
    for (const m of m0.matchAll(/\{([^{}]*)\}\s*=\s*(?:require|await\s+import)\s*\(|import\s*\{([^{}]*)\}\s*from/g)) {
      for (const part of (m[1] ?? m[2]).split(',')) {
        const x = /^\s*(\w+)\s*(?::|\bas\b)\s*(\w+)\s*$/.exec(part)
        if (x) names.set(x[2], { to: x[1] })
      }
    }
  }
  names.delete('os')
  if (!names.size) return code
  const re = new RegExp(`(?<![\\w.$])(${[...names.keys()].join('|')})\\b(?!\\s*[:=](?!=))`, 'g')
  let out = ''
  let last = 0
  for (const m of m0.matchAll(re)) {
    const a = names.get(m[1])
    if (a.module && !/^\s*\./.test(m0.slice(m.index + m[0].length, m.index + m[0].length + 4))) continue
    out += code.slice(last, m.index) + a.to
    last = m.index + m[0].length
  }
  return out + code.slice(last)
}

const NESTED = {
  py: /(?<![\w.])(?:exec|eval|compile)\s*\(/g,
  js: /(?<![\w.$])eval\s*\(|\bnew\s+Function\s*\(/g,
  pl: /(?<![\w$@%])eval\b\s*/g,
  rb: /(?<![\w.])(?:eval|instance_eval|class_eval)\b\s*\(?/g,
}
const unescape = s => s.replace(/\\(["'\\])/g, '$1').replace(/\\n/g, '\n').replace(/\\t/g, '\t')

// Code a piece of code runs from a literal: exec('...'), eval("..."), eval q{...}.
function nestedCode(r) {
  const out = []
  const re = NESTED[r.lang]
  re.lastIndex = 0
  for (let m; (m = re.exec(r.m0));) {
    const at = m.index + m[0].length
    if (r.lang === 'pl') {
      const t = r.toks.find(k => k.start === at)
      if (t && (t.type === 'str' || (t.type === 'ql' && /^q/.test(t.op)))) out.push(unescape(r.code.slice(...t.bodies[0])))
      continue
    }
    const args = callArgs(r.code, at, r.lang === 'rb') ?? []
    const lit = args.length ? reading(args.at(-1), r.lang).spans[0] : null
    if (lit && lit.start === 0 && lit.end >= args.at(-1).length - 1) out.push(unescape(lit.text))
  }
  return out
}

// The code and the code it runs from literals, aliases written out: [text].
export function expandCode(lang, code, depth = 0) {
  const text = dealias(code, lang)
  if (depth >= 3) return [text]
  return [text, ...nestedCode(reading(text, lang)).flatMap(c => expandCode(lang, c, depth + 1))]
}

// ---- calls that write, delete or run a shell ----------------------------------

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

// Calls that run a shell command or a program.
const SHELL_OUTS = {
  py: [/\bos\s*\.\s*(?:system|popen|exec[lv]p?e?|spawn[lv]p?e?)\s*\(/g, /\bsubprocess\s*\.\s*(?:run|call|check_call|check_output|Popen|getoutput|getstatusoutput)\s*\(/g],
  js: [/(?<![\w$])(?:exec|execSync|execFile|execFileSync|spawn|spawnSync)\s*\(/g, /\bBun\s*\.\s*spawn(?:Sync)?\s*\(/g],
  pl: [/(?<![\w$@%])(?:system|exec)\b\s*\(?/g],
  rb: [/(?<![\w$@.])(?:system|exec|spawn)\b\s*\(?/g, /\b(?:Open3\s*\.\s*(?:capture[23e]?|popen[23e]?)|IO\s*\.\s*popen)\s*\(/g],
}

const MODULES = /^(?:os|fs|fsp|promises|fs\s*\.\s*promises|shutil|io|codecs|pathlib|File|FileUtils|Dir)$/

// Calls that write or delete: [{ targets: [expression text] }].
function writeCallsOf(r) {
  const { code, m0, lang } = r
  const out = []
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

export function writeCalls(lang, code) {
  return writeCallsOf(reading(code, lang))
}

const SENT = '\uE003'
const kwOf = a => /^(\w+)\s*=(?!=)\s*([\s\S]*)$/.exec(a) ?? /^(\w+)\s*:\s*([\s\S]*)$/.exec(a)

// The text of an argument with what can't be read as a numbered stand-in:
// 'rm ' + f -> "rm \uE003<n>"; parts records each stand-in's expression.
function template(expr, lang, parts) {
  const pieces = splitTop(expr, '+')
  let out = ''
  for (const p of pieces.length ? pieces : [expr]) {
    const s = reading(p, lang).spans[0]
    if (s && s.start <= 2 && s.end === p.length - 1) {
      // an f-string or template literal: its {..} parts are stand-ins
      const fmt = /^[fF]/.test(p) || s.quote === '`'
      out += fmt ? s.text.replace(/\$?\{[^}]*\}/g, () => { parts.push(p); return `${SENT}${parts.length - 1}` }) : s.text
    } else { parts.push(p); out += `${SENT}${parts.length - 1}` }
  }
  return out
}

// Shell commands the code runs: [{ text, targets: [{ expr, lead }] }]. text is the
// literal words joined (walked as shell, with a cwd= literal as a cd in front).
// targets: the arguments the guard can't read that the command changes (rm f,
// mv src NAME), found with touchedPaths on the words with stand-ins.
function shellCallsOf(r, here) {
  const { code, m0, lang } = r
  const out = []
  for (const re of SHELL_OUTS[lang] ?? []) {
    re.lastIndex = 0
    for (let m; (m = re.exec(m0));) {
      const args = callArgs(code, m.index + m[0].length, lang === 'pl' || lang === 'rb')
      if (!args?.length) continue
      const literal = []
      const words = []
      const parts = []
      let cd = null
      for (const a of args) {
        const kw = kwOf(a)
        if (kw) { if (kw[1] === 'cwd') cd = reading(kw[2], lang).spans[0]?.text ?? null; continue }
        literal.push(...reading(a, lang).spans.map(s => s.text))
        if (/^[[(]/.test(a)) for (const e of splitArgs(a.slice(1, closeAt(a, 0)))) words.push(template(e, lang, parts))
        else words.push(...template(a, lang, parts).split(/\s+/).filter(Boolean))
      }
      const targets = []
      if (parts.length) {
        const inv = unwrap(words)
        const dir = cd ? resolve(here, expandPath(cd)) : here
        for (const t of touchedPaths(inv, [], dir)) {
          for (const k of String(t.path).matchAll(new RegExp(`${SENT}(\\d+)`, 'g'))) {
            const before = String(t.path).slice(0, k.index).replace(new RegExp(`${SENT}\\d+`, 'g'), '*')
            targets.push({ expr: parts[Number(k[1])], lead: before ? resolve(dir, before) + (before.endsWith('/') ? '/' : '') : cd ? `${dir}/` : null })
          }
        }
      }
      if (literal.length || targets.length) out.push({ text: `${cd ? `cd ${JSON.stringify(cd)} && ` : ''}${literal.join(' ')}`, targets })
    }
  }
  if (lang === 'pl' || lang === 'rb') {
    for (const t of r.toks) {
      if (t.type === 'str' && t.quote === '`') out.push({ text: code.slice(...t.bodies[0]), targets: [] })
      else if (t.type === 'ql' && (t.op === 'qx' || t.op === '%x')) out.push({ text: code.slice(...t.bodies[0]), targets: [] })
    }
  }
  return out
}

// Shell text that code runs, to be walked as shell.
export function shellOuts(lang, code, here = process.cwd()) {
  return shellCallsOf(reading(code, lang), here).map(s => s.text).filter(Boolean)
}

// ---- where a path expression points ------------------------------------------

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

const WRAP1 = /^(?:(?:pathlib\s*\.\s*)?(?:Pure)?(?:Posix|Windows)?Path|os\s*\.\s*path\s*\.\s*(?:abspath|realpath|expanduser|normpath)|path\s*\.\s*(?:normalize)|glob(?:\s*\.\s*i?glob)?|Dir\s*\.\s*glob|String|str|File\s*\.\s*expand_path)\s*\(/
const JOIN = /^(?:os\s*\.\s*path\s*\.\s*join|path\s*\.\s*(?:join|resolve)|join|resolve|File\s*\.\s*join)\s*\(/
const TMP = /^(?:tempfile\s*\.\s*gettempdir\s*\(\s*\)|os\s*\.\s*environ\s*(?:\[|\.\s*get\s*\()\s*['"]TMPDIR['"]\s*[\])]|os\s*\.\s*getenv\s*\(\s*['"]TMPDIR['"]\s*\)|(?:require\s*\(\s*['"](?:node:)?os['"]\s*\)\s*\.\s*|os\s*\.\s*)?tmpdir\s*\(\s*\)|process\s*\.\s*env\s*(?:\.\s*TMPDIR|\[\s*['"]TMPDIR['"]\s*\])|Dir\s*\.\s*tmpdir|\$ENV\s*\{\s*['"]?TMPDIR['"]?\s*\}|ENV\s*\[\s*['"]TMPDIR['"]\s*\])$/
const NULLDEV = /^(?:os\s*\.\s*devnull|subprocess\s*\.\s*DEVNULL|tempfile\s*\.\s*(?:mktemp|mkstemp|mkdtemp|NamedTemporaryFile|TemporaryFile|TemporaryDirectory|SpooledTemporaryFile)\s*\()/
const CWD = /^(?:os\s*\.\s*getcwd\s*\(\s*\)|process\s*\.\s*cwd\s*\(\s*\)|(?:pathlib\s*\.\s*)?Path\s*\.\s*cwd\s*\(\s*\)|Dir\s*\.\s*pwd)$/
const ARGV = /^(?:sys\s*\.\s*argv|process\s*\.\s*argv|\$?ARGV|@ARGV|shift\b)/

// The pieces an expression is built from: [{ text } | { tmp } | { unknown }].
function pieces(expr, ctx, depth) {
  let e = expr.trim()
  for (let k = 0; k < 8; k++) {
    const w = WRAP1.exec(e)
    if (w) { const close = closeAt(e, w[0].length - 1); const inner = splitArgs(e.slice(w[0].length, close))[0] ?? ''; e = (inner + e.slice(close + 1)).trim(); continue }
    break
  }
  if (NULLDEV.test(e)) return [{ outside: true }]
  const plus = splitTop(e, '+')
  if (plus.length > 1) return plus.flatMap(p => pieces(p, ctx, depth))
  const slash = ctx.lang === 'py' ? splitTop(e, ' / ') : []
  if (slash.length > 1) return slash.flatMap((p, i) => [...(i ? [{ text: '/' }] : []), ...pieces(p, ctx, depth)])
  const j = JOIN.exec(e)
  if (j) {
    const args = splitArgs(e.slice(j[0].length, closeAt(e, j[0].length - 1)))
    return args.flatMap((a, i) => [...(i ? [{ text: '/' }] : []), ...pieces(a, ctx, depth)])
  }
  if (e[0] === '(' && closeAt(e, 0) === e.length - 1) return pieces(e.slice(1, -1), ctx, depth)
  if (TMP.test(e)) return [{ tmp: true, text: tmpdir() }]
  if (CWD.test(e)) return [{ text: ctx.here }]
  if (/^os\s*\.\s*path\s*\.\s*expanduser\s*\(\s*['"]~['"]\s*\)$|^(?:os\s*\.\s*)?homedir\s*\(\s*\)$/.test(e)) return [{ text: homedir() }]
  if (ctx.fed && ARGV.test(e)) return [{ text: ctx.fed }]
  const s = reading(e, ctx.lang).spans[0]
  if (s && s.start <= 2 && s.end === e.length - 1) {
    const fmt = /^[fF]/.test(e) || s.quote === '`'
    const brace = fmt ? s.text.search(/\$?\{/) : -1
    return brace < 0 ? [{ text: s.text }] : [{ text: s.text.slice(0, brace) }, { unknown: true }]
  }
  const id = /^\$?([A-Za-z_]\w*)$/.exec(e)
  if (id && depth < 3) {
    const v = ctx.vars.get(id[1])
    if (v) return pieces(v, ctx, depth + 1)
  }
  return [{ unknown: true }]
}

// What an expression's path is: { literal } (a path, with * where a part can't be
// read), { outside: true } for the null device or the temp folder, else {}.
// A path that climbs with .. is never outside.
export function leadOf(expr, vars = new Map(), here = process.cwd(), lang = 'py', fed = null) {
  const ps = pieces(expr, { vars, here, lang, fed }, 0)
  if (ps[0]?.outside) return { outside: true }
  let text = ''
  let known = true
  for (const p of ps) { if (p.unknown || p.outside) { known = false; break } text += p.text }
  const climbs = ps.some(p => p.text?.includes('..'))
  if (known) return text ? { literal: text } : {}
  if (ps[0]?.tmp && !climbs) return { outside: true }
  if (!text || climbs) return {}
  return { literal: `${text}*` }
}

// The first string literal an expression is built from, or null.
export function leadingLiteral(expr, vars = new Map()) {
  return leadOf(expr, vars).literal ?? null
}

// Calls a literal path can sit in and still name files that flow on to other
// calls: listings (glob, listdir, readdir) and path builders (join, Path).
const FLOWS_THROUGH = /(?:^|\.)(?:glob|iglob|rglob|listdir|scandir|walk|iterdir|readdir|readdirSync|opendir|opendirSync|children|entries|each_child|join|resolve|normalize|abspath|realpath|expanduser|normpath|Path|PurePath|PosixPath|str|String|sorted|list|set|tuple|reversed|filter|map)$/
const PATH_READS = /^\s*\.\s*(?:read_text|read_bytes|stat|exists|is_file|is_dir|lstat|resolve)\s*\(/

// For each position, the innermost open ( around it (-1 for none): one pass.
function parenIndex(m0) {
  const at = new Int32Array(m0.length)
  const stack = []
  for (let i = 0; i < m0.length; i++) {
    at[i] = stack.length ? stack.at(-1) : -1
    if (m0[i] === '(') stack.push(i)
    else if (m0[i] === ')') stack.pop()
  }
  return at
}

// Whether the literal at `span` names files that may flow into another call: it
// sits in no call (an assignment, a list), or in a listing or path builder. A
// literal that is only what a call reads (open(x), readFileSync(x), copy(src, ..))
// is used up there.
function flows(r, parens, span) {
  const i = parens[span.start]
  if (i < 0) return true
  let j = i - 1
  while (j >= 0 && /\s/.test(r.m0[j])) j--
  let k = j
  while (k >= 0 && /[\w.$]/.test(r.m0[k])) k--
  const name = r.m0.slice(k + 1, j + 1)
  if (!name) return flows(r, parens, { start: i })
  if (!FLOWS_THROUGH.test(name)) return false
  if (/(?:^|\.)(?:Pure|Posix)?Path$/.test(name) && PATH_READS.test(r.code.slice(closeAt(r.code, i) + 1))) return false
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
// - Shell commands the code runs count the same way for the arguments they change.
// fed: a raw path that stands for the names xargs passes in (sys.argv, process.argv).
export function codeHit(lang, code, here, dirs, { fed = null } = {}) {
  const r = reading(code, lang)
  const calls = writeCallsOf(r)
  for (const s of shellCallsOf(r, here)) if (s.targets.length) calls.push({ targets: s.targets })
  if (!calls.length) return null
  const inRaw = dirs.some(d => isInside(realish(here), d))
  const vars = assignments(code)
  let flowing
  const flowingRaw = () => {
    if (flowing !== undefined) return flowing
    if (fed && /\b(?:sys|process)\s*\.\s*argv\b|ARGV/.test(r.m0)) return (flowing = fed)
    const parens = parenIndex(r.m0)
    flowing = r.spans.find(s => s.text && !s.text.includes('\n') && hitsSafe(s.text, here, dirs, 'write') && flows(r, parens, s))?.text ?? null
    return flowing
  }
  for (const call of calls) {
    for (const t of call.targets) {
      const expr = typeof t === 'string' ? t : t.expr
      const lead = typeof t !== 'string' && t.lead ? { literal: `${t.lead}*` } : leadOf(expr, vars, here, lang, fed)
      if (lead.outside) continue
      if (lead.literal !== undefined && hitsSafe(lead.literal, here, dirs, 'tree')) return resolve(here, expandPath(lead.literal))
      if (inRaw && (lead.literal === undefined || !isAbsolute(expandPath(lead.literal)))) return resolve(here, lead.literal ?? '*')
      if (!inRaw && lead.literal === undefined) {
        const named = reading(expr, lang).spans.map(s => s.text).find(s => s && hitsSafe(s, here, dirs, 'write')) ?? flowingRaw()
        if (named) return resolve(here, expandPath(named))
      }
    }
  }
  return null
}

