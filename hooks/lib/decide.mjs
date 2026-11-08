// Pure decisions for the guard hooks. Each returns { decision, reason }, where
// decision is 'allow', 'ask' or 'deny'. Video folders get every rule; the
// foundation repo gets only the commit rule.
import { isAbsolute, resolve, sep } from 'node:path'
import { expandHome } from '../../tools/core/lib/project.mjs'
import { findBannedWord, findEmDashes } from '../../tools/core/lib/text-rules.mjs'

const ALLOW = { decision: 'allow' }
const OPERATORS = new Set(['&&', '||', ';', '|', '\n'])

// Splits a shell command into parts (by && || ; | and newlines), each a list of
// words with quotes removed. Redirections come out as their own words ('>' '>>').
export function shellParts(command) {
  const parts = [[]]
  let word = null
  let quote = null
  const push = () => { if (word !== null) { parts.at(-1).push(word); word = null } }
  for (let i = 0; i < command.length; i++) {
    const c = command[i]
    if (quote) {
      if (c === quote) quote = null
      else if (c === '\\' && quote === '"' && i + 1 < command.length) word += command[++i]
      else word += c
      continue
    }
    if (c === "'" || c === '"') { quote = c; word ??= ''; continue }
    if (c === '\\' && i + 1 < command.length) { word = (word ?? '') + command[++i]; continue }
    const two = command.slice(i, i + 2)
    if (two === '&&' || two === '||' || two === '>>') {
      push()
      if (two === '>>') parts.at(-1).push('>>')
      else parts.push([])
      i++
      continue
    }
    if (OPERATORS.has(c)) { push(); parts.push([]); continue }
    if (c === '>') { push(); parts.at(-1).push('>'); continue }
    if (c === ' ' || c === '\t') { push(); continue }
    word = (word ?? '') + c
  }
  push()
  return parts.filter(p => p.length > 0)
}

function rawDirs(ctx) {
  return (ctx.config.paths?.raw ?? []).map(p => {
    const e = expandHome(p)
    return isAbsolute(e) ? e : resolve(ctx.root, e)
  })
}

function inside(path, dirs) {
  return dirs.some(d => path === d || path.startsWith(d + sep))
}

function protectedTargets(words) {
  const targets = []
  const [cmd, ...rest] = words
  if (cmd === 'rm' || cmd === 'mv' || cmd === 'truncate' || cmd === 'unlink') {
    targets.push(...rest.filter(w => !w.startsWith('-') && w !== '>' && w !== '>>'))
  }
  words.forEach((w, i) => { if ((w === '>' || w === '>>') && words[i + 1]) targets.push(words[i + 1]) })
  return targets
}

function isGitCommit(words) {
  if (words[0] !== 'git') return false
  for (let i = 1; i < words.length; i++) {
    if (words[i] === '-C' || words[i] === '-c') { i++; continue }
    return words[i] === 'commit'
  }
  return false
}

// Added lines of a unified diff, with the file and the new line number.
export function addedLines(diff) {
  const out = []
  let file = null
  let line = 0
  for (const l of diff.split('\n')) {
    if (l.startsWith('+++ ')) { file = l.slice(4).replace(/^b\//, ''); continue }
    const h = l.match(/^@@ -\S+ \+(\d+)/)
    if (h) { line = Number(h[1]); continue }
    if (file === null) continue
    if (l.startsWith('+')) out.push({ file, line: line++, text: l.slice(1) })
    else if (!l.startsWith('-') && !l.startsWith('\\')) line++
  }
  return out
}

function checkCommit(command, staged) {
  if (findBannedWord(command).length) return { decision: 'deny', reason: 'the commit command or message names the agent runtime; outward text must not' }
  if (findEmDashes(command).length) return { decision: 'deny', reason: 'the commit message has an em-dash; use a comma, parentheses or two sentences' }
  for (const a of addedLines(staged?.diff ?? '')) {
    if (findBannedWord(a.text).length) return { decision: 'deny', reason: `${a.file}:${a.line} names the agent runtime; committed text must not` }
    if (a.file.endsWith('.md') && findEmDashes(a.text).length) return { decision: 'deny', reason: `${a.file}:${a.line} has an em-dash` }
  }
  return null
}

function matchesAny(text, patterns) {
  return (patterns ?? []).some(p => new RegExp(p).test(text))
}

function withWarning(result, ctx) {
  if (result.decision === 'allow' || !ctx.configErrors?.length) return result
  return { ...result, reason: `${result.reason} (config problem, defaults used: ${ctx.configErrors[0]})` }
}

export function decidePreBash(command, ctx, staged) {
  const parts = shellParts(command)
  if (parts.some(isGitCommit)) {
    const r = checkCommit(command, staged)
    if (r) return withWarning(r, ctx)
  }
  if (ctx.kind !== 'video') return ALLOW
  const g = ctx.config.guard ?? {}
  if (matchesAny(command, g.denyCommands)) return withWarning({ decision: 'deny', reason: 'uploads and publishing are the owner\'s job' }, ctx)
  if (ctx.recording && matchesAny(command, g.heavyCommands)) return withWarning({ decision: 'deny', reason: 'OBS is recording; heavy jobs make the recording stutter. Run it after yt rec stop.' }, ctx)
  const dirs = rawDirs(ctx)
  let cwd = ctx.cwd ?? ctx.root
  for (const words of parts) {
    if (words[0] === 'cd' && words[1]) { cwd = resolve(cwd, expandHome(words[1])); continue }
    const hit = protectedTargets(words).map(t => resolve(cwd, expandHome(t))).find(t => inside(t, dirs))
    if (hit) return withWarning({ decision: 'deny', reason: `${hit} is raw footage; it is never deleted, moved or overwritten by an agent` }, ctx)
  }
  if (parts.some(words => matchesAny(words.join(' '), g.askCommands))) return withWarning({ decision: 'ask', reason: 'pushing needs the owner\'s yes every time' }, ctx)
  return ALLOW
}

export function decidePreWrite(filePath, ctx) {
  if (ctx.kind !== 'video' || !filePath) return ALLOW
  const target = resolve(ctx.cwd ?? ctx.root, expandHome(filePath))
  if (inside(target, rawDirs(ctx))) return withWarning({ decision: 'deny', reason: `${target} is in a raw footage folder; agents never write there` }, ctx)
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
