// Pure decisions for the guard hooks. Each returns { decision, reason }, where
// decision is 'allow', 'ask' or 'deny'. Video folders get every rule; the
// foundation repo gets only the commit rule.
import { basename, extname, isAbsolute, resolve } from 'node:path'
import { homedir, tmpdir } from 'node:os'
import { findBannedWord, findEmDashes } from '../../tools/core/lib/text-rules.mjs'
import { CODE_LIMIT, commitSpec, expandPath, gitCall, isInside, realish, targetHits, touchedPaths, unwrap, walk, withoutInputs } from './shell.mjs'
import { codeHit, expandCode, interpreterCode, interpreterFor, peelRunner } from './code.mjs'

export { shellParts } from './shell.mjs'

const ALLOW = { decision: 'allow' }
const DEFAULT_RAW = ['raw', 'casts', 'voice']
// What xargs may run that deletes, moves or empties the names it is fed, besides
// what touchedPaths knows: a shell or an interpreter can do anything with them.
const XARGS_CHANGES = new Set(['rm', 'mv', 'shred', 'truncate', 'unlink', 'rmdir', 'srm', 'trash', 'eval', 'source', '.'])
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'fish'])
const FED = '\uE002'
// Listing commands that list the folder they run in when given no path.
const LISTS_HERE = new Set(['ls', 'find', 'fd', 'tree', 'du'])
// Files whose text people read, so the em-dash rule applies. Code is left alone.
const TEXT_FILES = new Set(['.md', '.markdown', '.txt', '.json', '.yaml', '.yml'])

function rawDirs(ctx) {
  const list = ctx.config.paths?.raw
  // a video's own list adds to the defaults; it never drops one
  const raw = Array.isArray(list) && list.every(p => typeof p === 'string') ? [...new Set([...DEFAULT_RAW, ...list])] : DEFAULT_RAW
  return raw.map(p => {
    const e = expandPath(p)
    return realish(isAbsolute(e) ? e : resolve(ctx.root, e))
  })
}

