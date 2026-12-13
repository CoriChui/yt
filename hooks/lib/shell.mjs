// A small shell reader for the guards. It does not run anything. It splits a
// command into simple commands, sees through wrappers (sudo, env, xargs, ...)
// and `sh -c`, follows cd, and says which paths each command deletes or writes.
// It errs on the side of seeing too much: a false deny costs a question, a
// missed one can cost raw footage.
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { existsSync, realpathSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { expandCode, interpreterCode, interpreterFor, peelRunner, shellOuts } from './code.mjs'

// Inline code past this size is not read; the guard decides on it without reading (decide.mjs).
export const CODE_LIMIT = 200 * 1024

const CASELESS = process.platform === 'darwin'
const SEPARATORS = new Set(['&&', '||', ';', '|', '|&', '&', '\n', '(', ')'])
const REDIRECTS = new Set(['>', '>>', '>|', '&>', '&>>'])

// A here-document at `<<` in command: { delim, strip, quoted, end } where end is
// the index after the delimiter word, or null when it is not one. Only a plain
// name (EOF, PY, 'EOF', "END") counts, so `$(( x << 2 ))` is not read as one.
// quoted: the delimiter was quoted, so the shell expands nothing in the body.
function heredocAt(command, i) {
  let j = i + 2
  const strip = command[j] === '-'
  if (strip) j++
  while (command[j] === ' ' || command[j] === '\t') j++
  let delim = ''
  let quoted = false
  while (j < command.length && !/[\s;|&<>()]/.test(command[j])) {
    const q = command[j]
    if (q === "'" || q === '"') {
      const close = command.indexOf(q, j + 1)
      if (close < 0) return null
      delim += command.slice(j + 1, close)
      quoted = true
      j = close + 1
    } else if (q === '\\') { delim += command[j + 1] ?? ''; quoted = true; j += 2 } else { delim += q; j++ }
  }
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(delim) ? { delim, strip, quoted, end: j } : null
}

// The body of a here-document that starts after the newline at `from`: { body,
// next } where next is the index of the newline that ends the delimiter line,
// or null when no line closes it (then the text is read as shell, to be safe).
function heredocBody(command, from, { delim, strip }) {
  const lines = []
  let at = from + 1
  while (at <= command.length) {
    const nl = command.indexOf('\n', at)
    const line = command.slice(at, nl < 0 ? command.length : nl)
    if ((strip ? line.replace(/^\t+/, '') : line) === delim) return { body: lines.join('\n'), next: nl < 0 ? command.length : nl }
    lines.push(line)
    if (nl < 0) break
    at = nl + 1
  }
  return null
}

// The index of the `)` that closes the `(` at `open`, skipping quoted text, or
// the end of the text when nothing closes it.
function closeParen(text, open) {
  let depth = 0
  let quote = null
  for (let i = open; i < text.length; i++) {
    const c = text[i]
    if (quote) { if (c === quote) quote = null; else if (c === '\\' && quote === '"') i++; continue }
    if (c === "'" || c === '"') quote = c
    else if (c === '\\') i++
    else if (c === '(') depth++
    else if (c === ')' && --depth === 0) return i
  }
  return text.length
}

// A command substitution at i: { text, inner, end } for `$(...)` and `...`
// (inner is the command it runs; null for arithmetic `$((...))`), or null.
function substitutionAt(text, i) {
  if (text[i] === '$' && text[i + 1] === '(') {
    const end = closeParen(text, i + 1)
    const inner = text.slice(i + 2, end)
    return { text: text.slice(i, end + 1), inner: text[i + 2] === '(' ? null : inner, end }
  }
  if (text[i] === '`') {
    let end = i + 1
    while (end < text.length && text[end] !== '`') end += text[end] === '\\' ? 2 : 1
    return { text: text.slice(i, end + 1), inner: text.slice(i + 1, end), end }
  }
  return null
}

// The commands that `$(...)` and backticks in a text run (an unquoted heredoc body).
export function substitutionsIn(text) {
  const out = []
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\\') { i++; continue }
    const s = substitutionAt(text, i)
    if (s) { if (s.inner !== null) out.push(s.inner); i = s.end }
  }
  return out
}

