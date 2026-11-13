// Pure decisions for the guard hooks. Each returns { decision, reason }, where
// decision is 'allow', 'ask' or 'deny'. Video folders get every rule; the
// foundation repo gets only the commit rule.
import { extname, isAbsolute, resolve } from 'node:path'
import { findBannedWord, findEmDashes } from '../../tools/core/lib/text-rules.mjs'
import { commitSpec, expandPath, gitCall, isInside, realish, targetHits, touchedPaths, walk } from './shell.mjs'

export { shellParts } from './shell.mjs'

const ALLOW = { decision: 'allow' }
const DEFAULT_RAW = ['raw', 'casts', 'voice']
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
  const dirs = rawDirs(ctx)
  let hit = null
  let push = false
  walk(command, cwd, (inv, words, here, vars) => {
    // $ parts: filled in from the command, else read as a glob, else (inside raw) a hit
    for (const p of hit ? [] : touchedPaths(inv, words, here)) {
      const t = targetHits(p.path, here, dirs, p.kind, vars)
      if (t !== null) { hit = resolve(here, expandPath(t)); break }
    }
    const git = gitCall(inv, here)
    if (git?.sub === 'push') push = true
    if (matchesAny(words.join(' '), g.askCommands)) push = true
    if (git && matchesAny(['git', git.sub, ...git.args].join(' '), g.askCommands)) push = true
  })
  if (hit) return withWarning({ decision: 'deny', reason: `${hit} is or holds raw footage; it is never deleted, moved or overwritten by an agent` }, ctx)
  if (push) return withWarning({ decision: 'ask', reason: 'pushing needs the owner\'s yes every time' }, ctx)
  return ALLOW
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