// Added lines of a unified diff, with the file and the new line number. Hunk
// line counts decide what is content, so an added "++ x" line is not a header.
export function addedLines(diff) {
  const out = []
  let file = null
  let line = 0
  let oldLeft = 0
  let newLeft = 0
  for (const l of diff.split('\n')) {
    if (oldLeft > 0 || newLeft > 0) {
      if (l.startsWith('+')) { out.push({ file, line: line++, text: l.slice(1) }); newLeft-- }
      else if (l.startsWith('-')) oldLeft--
      else if (l.startsWith('\\')) { /* no newline at end of file */ }
      else { line++; oldLeft--; newLeft-- }
      continue
    }
    if (l.startsWith('+++ ')) { file = l.slice(4).replace(/^b\//, ''); continue }
    const h = l.match(/^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/)
    if (h) {
      oldLeft = h[1] === undefined ? 1 : Number(h[1])
      line = Number(h[2])
      newLeft = h[3] === undefined ? 1 : Number(h[3])
    }
  }
  return out
}

// What each `git commit` in the command records: [{ dir, all, paths }].
export function commitSpecs(command, cwd) {
  const specs = []
  walk(command, cwd, (inv, _words, here) => {
    const g = gitCall(inv, here)
    if (g?.sub === 'commit') specs.push(commitSpec(g.args, g.dir))
  })
  return specs
}

function checkCommit(command, staged) {
  if (findBannedWord(command).length) return { decision: 'deny', reason: 'the commit command or message names the agent runtime; outward text must not' }
  if (findEmDashes(command).length) return { decision: 'deny', reason: 'the commit message has an em-dash; use a comma, parentheses or two sentences' }
  for (const name of staged?.names ?? []) {
    if (findBannedWord(name).length) return { decision: 'deny', reason: `the commit adds ${name}, whose name names the agent runtime; keep it untracked` }
  }
  for (const a of addedLines(staged?.diff ?? '')) {
    if (findBannedWord(a.text).length) return { decision: 'deny', reason: `${a.file}:${a.line} names the agent runtime; committed text must not` }
    if (TEXT_FILES.has(extname(a.file ?? '').toLowerCase()) && findEmDashes(a.text).length) return { decision: 'deny', reason: `${a.file}:${a.line} has an em-dash` }
  }
  return null
}

function matchesAny(text, patterns) {
  return (patterns ?? []).some(p => { try { return new RegExp(p).test(text) } catch { return false } })
}

function withWarning(result, ctx) {
  if (result.decision === 'allow' || !ctx.configErrors?.length) return result
  return { ...result, reason: `${result.reason} (config problem, defaults used: ${ctx.configErrors[0]})` }
}

// The HyperFrames engine may only render and snapshot (and print its version). Everything else it can do talks to a
// network or an account. Fail closed: any invocation whose first word after the flags is not one of those is denied,
// so a flag that takes a value ("--workers 4 publish") is denied too. An invocation is the command itself (bare, or a
// .bin path), or a runner (npx, pnpm dlx, bunx, node ...) given the package or its entry file.
const HF_RUNNERS = new Set(['npx', 'pnpm', 'bunx', 'bun', 'yarn', 'npm', 'node', 'deno', 'dlx', 'exec', 'env', 'sh', 'bash', 'zsh'])
const HF_OK = new Set(['render', 'snapshot'])
const isHfWord = w => /^hyperframes(?:-[\w-]+)?(?:@\S*)?(?:\.m?js)?$/i.test(w.split('/').pop()) || /(?:^|\/)hyperframes\/(?:bin|dist)\//.test(w)

export function hyperframesProblem(command, cwd) {
  let found = null
  walk(command, cwd, (inv) => {
    if (found || !inv) return
    const words = [inv.verb, ...inv.args]
    const at = words.findIndex((w, i) => (i === 0 || HF_RUNNERS.has(inv.verb)) && typeof w === 'string' && isHfWord(w))
    if (at < 0) return
    // a second tool in the same package (hyperframes-localize-fonts) is not render or snapshot either
    if (!/^hyperframes(?:@\S*)?(?:\.m?js)?$/i.test(words[at].split('/').pop()) && !/(?:^|\/)hyperframes\/(?:bin|dist)\/hyperframes\.m?js$/.test(words[at])) { found = words[at]; return }
    for (const raw of words.slice(at + 1)) {
      const w = raw.replace(/^['"]+|['"]+$/g, '').toLowerCase()
      if (w === '--version') return
      if (w.startsWith('-')) continue
      if (!HF_OK.has(w)) found = `hyperframes ${w}`
      return
    }
    found = 'hyperframes with no subcommand'
  })
  return found
}

// staged: { diff, names } for every commit, or a function spec => { diff, names }
// that may throw when git can't say what the commit records.
export function decidePreBash(command, ctx, staged) {
  const cwd = ctx.cwd ?? ctx.root
  for (const spec of commitSpecs(command, cwd)) {
    let d
    try { d = typeof staged === 'function' ? staged(spec) : staged } catch (e) {
      return withWarning({ decision: 'deny', reason: `could not read what the commit records (${e.message}); fix that, then commit` }, ctx)
    }
    const r = checkCommit(command, d)
    if (r) return withWarning(r, ctx)
  }
  if (ctx.kind !== 'video') return ALLOW
  const g = ctx.config.guard ?? {}
  if (matchesAny(command, g.denyCommands)) return withWarning({ decision: 'deny', reason: 'uploads and publishing are the owner\'s job' }, ctx)
  const hf = hyperframesProblem(command, cwd)
  if (hf) return withWarning({ decision: 'deny', reason: `${hf}: only hyperframes render and snapshot are allowed (the rest talks to the network or an account)` }, ctx)
  if (ctx.recording && matchesAny(command, g.heavyCommands)) return withWarning({ decision: 'deny', reason: 'OBS is recording; heavy jobs make the recording stutter. Run it after yt rec stop.' }, ctx)
  const { hit, why, push } = rawScan(command, cwd, rawDirs(ctx), g)
  if (hit) return withWarning({ decision: 'deny', reason: `${hit} is or holds raw footage; it is never deleted, moved or overwritten by an agent${why ? ` (${why})` : ''}` }, ctx)
  if (push) return withWarning({ decision: 'ask', reason: 'pushing needs the owner\'s yes every time' }, ctx)
  return ALLOW
}

// Walks a command for raw deletes and writes: { hit, why, push }. vars: variables
// already set (a script xargs feeds names to gets them as $0, $1, $@).
function rawScan(command, cwd, dirs, g, vars) {
  let hit = null
  let why = null
  let push = false
  const inRaw = here => dirs.some(d => isInside(realish(here), d))
  // whether text names a raw folder at all (by its folder name), for code too big to read
  const namesRaw = text => dirs.some(d => text.toLowerCase().includes(basename(d).toLowerCase()))
  const visit = (inv, words, here, v, info = {}) => {
    // $ parts: filled in from the command, else read as a glob, else (inside raw) a hit
    for (const p of hit ? [] : touchedPaths(inv, words, here)) {
      const t = targetHits(p.path, here, dirs, p.kind, v)
      if (t !== null) { hit = resolve(here, expandPath(t)); break }
    }
    if (!hit && inv?.via?.includes('xargs') && xargsChanges(inv, words, here, dirs, g, v)) {
      hit = xargsHit(info.upstream ?? [], here, dirs, v, inRaw(here))
      if (hit) why = `xargs ${inv.verb} would get names from there`
    }
    for (const c of hit ? [] : info.code ?? []) {
      // fail closed: code too big to read, or a reader that breaks, is a hit inside raw or when it names raw
      if (c.tooBig) {
        if (inRaw(here) || namesRaw(c.text)) { hit = realish(here); why = `inline code over ${CODE_LIMIT / 1024} KB is not read; put it in a file outside raw folders and run that` }
        continue
      }
      try { hit = codeHit(c.lang, c.text, here, dirs) } catch (e) {
        if (inRaw(here) || namesRaw(c.text)) { hit = realish(here); why = `the inline code check failed (${e.message}), so it is not run` }
      }
      if (hit) { why ??= 'inline code deletes or writes there'; break }
    }
    if (!hit && info.opaque && inRaw(here)) { hit = realish(here); why = 'eval runs text the guard cannot read' }
    const git = gitCall(inv, here)
    if (git?.sub === 'push') push = true
    if (matchesAny(words.join(' '), g.askCommands)) push = true
    if (git && matchesAny(['git', git.sub, ...git.args].join(' '), g.askCommands)) push = true
  }
  if (vars) walk(command, cwd, visit, 1, vars)
  else walk(command, cwd, visit)
  return { hit, why, push }
}

// The string xargs puts a name in place of (-I {}, -J %, -i, --replace), or null
// when it adds the names at the end.
function xargsReplace(words) {
  const k = words.findIndex(w => w.split('/').at(-1) === 'xargs')
  for (let i = k + 1; k >= 0 && i < words.length && words[i].startsWith('-'); i++) {
    const w = words[i]
    if (w === '-I' || w === '-J') return words[i + 1] ?? null
    if (/^-[IJ]./.test(w)) return w.slice(2)
    if (w === '-i' || w === '--replace') return '{}'
    if (/^(?:-i|--replace=)./.test(w)) return w.replace(/^(?:-i|--replace=)/, '')
    if (['-n', '-P', '-L', '-d', '-E', '-s', '-a', '-R', '-S'].includes(w)) i++
  }
  return null
}

// Whether what xargs runs changes the names it is fed (a raw path stands in for them):
// - sh -c 'script': the script is walked with the name as {} (or -I's string) and $0, $1, $@;
// - python -c, node -e, perl -e, ruby -e: the code is read with sys.argv / process.argv as the name;
// - a script file or stdin the guard can't read, eval and source: yes;
// - any other command: when touchedPaths says it changes a name where xargs puts it
//   (cp x NAME, sed -i ... NAME, git rm NAME).
function xargsChanges(inv, words, here, dirs, g, vars) {
  const run = peelRunner(inv.verb, inv.args)
  const fed = resolve(dirs[0], 'fed-name')
  const r = xargsReplace(words)
  if (SHELLS.has(run.verb)) {
    const k = run.args.findIndex(a => /^-[a-zA-Z]*c[a-zA-Z]*$/.test(a))
    if (k < 0 || run.args[k + 1] === undefined) return true
    // a script that is only a variable or a command's output can't be read
    if (/^\s*(?:\$\{?\w+\}?|\$\(.*\)|`.*`)\s*$/s.test(run.args[k + 1])) return true
    // {} counts as the name even without -I: that is what the script's writer meant
    const script = run.args[k + 1].replaceAll(r ?? '{}', '${YT_FED_NAME}')
    const v = new Map([['HOME', [homedir()]], ['TMPDIR', [tmpdir()]], ['YT_FED_NAME', [fed]], ['@', [fed]]])
    for (let i = 0; i < 10; i++) v.set(String(i), [fed])
    return rawScan(script, here, dirs, g, v).hit !== null
  }
  if (XARGS_CHANGES.has(run.verb)) return true
  // perl -pi, sed -i and the like change the files they are given, whatever the code says
  const args = r ? inv.args.map(a => a.replaceAll(r, FED)) : [...inv.args, FED]
  if (touchedPaths({ ...inv, args }, [], here).some(p => String(p.path).includes(FED))) return true
  const it = interpreterFor(run.verb)
  if (!it) return false
  const c = interpreterCode(it, withoutInputs(r ? run.args.map(a => a.replaceAll(r, fed)) : run.args))
  if (!c.inline.length || c.inline.some(t => t.length > CODE_LIMIT)) return true
  return c.inline.flatMap(t => expandCode(it.lang, t)).some(t => codeHit(it.lang, t, here, dirs, { fed }) !== null)
}

// xargs that deletes what it is fed: a hit when it runs inside a raw folder, or
// when an earlier stage of its pipeline names a raw path (find casts | xargs rm).
function xargsHit(upstream, here, dirs, vars, inRaw) {
  if (inRaw) return realish(here)
  for (const words of upstream) {
    const inv = unwrap(words)
    if (!inv) continue
    const names = withoutInputs(inv.args).filter(a => !a.startsWith('-') || a === '-')
    // input files (< list) name what is fed too
    words.forEach((w, i) => { if (/^\d*<$/.test(w) && words[i + 1]) names.push(words[i + 1]); else if (/^\d*<[^<]/.test(w)) names.push(w.replace(/^\d*</, '')) })
    if (!names.length && LISTS_HERE.has(inv.verb)) names.push('.')
    for (const n of names) {
      const t = targetHits(n, here, dirs, 'tree', vars)
      if (t !== null) return resolve(here, expandPath(t))
    }
  }
  return null
}

export function decidePreWrite(filePath, ctx) {
  if (ctx.kind !== 'video' || !filePath) return ALLOW
  const target = realish(resolve(ctx.cwd ?? ctx.root, expandPath(filePath)))
  if (rawDirs(ctx).some(d => isInside(target, d))) return withWarning({ decision: 'deny', reason: `${target} is in a raw footage folder; agents never write there` }, ctx)
  return ALLOW
}

export function sessionStartSummary(ctx, scratchpadText) {
  const c = ctx.config
  const lines = [`yt video: ${c.slug ?? '(no slug)'}, "${c.title ?? ''}", pitch ${c.pitch?.id ?? '(none)'}`]
  for (const e of ctx.configErrors ?? []) lines.push(`config problem (defaults used): ${e}`)
  const open = (scratchpadText ?? '').split('\n').filter(l => /^\s*- \[ \]/.test(l)).map(l => l.replace(/^\s*- \[ \]\s*/, ''))
  if (open.length) {
    lines.push('Open scratchpad items:')
    for (const o of open.slice(0, 10)) lines.push(`- ${o}`)
    if (open.length > 10) lines.push(`- and ${open.length - 10} more`)
  }
  return lines.join('\n')
}