// Splits a command into simple commands, each a list of words with quotes
// removed. Redirect operators stay as their own words. A comment is dropped.
// A `$(...)` or backtick substitution stays whole inside its word, and the
// command it runs is kept on the part as `subs`. A here-document's body is not
// shell: it is kept on its command's part as `heredocs` ({ body, quoted }); walk
// reads it when a shell runs it. Each part's `sep` is what ended it (`|`, `;`, ...).
export function shellParts(command) {
  const parts = [[]]
  let word = null
  let quote = null
  let pending = []
  // how many ( ) subshells deep each part is, so a cd or assignment inside one ends with it
  let level = 0
  const push = () => { if (word !== null) { parts.at(-1).push(word); word = null } }
  const sepAt = (s) => {
    push()
    parts.at(-1).sep = s
    if (s === '(') level++
    else if (s === ')') level = Math.max(0, level - 1)
    const next = []
    next.level = level
    parts.push(next)
  }
  const substitution = (i) => {
    const s = substitutionAt(command, i)
    if (!s) return null
    word = (word ?? '') + s.text
    if (s.inner !== null) (parts.at(-1).subs ??= []).push(s.inner)
    return s.end
  }
  for (let i = 0; i < command.length; i++) {
    const c = command[i]
    if (quote) {
      if (c === quote) quote = null
      else if (c === '\\' && quote === '"' && i + 1 < command.length) word += command[++i]
      else if (quote === '"' && (c === '$' || c === '`') && substitutionAt(command, i)) i = substitution(i)
      else word += c
      continue
    }
    if ((c === '$' || c === '`') && substitutionAt(command, i)) { i = substitution(i); continue }
    if (c === '$' && command[i + 1] === "'") {
      // $'...': ANSI-C quoting, \n and the like stand for what they mean
      let j = i + 2
      let text = ''
      const ESC = { n: '\n', t: '\t', r: '\r', a: '\x07', b: '\b', e: '\x1b', E: '\x1b', f: '\f', v: '\v' }
      for (; j < command.length && command[j] !== "'"; j++) {
        if (command[j] === '\\' && j + 1 < command.length) { j++; text += ESC[command[j]] ?? command[j] } else text += command[j]
      }
      word = (word ?? '') + text
      i = j
      continue
    }
    if (c === "'" || c === '"') { quote = c; word ??= ''; continue }
    if (c === '\\' && i + 1 < command.length) {
      if (command[i + 1] === '\n') { i++; continue }
      word = (word ?? '') + command[++i]
      continue
    }
    // a comment runs to the end of the line; its quotes and > are not shell
    if (c === '#' && word === null) {
      const nl = command.indexOf('\n', i)
      i = (nl < 0 ? command.length : nl) - 1
      continue
    }
    const three = command.slice(i, i + 3)
    const two = command.slice(i, i + 2)
    if (three === '<<<') { word = (word ?? '') + three; i += 2; continue }
    if (two === '<<') {
      const h = heredocAt(command, i)
      if (h) { push(); pending.push({ ...h, part: parts.at(-1) }); i = h.end - 1; continue }
    }
    if (c === '\n' && pending.length) {
      sepAt('\n')
      let at = i
      const open = pending
      pending = []
      for (const h of open) {
        const b = heredocBody(command, at, h)
        if (!b) break
        ;(h.part.heredocs ??= []).push({ body: b.body, quoted: h.quoted })
        at = b.next
      }
      i = at
      continue
    }
    if (three === '&>>') { push(); parts.at(-1).push('&>>'); i += 2; continue }
    if (two === '&>' || two === '>>' || two === '>|') { push(); parts.at(-1).push(two); i++; continue }
    if (two === '&&' || two === '||' || two === '|&') { sepAt(two); i++; continue }
    if (c === '>') { push(); parts.at(-1).push('>'); continue }
    if (c === '&' && word === null && REDIRECTS.has(parts.at(-1).at(-1))) { word = '&'; continue } // 2>&1
    if (c === '&' && word !== null && /^\d*>$/.test(word)) { word += c; continue }
    if (SEPARATORS.has(c)) { sepAt(c); continue }
    if (c === ' ' || c === '\t') { push(); continue }
    word = (word ?? '') + c
  }
  push()
  return parts.filter(p => p.length > 0)
}

