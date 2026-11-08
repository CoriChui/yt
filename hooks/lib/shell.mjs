// A small shell reader for the guards. It does not run anything. It splits a
// command into simple commands, sees through wrappers (sudo, env, xargs, ...)
// and `sh -c`, follows cd, and says which paths each command deletes or writes.
// It errs on the side of seeing too much: a false deny costs a question, a
// missed one can cost raw footage.
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { existsSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'

const CASELESS = process.platform === 'darwin'
const SEPARATORS = new Set(['&&', '||', ';', '|', '|&', '&', '\n', '(', ')'])
const REDIRECTS = new Set(['>', '>>', '>|', '&>', '&>>'])

// Splits a command into simple commands, each a list of words with quotes
// removed. Redirect operators stay as their own words.
export function shellParts(command) {
  const parts = [[]]
  let word = null
  let quote = null
  const push = () => { if (word !== null) { parts.at(-1).push(word); word = null } }
  const sepAt = () => { push(); parts.push([]) }
  for (let i = 0; i < command.length; i++) {
    const c = command[i]
    if (quote) {
      if (c === quote) quote = null
      else if (c === '\\' && quote === '"' && i + 1 < command.length) word += command[++i]
      else word += c
      continue
    }
    if (c === "'" || c === '"') { quote = c; word ??= ''; continue }
    if (c === '\\' && i + 1 < command.length) {
      if (command[i + 1] === '\n') { i++; continue }
      word = (word ?? '') + command[++i]
      continue
    }
    const three = command.slice(i, i + 3)
    const two = command.slice(i, i + 2)
    if (three === '&>>') { push(); parts.at(-1).push('&>>'); i += 2; continue }
    if (two === '&>' || two === '>>' || two === '>|') { push(); parts.at(-1).push(two); i++; continue }
    if (two === '&&' || two === '||' || two === '|&') { sepAt(); i++; continue }
    if (c === '>') { push(); parts.at(-1).push('>'); continue }
    if (c === '&' && word === null && REDIRECTS.has(parts.at(-1).at(-1))) { word = '&'; continue } // 2>&1
    if (c === '&' && word !== null && /^\d*>$/.test(word)) { word += c; continue }
    if (SEPARATORS.has(c)) { sepAt(); continue }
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
}
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'fish'])
const ASSIGN = /^[A-Za-z_][A-Za-z0-9_]*=/

// The real command of a simple command: assignments, wrappers and their options removed.
export function unwrap(words) {
  let w = words.filter(x => !REDIRECTS.has(x))
  for (;;) {
    while (w.length && ASSIGN.test(w[0])) w = w.slice(1)
    if (!w.length) return null
    const name = basename(w[0])
    if (!Object.hasOwn(WRAPPERS, name)) return { verb: name, args: w.slice(1) }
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

function redirectTargets(words) {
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
  return new RegExp(`^${re}$`, CASELESS ? 'i' : '')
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

// Visits every simple command, following cd/pushd and reading `sh -c` scripts.
// visit(inv, words, cwd), where inv is unwrap(words) and may be null.
export function walk(command, cwd, visit, depth = 0) {
  let here = cwd
  for (const words of shellParts(command)) {
    const inv = unwrap(words)
    if (inv && (inv.verb === 'cd' || inv.verb === 'pushd')) {
      const to = operands(inv.args)[0]
      if (to === undefined) here = homedir()
      else if (to !== '-') here = resolve(here, expandPath(to))
      continue
    }
    if (inv && SHELLS.has(inv.verb) && depth < 3) {
      const k = inv.args.findIndex(a => /^-[a-zA-Z]*c[a-zA-Z]*$/.test(a))
      if (k >= 0 && inv.args[k + 1] !== undefined) { walk(inv.args[k + 1], here, visit, depth + 1); continue }
    }
    visit(inv, words, here)
  }
}