const WRAPPERS = {
  sudo: ['-u', '-g', '-p', '-C', '-D', '-h', '-r', '-t', '-U'],
  doas: ['-u', '-C'],
  env: ['-u', '-S', '-C', '-P'],
  command: [], builtin: [], exec: ['-a'], nohup: [], time: [], nice: ['-n'], ionice: ['-c', '-n'],
  caffeinate: ['-t', '-w'], xargs: ['-I', '-n', '-P', '-L', '-d', '-E', '-s', '-J', '-R', '-S', '-a'],
  '{': [], '!': [],
  // shell keywords that start a command list: `do rm x` runs rm
  do: [], then: [], else: [], elif: [], if: [], while: [], until: [],
}
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'fish'])
const ASSIGN = /^[A-Za-z_][A-Za-z0-9_]*=/

// The real command of a simple command: assignments, wrappers and their options
// removed. via: the wrappers it ran through (xargs, sudo, ...); cmd: the command
// word as written, path and all.
export function unwrap(words) {
  let w = words.filter(x => !REDIRECTS.has(x))
  const via = []
  for (;;) {
    while (w.length && ASSIGN.test(w[0])) w = w.slice(1)
    if (!w.length) return null
    const name = basename(w[0])
    if (!Object.hasOwn(WRAPPERS, name)) return { verb: name, args: w.slice(1), via, cmd: w[0] }
    via.push(name)
    const withValue = WRAPPERS[name]
    let i = 1
    while (i < w.length && (w[i].startsWith('-') || (name === 'env' && ASSIGN.test(w[i])))) {
      if (w[i] === '--') { i++; break }
      if (withValue.includes(w[i])) i++
      i++
    }
    w = w.slice(i)
  }
}

export function redirectTargets(words) {
  const out = []
  words.forEach((x, i) => {
    if (REDIRECTS.has(x) || /^\d+>{1,2}$/.test(x)) {
      const t = words[i + 1]
      if (t && !t.startsWith('&')) out.push(t)
    }
  })
  return out
}

function operands(args, withValue = []) {
  const out = []
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === '--') { out.push(...args.slice(i + 1)); break }
    if (a.startsWith('-') && a !== '-') { if (withValue.includes(a)) i++; continue }
    out.push(a)
  }
  return out
}

function optionValue(args, flags) {
  for (let i = 0; i < args.length; i++) {
    if (flags.includes(args[i])) return args[i + 1]
    for (const f of flags) if (f.startsWith('--') && args[i].startsWith(`${f}=`)) return args[i].slice(f.length + 1)
  }
  return undefined
}

const GIT_WITH_VALUE = ['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--config-env', '--super-prefix', '--exec-path']

// `git [global options] <sub> args`, with the folder from -C.
export function gitCall(inv, cwd) {
  if (!inv || inv.verb !== 'git') return null
  let dir = cwd
  const a = inv.args
  let i = 0
  while (i < a.length && a[i].startsWith('-')) {
    if (a[i] === '-C') dir = resolve(dir, expandPath(a[i + 1] ?? '.'))
    if (GIT_WITH_VALUE.includes(a[i])) i++
    i++
  }
  if (i >= a.length) return null
  return { sub: a[i], args: a.slice(i + 1), dir }
}

const COMMIT_SHORT_VALUE = new Set(['m', 'F', 'C', 'c', 't'])
const COMMIT_LONG_VALUE = ['--message', '--file', '--author', '--date', '--reuse-message', '--reedit-message', '--fixup', '--squash', '--template', '--cleanup', '--trailer', '--pathspec-from-file']

// What a git commit will record: everything tracked (-a), named paths, or the index.
export function commitSpec(args, dir) {
  let all = false
  const paths = []
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === '--') { paths.push(...args.slice(i + 1)); break }
    if (a === '--all') { all = true; continue }
    if (a.startsWith('--')) { if (!a.includes('=') && COMMIT_LONG_VALUE.includes(a)) i++; continue }
    if (a.startsWith('-') && a.length > 1) {
      for (let j = 1; j < a.length; j++) {
        if (a[j] === 'a') all = true
        if (COMMIT_SHORT_VALUE.has(a[j])) { if (j === a.length - 1) i++; break }
      }
      continue
    }
    paths.push(a)
  }
  return { dir, all, paths }
}

export function expandPath(p, home = homedir()) {
  if (p === '~') return home
  if (p.startsWith('~/')) return join(home, p.slice(2))
  return p.replace(/^\$\{?HOME\}?(?=\/|$)/, home)
}

// The real, comparable form of a path: symlinks resolved where they exist,
// lowercased on macOS (APFS is case-insensitive by default).
export function realish(p) {
  let head = resolve(p)
  const tail = []
  while (!existsSync(head) && dirname(head) !== head) { tail.unshift(basename(head)); head = dirname(head) }
  let real = head
  try { real = realpathSync.native(head) } catch { /* keep head */ }
  const out = tail.length ? join(real, ...tail) : real
  return CASELESS ? out.toLowerCase() : out
}

export function isInside(path, dir) {
  return path === dir || path.startsWith(dir.endsWith(sep) ? dir : dir + sep)
}

const GLOB = /[*?[]/

function globRegex(segment) {
  let re = ''
  for (let i = 0; i < segment.length; i++) {
    const c = segment[i]
    if (c === '*') re += '[^/]*'
    else if (c === '?') re += '[^/]'
    else if (c === '[') { const end = segment.indexOf(']', i + 1); if (end > i) { re += segment.slice(i, end + 1).replace(/^\[!/, '[^'); i = end } else re += '\\[' }
    else re += c.replace(/[.+^${}()|\\]/g, '\\$&')
  }
  // A glob from raw command text may not be a valid class (a sed pattern, a stray ] or a bad range).
  // Never let that throw: fall back to the segment as plain text, every character escaped.
  try { return new RegExp(`^${re}$`, CASELESS ? 'i' : '') } catch {
    return new RegExp(`^${segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, CASELESS ? 'i' : '')
  }
}

// Whether touching `target` (a path, maybe a glob) reaches into a protected dir.
// kind 'tree' also counts a target that holds a protected dir (rm -rf .).
export function hits(target, cwd, dirs, kind) {
  const full = resolve(cwd, expandPath(target))
  if (!GLOB.test(full)) {
    const t = realish(full)
    return dirs.some(d => isInside(t, d) || (kind === 'tree' && isInside(d, t)))
  }
  const segs = full.split(sep)
  const k = segs.findIndex(s => GLOB.test(s))
  const prefix = realish(segs.slice(0, k).join(sep) || sep)
  const re = globRegex(segs[k])
  return dirs.some(d => {
    if (isInside(prefix, d)) return true
    if (!isInside(d, prefix) || d === prefix) return false
    const next = relative(prefix, d).split(sep)[0]
    return re.test(next) && (kind === 'tree' || k === segs.length - 1)
  })
}

// Paths a simple command deletes or overwrites: [{ path, kind: 'tree' | 'write' }].
export function touchedPaths(inv, words, cwd) {
  const out = redirectTargets(words).map(path => ({ path, kind: 'write' }))
  if (!inv) return out
  const { verb, args } = inv
  const tree = p => out.push({ path: p, kind: 'tree' })
  const write = p => out.push({ path: p, kind: 'write' })
  if (['rm', 'rmdir', 'unlink', 'shred', 'srm', 'trash'].includes(verb)) operands(args).forEach(tree)
  else if (verb === 'truncate') operands(args, ['-s', '-r']).forEach(write)
  else if (verb === 'tee') operands(args).forEach(write)
  else if (verb === 'mv' || verb === 'cp' || verb === 'ln' || verb === 'install') {
    const ops = operands(args, ['-t', '-S', '-m', '-o', '-g'])
    const dest = optionValue(args, ['-t', '--target-directory'])
    const sources = dest !== undefined ? ops : ops.slice(0, -1)
    if (dest !== undefined) write(dest); else if (ops.length) write(ops.at(-1))
    if (verb === 'mv') sources.forEach(tree)
  } else if (verb === 'dd') {
    for (const a of args) if (a.startsWith('of=')) write(a.slice(3))
  } else if (verb === 'rsync') {
    const ops = operands(args, ['-e', '--rsh'])
    if (ops.length) (args.some(a => a.startsWith('--delete') || a.startsWith('--remove-source')) ? tree : write)(ops.at(-1))
    if (args.includes('--remove-source-files')) ops.slice(0, -1).forEach(tree)
  } else if (verb === 'sed' || verb === 'perl') {
    if (args.some(a => /^-[a-zA-Z]*i/.test(a) || a.startsWith('--in-place'))) operands(args, ['-e', '-f']).forEach(write)
  } else if (verb === 'find') {
    const starts = []
    for (const a of args) { if (a.startsWith('-') || a === '(' || a === '!') break; starts.push(a) }
    const execRm = args.some((a, i) => ['-exec', '-execdir', '-ok', '-okdir'].includes(a) && ['rm', 'shred', 'unlink', 'mv', 'rmdir'].includes(basename(args[i + 1] ?? '')))
    if (args.includes('-delete') || execRm) (starts.length ? starts : ['.']).forEach(tree)
  } else if (verb === 'git') {
    const g = gitCall(inv, cwd)
    if (g?.sub === 'clean') { const ps = operands(g.args, ['-e']); (ps.length ? ps : ['.']).forEach(p => out.push({ path: resolve(g.dir, p), kind: 'tree' })) }
    else if (g?.sub === 'rm' && !g.args.includes('--cached')) operands(g.args).forEach(p => out.push({ path: resolve(g.dir, p), kind: 'tree' }))
    else if (g?.sub === 'restore' || g?.sub === 'checkout') {
      const k = g.args.indexOf('--')
      const ps = g.sub === 'restore' ? operands(g.args, ['-s', '--source']) : k >= 0 ? g.args.slice(k + 1) : []
      ps.forEach(p => out.push({ path: resolve(g.dir, p), kind: 'write' }))
    }
  }
  return out
}

// What a word can stand for when the guard can't read it. UNSET: a plain $NAME
// (or $1) no part of the command set. UNKNOWN: anything else, a `$(cmd)`, input
// from `read`, `${x%y}`, `$@`. Only a word that is UNSET and nothing else may be
// passed over, and only outside a raw folder (targetHits).
export const UNSET = '\uE000'
export const UNKNOWN = '\uE001'
const PWD_SUB = /^(?:\$\(\s*pwd(?:\s+-[LP])?\s*\)|`\s*pwd(?:\s+-[LP])?\s*`)/
const MKTEMP_SUB = /^(?:\$\(\s*mktemp\b[^)]*\)|`\s*mktemp\b[^`]*`)/
const BRACED = /^\$\{([A-Za-z_][A-Za-z0-9_]*|[0-9]+)(?:(:?[-=])([^}]*)|([^}]*))\}/
const OTHER_BRACED = /^\$\{[^}]*\}/
const PLAIN = /^\$([A-Za-z_][A-Za-z0-9_]*|[0-9])/
const SPECIAL = /^\$[@*#?$!-]/

// Every spelling a word can have: $NAME and ${NAME} filled in from vars (name ->
// list of values; a for loop gives several), ${NAME:-word} as both, $(pwd) and
// $PWD as the folder the command runs in, $(mktemp) as a file in the temp
// folder. What can't be read becomes UNSET or UNKNOWN. At most 64 spellings.
export function expandWord(word, vars, here) {
  let outs = ['']
  const add = vals => { outs = outs.flatMap(o => vals.map(v => o + v)).slice(0, 64) }
  for (let i = 0; i < word.length;) {
    const rest = word.slice(i)
    let m = PWD_SUB.exec(rest)
    if (m) add([here])
    else if ((m = MKTEMP_SUB.exec(rest))) add([join(tmpdir(), 'tmp.yt')])
    else if (rest[0] === '$' || rest[0] === '`') {
      const s = rest[1] === '(' || rest[0] === '`' ? substitutionAt(word, i) : null
      if (s) { m = [s.text]; add([UNKNOWN]) }
      else if ((m = BRACED.exec(rest))) {
        const vals = vars.get(m[1])
        if (m[4]) add([UNKNOWN])
        else if (vals) add(vals)
        else if (m[2]) add([...expandWord(m[3], vars, here), UNSET])
        else add([UNSET])
      } else if ((m = /^\$[@*]/.exec(rest)) && vars.has('@')) add(vars.get('@'))
      else if ((m = OTHER_BRACED.exec(rest)) || (m = SPECIAL.exec(rest))) add([UNKNOWN])
      else if ((m = PLAIN.exec(rest))) add(vars.get(m[1]) ?? [UNSET])
      else m = ['$']
      if (m[0] === '$') add(['$'])
    } else { m = [rest[0]]; outs = outs.map(o => o + rest[0]) }
    i += m[0].length
  }
  return outs
}

// Whether touching `word` (a path, maybe with $ parts) reaches into a raw dir.
// Returns the path it hits, with what can't be read shown as *, or null.
// - A word with no $ part, or one filled in from the command itself, is tested as it is.
// - Inside a raw folder, a word that starts with something unreadable hits: it
//   can be anything in that folder, or the folder itself.
// - Elsewhere, a word that is only an unset $NAME is passed over; any other
//   unreadable part becomes a glob (`casts/$X` is `casts/*`) and is tested.
export function targetHits(word, here, dirs, kind, vars) {
  const inRaw = dirs.some(d => isInside(realish(here), d))
  for (const c of expandWord(word, vars, here)) {
    const glob = c.replaceAll(UNSET, '*').replaceAll(UNKNOWN, '*')
    if (glob === c) { if (hits(c, here, dirs, kind)) return c; continue }
    if (c === UNSET && !inRaw) continue
    if (inRaw && (c[0] === UNSET || c[0] === UNKNOWN)) return glob
    if (hits(glob, here, dirs, kind)) return glob
  }
  return null
}

const DECLARE = new Set(['export', 'declare', 'typeset', 'local', 'readonly'])

// Variables a part sets for the commands after it: `X=a`, `export X=a`,
// `for x in a b`, `set -- a b` ($1, $2), and `read x` (input: UNKNOWN).
function setVars(words, inv, vars, here) {
  const assign = w => {
    const k = w.indexOf('=')
    vars.set(w.slice(0, k), expandWord(w.slice(k + 1), vars, here))
  }
  if ((words[0] === 'for' || words[0] === 'select') && words[2] === 'in') {
    const vals = words.slice(3).flatMap(w => expandWord(w, vars, here))
    vars.set(words[1], vals.length ? vals : [UNSET])
  } else if ((words[0] === 'for' || words[0] === 'select') && words[1] && words[2] !== 'in') {
    // for f; do ... loops over "$@"
    vars.set(words[1].replace(/;$/, ''), vars.get('@') ?? [UNKNOWN])
  } else if (!inv && words.every(w => ASSIGN.test(w))) words.forEach(assign)
  else if (inv && DECLARE.has(inv.verb)) inv.args.filter(a => ASSIGN.test(a)).forEach(assign)
  else if (inv?.verb === 'read') operands(inv.args, ['-a', '-d', '-n', '-N', '-p', '-t', '-u']).forEach(n => vars.set(n, [UNKNOWN]))
  else if (inv?.verb === 'set' && inv.args[0] === '--') inv.args.slice(1).forEach((a, i) => vars.set(String(i + 1), expandWord(a, vars, here)))
}

const SOURCES = new Set(['source', '.'])
const PIPES = new Set(['|', '|&'])
const dashC = inv => inv.args.findIndex(a => /^-[a-zA-Z]*c[a-zA-Z]*$/.test(a))
// A command that runs the shell text on its stdin: bash, sh -s, source /dev/stdin, . /dev/stdin.
const runsStdin = inv => Boolean(inv) && ((SHELLS.has(inv.verb) && dashC(inv) < 0) || SOURCES.has(inv.verb))

// The text of each here-string in a simple command: `<<< text` and `<<<text`.
function hereStrings(words) {
  const out = []
  words.forEach((w, i) => {
    if (w === '<<<') { if (words[i + 1] !== undefined) out.push(words[i + 1]) }
    else if (w.startsWith('<<<')) out.push(w.slice(3))
  })
  return out
}

// Arguments without here-strings and `<` input files.
export function withoutInputs(args) {
  const out = []
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '<<<' || /^\d*<$/.test(args[i])) { i++; continue }
    if (args[i].startsWith('<<<') || /^\d*<[^<]/.test(args[i])) continue
    out.push(args[i])
  }
  return out
}

// Files a simple command reads on stdin: `< file` and `<file`.
function inputFiles(words) {
  const out = []
  words.forEach((w, i) => {
    if (/^\d*<$/.test(w)) { if (words[i + 1] !== undefined) out.push(words[i + 1]) }
    else if (/^\d*<[^<(]/.test(w)) out.push(w.replace(/^\d*</, ''))
  })
  return out
}

// What echo or printf prints, its words as written ($X stays $X), or null for
// any other command. \n and \t become what they stand for.
function printed(inv) {
  if (!inv || (inv.verb !== 'echo' && inv.verb !== 'printf')) return null
  let args = withoutInputs(inv.args)
  let text
  if (inv.verb === 'echo') {
    while (args.length && /^-[neE]+$/.test(args[0])) args = args.slice(1)
    text = args.join(' ')
  } else {
    if (args[0] === '--') args = args.slice(1)
    const rest = args.slice(1)
    let k = 0
    text = (args[0] ?? '').replace(/%[sbdq]/g, () => rest[k++] ?? '')
    if (k < rest.length) text += ` ${rest.slice(k).join(' ')}`
  }
  return text.replaceAll('\\n', '\n').replaceAll('\\t', '\t')
}

// The text a command substitution prints when the guard can read it: the body
// of `cat <<EOF` and what echo or printf print.
function literalOutput(inner) {
  const out = []
  for (const words of shellParts(inner)) {
    const inv = unwrap(words)
    if (words.heredocs && (!inv || inv.verb === 'cat')) out.push(...words.heredocs.map(h => h.body))
    const p = printed(inv)
    if (p !== null) out.push(p)
  }
  return out
}

// Visits every simple command, following cd/pushd and reading `sh -c` scripts,
// `$(...)` and backtick substitutions, here-documents a shell runs (`bash <<EOF`,
// `cat <<EOF | bash`, `source /dev/stdin <<EOF`), here-strings and echo or printf
// text a shell runs, `eval` text, a script this command wrote from a heredoc and
// then runs, and the substitutions in an unquoted here-document.
// visit(inv, words, cwd, vars, info), where inv is unwrap(words) and may be null,
// vars the variables set so far (expandWord), and info:
// - upstream: the earlier stages of the same pipeline (lists of words),
// - code: [{ lang, text }] python, node, perl or ruby code this command runs,
// - opaque: true when it runs text the guard can't read (eval "$(tool)").
export function walk(command, cwd, visit, depth = 0, vars = new Map([['HOME', [homedir()]], ['TMPDIR', [tmpdir()]]]), written = new Map()) {
  let here = cwd
  const parts = shellParts(command)
  const outer = []
  parts.forEach((words, idx) => {
    // entering ( ) keeps the folder and variables outside; leaving it brings them back
    const level = words.level ?? 0
    while (outer.length < level) outer.push({ vars: new Map(vars), here })
    while (outer.length > level) ({ vars, here } = outer.pop())
    const inv = unwrap(words)
    vars.set('PWD', [here])
    const deeper = (text, v = new Map(vars)) => { if (depth < 4) walk(text, here, visit, depth + 1, v, written) }
    const info = { upstream: [], code: [], opaque: false }
    for (let j = idx - 1; j >= 0 && PIPES.has(parts[j].sep); j--) info.upstream.unshift(parts[j])
    const before = idx > 0 && PIPES.has(parts[idx - 1].sep) ? parts[idx - 1] : null
    // a file this command wrote from a heredoc or echo, by its full path
    const key = word => {
      const s = expandWord(word, vars, here)[0]
      return s.includes(UNSET) || s.includes(UNKNOWN) ? null : resolve(here, expandPath(s))
    }
    const fileText = word => (word === undefined ? undefined : written.get(key(word)))
    // what the stage before this one prints into it, when the guard can read it:
    // echo or printf text, or a file this command wrote that cat prints
    const fed = []
    if (before) {
      const b = unwrap(before)
      const p = printed(b)
      if (p) fed.push(p)
      if (b?.verb === 'cat') for (const f of operands(withoutInputs(b.args))) { const t = fileText(f); if (t !== undefined) fed.push(t) }
    }
    const stdinFiles = inputFiles(words).map(fileText).filter(t => t !== undefined)
    for (const s of words.subs ?? []) deeper(s)
    if (words.heredocs) {
      // the body runs when this command, or one it pipes into, is a shell reading stdin
      let runs = runsStdin(inv)
      for (let j = idx; !runs && ['|', '|&'].includes(parts[j].sep) && j + 1 < parts.length; j++) runs = runsStdin(unwrap(parts[j + 1]))
      for (const h of words.heredocs) {
        if (runs) deeper(h.body)
        else if (!h.quoted) substitutionsIn(h.body).forEach(s => deeper(s))
      }
    }
    // remember what this command writes into a file, so running that file later is read too
    const content = words.heredocs ? words.heredocs.map(h => h.body).join('\n') : printed(inv)
    if (content !== null) {
      const targets = redirectTargets(words)
      if (inv?.verb === 'tee') targets.push(...operands(withoutInputs(inv.args)))
      for (const t of targets) { const k = key(t); if (k) written.set(k, content) }
    }
    if (runsStdin(inv)) [...hereStrings(words), ...fed, ...stdinFiles].forEach(s => deeper(s))
    if (inv && (SHELLS.has(inv.verb) || SOURCES.has(inv.verb)) && (!SHELLS.has(inv.verb) || dashC(inv) < 0)) {
      const body = fileText(operands(withoutInputs(inv.args), ['-o', '-O'])[0])
      if (body !== undefined) deeper(body)
    }
    if (inv?.cmd.includes('/')) { const body = fileText(inv.cmd); if (body !== undefined) deeper(body) }
    // uv run python -c ...: the interpreter behind a project runner
    const run = inv && peelRunner(inv.verb, inv.args)
    const it = run && interpreterFor(run.verb)
    if (it) {
      const c = interpreterCode(it, withoutInputs(run.args))
      const texts = [...c.inline]
      if (c.script) { const body = fileText(c.script); if (body !== undefined) texts.push(body) }
      if (c.stdin) {
        texts.push(...(words.heredocs ?? []).map(h => h.body), ...hereStrings(words))
        for (const up of info.upstream) texts.push(...(up.heredocs ?? []).map(h => h.body))
        texts.push(...fed, ...stdinFiles)
      }
      if (texts.some(t => t.length > CODE_LIMIT)) info.code = [{ lang: it.lang, text: texts.join('\n'), tooBig: true }]
      else {
        // the code, and code it runs from literals (exec('...'), eval q{...}), aliases written out
        const all = texts.flatMap(t => expandCode(it.lang, t))
        info.code = all.map(text => ({ lang: it.lang, text }))
        // the shell commands the code runs (os.system, subprocess, execSync, system, backticks)
        for (const t of all) shellOuts(it.lang, t, here).forEach(s => deeper(s))
      }
    }
    if (inv?.verb === 'eval') {
      // eval runs its words joined as shell: read them when they are literal
      const args = withoutInputs(inv.args[0] === '--' ? inv.args.slice(1) : inv.args)
      const spelled = args.map(a => expandWord(a, vars, here))
      if (spelled.every(s => s.length === 1 && !s[0].includes(UNSET) && !s[0].includes(UNKNOWN))) deeper(spelled.map(s => s[0]).join(' '))
      else {
        deeper(args.join(' '))
        for (const s of words.subs ?? []) literalOutput(s).forEach(t => deeper(t))
        info.opaque = true
      }
    }
    setVars(words, inv, vars, here)
    if (inv && (inv.verb === 'cd' || inv.verb === 'pushd')) {
      const to = operands(inv.args)[0]
      const dest = to === undefined ? null : expandWord(to, vars, here)[0]
      if (to === undefined) here = homedir()
      // an unreadable folder: stay put, so what follows is still checked against a real place
      else if (to !== '-' && !dest.includes(UNSET) && !dest.includes(UNKNOWN)) here = resolve(here, expandPath(dest))
      return
    }
    if (inv && SHELLS.has(inv.verb)) {
      const k = dashC(inv)
      if (k >= 0 && inv.args[k + 1] !== undefined) {
        // sh -c 'script' a b: the script sees a as $0, b as $1
        const v = new Map(vars)
        inv.args.slice(k + 2).forEach((a, i) => v.set(String(i), expandWord(a, vars, here)))
        deeper(inv.args[k + 1], v)
        // still visited: xargs sh -c '...' feeds it names, and its own redirects write
        visit(inv, words, here, vars, info)
        return
      }
    }
    visit(inv, words, here, vars, info)
  })
}
