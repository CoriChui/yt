// Pure decisions for the guard hooks. Each returns { decision, reason }, where
// decision is 'allow', 'ask' or 'deny'. Video folders get every rule; the
// foundation repo gets only the commit rule.
import { readFileSync } from 'node:fs'
import { basename, extname, isAbsolute, resolve } from 'node:path'
import { homedir, tmpdir } from 'node:os'
import { isFoundation } from '../../tools/core/lib/foundation.mjs'
import { findProjectRoot } from '../../tools/core/lib/project.mjs'
import { findBannedWord, findEmDashes } from '../../tools/core/lib/text-rules.mjs'
import { CODE_LIMIT, commitSpec, expandPath, gitCall, isInside, redirectTargets, realish, targetHits, touchedPaths, unwrap, walk, withoutInputs } from './shell.mjs'
import { outputRefusal } from '../../tools/core/lib/output-guard.mjs'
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

function checkCommit(command, staged, opts = {}) {
  if (findBannedWord(command, opts).length) return { decision: 'deny', reason: 'the commit command or message names the agent runtime; outward text must not' }
  if (findEmDashes(command).length) return { decision: 'deny', reason: 'the commit message has an em-dash; use a comma, parentheses or two sentences' }
  for (const name of staged?.names ?? []) {
    if (findBannedWord(name, opts).length) return { decision: 'deny', reason: `the commit adds ${name}, whose name names the agent runtime; keep it untracked` }
  }
  for (const a of addedLines(staged?.diff ?? '')) {
    if (findBannedWord(a.text, opts).length) return { decision: 'deny', reason: `${a.file}:${a.line} names the agent runtime; committed text must not` }
    if (TEXT_FILES.has(extname(a.file ?? '').toLowerCase()) && findEmDashes(a.text).length) return { decision: 'deny', reason: `${a.file}:${a.line} has an em-dash` }
  }
  return null
}

function matchesAny(text, patterns) {
  return (patterns ?? []).some(p => { try { return new RegExp(p).test(text) } catch { return false } })
}

// A folder or file path is where a command works, not what it does: the video folders live
// under a folder named after the channel site, so a path can hold the publishing words without
// any publishing. Hosts (a dot before the first slash) and URLs stay, so an upload URL is still seen.
function withoutPaths(command) {
  return command.split(/(\s+|[;&|()])/).map(tok => {
    const t = tok.replace(/^['"]|['"]$/g, '')
    if (!t.includes('/') || t.includes('://')) return tok
    const first = t.split('/')[0]
    if (first === '' || first === '~' || first === '.' || first === '..' || !first.includes('.')) return ''
    return tok
  }).join('')
}

function withWarning(result, ctx) {
  if (result.decision === 'allow' || !ctx.configErrors?.length) return result
  return { ...result, reason: `${result.reason} (video.json problem: ${ctx.configErrors[0]}${ctx.configErrors.length > 1 ? `, and ${ctx.configErrors.length - 1} more` : ''})` }
}

// The HyperFrames engine may only render and snapshot (and print its version, and save the telemetry opt-out).
// Everything else it can do talks to a network or an account. Fail closed: any invocation whose first word after the
// flags is not one of those is denied, so a flag that takes a value ("--workers 4 publish") is denied too.
// An invocation is the command itself (bare, a .bin path or a file of the package), a package runner (npx, pnpm dlx,
// bunx, npm exec) given the package, or a script runner (node, bun, deno, sh) whose entry script is the package's bin or
// entry file. Wrappers (timeout, nice, find -exec ...) are seen through. Code inside an interpreter string
// (node -e "...execSync('npx hyperframes publish')") is read by the walk where it can be; a call built at run time can't be.
const HF_OK = new Set(['render', 'snapshot'])
const HF_EXT = String.raw`(?:\.(?:m?js|cjs|cmd|ps1|exe))?`
const HF_NAME = new RegExp(`^hyperframes(?:-[\\w-]+)?(?:@\\S*)?${HF_EXT}$`, 'i')
const HF_MAIN = new RegExp(`^hyperframes(?:@\\S*)?${HF_EXT}$`, 'i')
const HF_FILE = /(?:^|\/)hyperframes\/(?:bin|dist)\/[^/]+$/
const HF_MAIN_FILE = /(?:^|\/)hyperframes\/bin\/hyperframes\.m?js$/
const noPrefix = w => w.replace(/^['"]+|['"]+$/g, '').replace(/^(?:npm|jsr):/, '')
const isHfWord = w => { const s = noPrefix(w); return HF_NAME.test(s.split('/').pop()) || HF_FILE.test(s) }
const isHfMain = w => { const s = noPrefix(w); return HF_MAIN.test(s.split('/').pop()) || HF_MAIN_FILE.test(s) }

// Runners that run a package by name: any of their words that names hyperframes counts.
const HF_PACKAGE_RUNNERS = new Set(['npx', 'pnpm', 'bunx', 'yarn', 'dlx', 'exec', 'env'])
// Runners that run a script file: only the entry script counts. Flags that take a value, per runner.
const HF_SCRIPT_RUNNERS = {
  node: ['-e', '--eval', '-p', '--print', '-r', '--require', '--import', '--loader', '--experimental-loader', '-C', '--conditions', '--input-type', '--env-file', '--title', '--test-reporter', '--test-reporter-destination', '--test-name-pattern'],
  bun: ['-r', '--preload', '--cwd', '--env-file', '--config', '-c'],
  deno: ['--config', '-c', '--import-map', '--env-file', '--location', '--cert', '--lock', '--reload'],
  sh: ['-o', '-O'], bash: ['-o', '-O'], zsh: ['-o', '-O'],
}
// Code a preload flag runs before the entry script: it counts too.
const PRELOADS = new Set(['-r', '--require', '--import', '--loader', '--experimental-loader', '--preload'])
// Wrappers that run the rest of their words as a command: flags that take a value, and how many plain words come first.
const HF_WRAPPERS = {
  timeout: { value: ['-s', '--signal', '-k', '--kill-after'], lead: 1 },
  gtimeout: { value: ['-s', '--signal', '-k', '--kill-after'], lead: 1 },
  stdbuf: { value: ['-i', '-o', '-e', '--input', '--output', '--error'], lead: 0 },
  arch: { value: ['-arch', '-e', '-d'], lead: 0 },
  nice: { value: ['-n', '--adjustment'], lead: 0 },
  caffeinate: { value: ['-t', '-w'], lead: 0 },
  nohup: { value: [], lead: 0 },
  time: { value: [], lead: 0 },
  watch: { value: ['-n', '--interval', '-d', '--differences', '-q', '--equexit'], lead: 0, shell: true },
  taskpolicy: { value: ['-c', '-t', '-l', '-d', '-p', '-G'], lead: 0 },
  // parallel runs its command with the words after ::: put in; seen as one shell line with them added at the end
  parallel: { value: ['-j', '--jobs', '-S', '--sshlogin', '-a', '--arg-file', '--joblog', '--results', '-d', '--delimiter', '-I', '--colsep', '-n', '--max-args', '-N', '--timeout', '--delay', '--tagstring', '--env', '-E', '--workdir', '--wd'], lead: 0, shell: true, drop: /^:{3,4}\+?$/ },
  // script [-q] [-t time] file command...; script -c "command" file runs a shell line
  script: { value: ['-t', '-T', '-E', '-I', '-O', '-B'], lead: 1, line: ['-c', '--command'] },
}
// npm: these only read; these change what is installed; these run a package.
const NPM_READS = new Set(['ls', 'list', 'la', 'll', 'view', 'v', 'info', 'show', 'why', 'explain', 'outdated', 'ci', 'clean-install', 'install-clean', 'ic'])
const NPM_INSTALLS = new Set(['install', 'i', 'in', 'ins', 'inst', 'insta', 'instal', 'isnt', 'isnta', 'isntal', 'isntall', 'add', 'update', 'up', 'upgrade', 'udpate', 'uninstall', 'un', 'unlink', 'remove', 'rm', 'r', 'link', 'ln', 'install-test', 'it', 'dedupe', 'ddp'])
const NPM_RUNS = new Set(['exec', 'x', 'run', 'run-script', 'rum', 'urn'])
const NPM_VALUE = ['--prefix', '-w', '--workspace', '--registry', '--cache', '--userconfig', '--globalconfig', '--loglevel', '--tag', '--omit', '--include', '-C']
// npm ci refuses a lockfile out of step with an edited pin, so the bump is a bare npm install
export const HF_PIN_ADVICE = 'edit the pin in tools/motion/package.json, run npm install with no package name in tools/motion, then commit the lockfile'
// the pinned CLI version; a call that names another one (npx hyperframes@latest) fetches an engine nobody checked
const HF_PIN = (() => { try { return JSON.parse(readFileSync(new URL('../../tools/motion/package.json', import.meta.url), 'utf8')).dependencies.hyperframes ?? null } catch { return null } })()

// The first plain word of args (flags in `value` take the next word), with its index, or -1.
function firstPlain(args, value = []) {
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === '--') return i + 1 < args.length ? i + 1 : -1
    if (!a.startsWith('-') || a === '-') return i
    if (value.includes(a)) i++
  }
  return -1
}

// What a simple command runs under the wrappers the shell walk does not peel: [{ words }], or { text } for a wrapper
// that runs its words as a shell line (watch). find -exec / -execdir / -ok / -okdir each run one command.
function peelHfWrappers(words) {
  for (let k = 0; k < 8 && words.length; k++) {
    const inv = unwrap(words)
    if (!inv) return []
    if (inv.verb === 'find') {
      const runs = []
      for (let i = 0; i < inv.args.length; i++) {
        if (!['-exec', '-execdir', '-ok', '-okdir'].includes(inv.args[i])) continue
        let j = i + 1
        while (j < inv.args.length && inv.args[j] !== ';' && inv.args[j] !== '+') j++
        runs.push(...peelHfWrappers(inv.args.slice(i + 1, j)))
        i = j
      }
      return runs
    }
    const w = HF_WRAPPERS[inv.verb]
    if (!w) return [{ inv }]
    if (w.line) {
      const k = inv.args.findIndex(a => w.line.includes(a))
      if (k >= 0) return inv.args[k + 1] === undefined ? [] : [{ text: inv.args[k + 1] }]
    }
    let i = 0
    while (i < inv.args.length && inv.args[i].startsWith('-') && inv.args[i] !== '-') {
      if (inv.args[i] === '--') { i++; break }
      if (w.value.includes(inv.args[i])) i++
      i++
    }
    i += w.lead
    if (w.shell) return [{ text: inv.args.slice(i).filter(a => !w.drop?.test(a)).join(' ') }]
    words = inv.args.slice(i)
  }
  return []
}

// The word that calls hyperframes in one invocation and the words after it: { word, rest }, { problem, reason }, or null.
function hfCall(inv) {
  if (isHfWord(inv.cmd)) return { word: inv.cmd, rest: inv.args }
  const runner = HF_SCRIPT_RUNNERS[inv.verb]
  if (runner) {
    let args = inv.args
    if (SHELLS.has(inv.verb) && args.some(a => /^-[a-zA-Z]*c[a-zA-Z]*$/.test(a))) return null // sh -c: the walk reads the script
    let at = firstPlain(args, runner)
    // bun x / deno run|x: the package or script comes next
    if (inv.verb === 'bun' && args[at] === 'x') return pkgCall(args.slice(at + 1))
    if ((inv.verb === 'bun' || inv.verb === 'deno') && ['run', 'x'].includes(args[at])) { args = args.slice(at + 1); at = firstPlain(args, runner) }
    // node -e / -p: the words after the code are its arguments, not a script
    if (args.slice(0, at < 0 ? args.length : at).some(a => /^(?:-e|--eval|-p|--print)(?:=|$)/.test(a))) at = -1
    for (let i = 0; i < (at < 0 ? args.length : at); i++) {
      if (PRELOADS.has(args[i]) && args[i + 1] !== undefined && isHfWord(args[i + 1])) return { word: args[i + 1], rest: [] }
      const m = /^(--(?:require|import|loader|experimental-loader|preload))=(.+)$/.exec(args[i])
      if (m && isHfWord(m[2])) return { word: m[2], rest: [] }
    }
    if (at >= 0 && isHfWord(args[at])) return { word: args[at], rest: args.slice(at + 1) }
    return null
  }
  if (inv.verb === 'npm') {
    const at = firstPlain(inv.args, NPM_VALUE)
    if (at < 0) return null
    const sub = inv.args[at].toLowerCase()
    const rest = inv.args.slice(at + 1)
    if (NPM_READS.has(sub)) return null
    if (NPM_RUNS.has(sub)) return pkgCall(rest)
    const named = rest.find(isHfWord)
    if (!named) return null
    if (NPM_INSTALLS.has(sub)) return { problem: `npm ${sub} ${named}`, reason: `npm ${sub} ${named}: ${HF_PIN_ADVICE}` }
    return { problem: `npm ${sub} ${named}` }
  }
  if (HF_PACKAGE_RUNNERS.has(inv.verb)) return pkgCall(inv.args)
  return null
}
function pkgCall(args) {
  const at = args.findIndex(isHfWord)
  return at < 0 ? null : { word: args[at], rest: args.slice(at + 1) }
}

// Whether a hyperframes call is one the guard lets through: null, or what is wrong with it.
function hfSubProblem({ word, rest }) {
  // a second tool in the same package (hyperframes-localize-fonts), or a file of it other than the CLI, is not render or snapshot
  if (!isHfMain(word)) return word
  const version = /^hyperframes@(.+)$/i.exec(noPrefix(word).split('/').pop().replace(/\.(?:m?js|cjs|cmd|ps1|exe)$/i, ''))?.[1]
  if (version !== undefined && version !== HF_PIN) return { problem: word, reason: `${noPrefix(word)} is not the pinned ${HF_PIN ?? '(unreadable pin)'}; run the CLI installed in tools/motion` }
  const plain = rest.map(r => r.replace(/^['"]+|['"]+$/g, '').toLowerCase())
  for (let i = 0; i < plain.length; i++) {
    const w = plain[i]
    if (w === '--version') return null
    if (w.startsWith('-')) continue
    if (HF_OK.has(w)) return null
    // telemetry disable only writes the opt-out to the local config
    if (w === 'telemetry') {
      const next = plain.slice(i + 1).find(x => !x.startsWith('-'))
      return next === 'disable' && !plain.slice(i + 1).includes('--json') ? null : `hyperframes telemetry ${next ?? ''}`.trim()
    }
    return `hyperframes ${w}`
  }
  return 'hyperframes with no subcommand'
}

// The first hyperframes call the guard refuses in a command: { problem, reason? }, or null.
function hyperframesCheck(command, cwd) {
  let found = null
  const look = (words, here, depth) => {
    for (const r of peelHfWrappers(words)) {
      if (found) return
      if (r.text !== undefined) { if (depth < 4) { const f = hyperframesCheck(r.text, here); if (f) found = f } continue }
      const call = hfCall(r.inv)
      if (!call) continue
      if (call.problem) { found = call; continue }
      const p = hfSubProblem(call)
      if (p) found = typeof p === 'string' ? { problem: p } : p
    }
  }
  walk(command, cwd, (inv, words, here) => { if (!found && inv) look(words, here, 0) })
  return found
}

export function hyperframesProblem(command, cwd) {
  return hyperframesCheck(command, cwd)?.problem ?? null
}

// yt youtube writes are not held: the owner wants agents to manage the channel (2026-11-29: "i want auto yes and full
// programmatic managing"), so they run with --yes like any command. tools/youtube still prints each change before it
// sends it and logs it.

// A shell loop that never ends and only runs no-ops (`:` or `true`) burns a core. Started in the background it
// outlives the session when the kill after it misses (a subshell's `jobs -p` is empty), and four of them once
// spun for hours at parent pid 1. Read on the raw text, so a loop inside `sh -c '...'` counts too.
const SPIN_LOOP = /\b(?:(?:while|until)\s+(?::|true|false|\[\s*1\s*\]|\(\(\s*1\s*\)\))|for\s*\(\(\s*;\s*;\s*\)\))\s*;?\s*do\s+(?:(?::|true)\s*;?\s*)+done\b/
const SPIN_REASON = 'this loop only spins: it never ends and does nothing, so it burns a core, and in the background it outlives the session if the kill misses. For a load test use one that ends itself, e.g. node -e "const end = Date.now() + 20e3; while (Date.now() < end);" &'
export function spinLoopDecision(command) {
  return SPIN_LOOP.test(String(command)) ? { decision: 'deny', reason: SPIN_REASON } : null
}

// A browser window an agent opens takes the owner's focus and blocks their work (owner, 2026-11-28: "every time the
// browser is launched it gets focused really annoys me, blocking me"). Headless Chrome (Playwright channel 'chrome')
// still renders on the GPU, the same look, so no agent needs a visible window. Holds everywhere: the scripts often
// live in a scratchpad outside any yt folder. Read on the raw text, so a heredoc that writes a script counts too.
const VISIBLE_BROWSER_CODE = [
  /\bheadless["']?\s*:\s*false\b/i, // Playwright / Puppeteer launch options
  /\bheadless\s*=\s*False\b/, // Python Playwright / Selenium
  /\bdevtools["']?\s*:\s*true\b/, // Puppeteer opens a visible window with devtools
]
const VISIBLE_BROWSER_SHELL = [
  /(?:^|\s)--headed\b/, // playwright test, agent-browser
  /\b(?:PWDEBUG|HEADED)=1\b/, // the Playwright inspector, headed runs by env
  /(?:^|[;&|(]\s*)open\s+(?:-[a-zA-Z]+\s+)*(?:-a\s+(?:"[^"]*"|'[^']*'|\S+)\s+)?["']?https?:\/\//, // open <url>
  /(?:^|[;&|(]\s*)open\s+(?:-[a-zA-Z]+\s+)*-a\s+["']?(?:Google Chrome|Chromium|Comet|Safari|Firefox|Arc|Brave Browser|Microsoft Edge)\b/i,
]
const CHROME_BINARY = /(?:Google Chrome|Chromium|Comet)\.app\/Contents\/MacOS\//
const SEARCH_ONLY = /^\s*(?:rg|grep|egrep|git\s+(?:grep|log|diff|show))\b/
const BROWSER_CODE_FILE = /\.(?:[cm]?[jt]sx?|py|sh|zsh|bash|json|lua)$/i
const VISIBLE_BROWSER_REASON = 'this opens a visible browser window, and a window takes the owner\'s focus and blocks their work (owner rule, 2026-11-28). Run the browser headless: Playwright headless: true (channel \'chrome\' headless renders on the GPU, the same look), Python headless=True, no --headed, no PWDEBUG, no open <url>. If the owner needs to see a page, give them the URL or a screenshot.'

/** The deny for a shell command that would open a visible browser window, or null. */
export function visibleBrowserDecision(command) {
  const c = String(command)
  if (SEARCH_ONLY.test(c)) return null
  const hit = VISIBLE_BROWSER_CODE.some(r => r.test(c)) || VISIBLE_BROWSER_SHELL.some(r => r.test(c))
    || (CHROME_BINARY.test(c) && !/--headless\b/.test(c))
  return hit ? { decision: 'deny', reason: VISIBLE_BROWSER_REASON } : null
}

/** The deny for a Write/Edit/MultiEdit that puts a visible browser launch into a script, or null. Docs are not read. */
export function visibleBrowserWriteDecision(toolInput) {
  const file = String(toolInput?.file_path ?? '')
  if (!BROWSER_CODE_FILE.test(file)) return null
  const texts = [toolInput?.content, toolInput?.new_string, ...(Array.isArray(toolInput?.edits) ? toolInput.edits.map(e => e?.new_string) : [])]
  const hit = texts.some(t => typeof t === 'string' && VISIBLE_BROWSER_CODE.some(r => r.test(t)))
  return hit ? { decision: 'deny', reason: VISIBLE_BROWSER_REASON } : null
}

// staged: { diff, names } for every commit, or a function spec => { diff, names }
// that may throw when git can't say what the commit records.
export function decidePreBash(command, ctx, staged) {
  const cwd = ctx.cwd ?? ctx.root
  // the product name is fine in a video folder's commits (owner, 2026-11-23: "drop the check"); the foundation and any
  // other repo keep it out. Read per commit from the folder the commit lands in, not from the session's folder.
  const videoDir = ctx.isVideoDir ?? ((dir) => { const r = findProjectRoot(dir); return Boolean(r) && !isFoundation(r) })
  for (const spec of commitSpecs(command, cwd)) {
    const opts = { allowVendorName: videoDir(spec.dir) }
    let d
    try { d = typeof staged === 'function' ? staged(spec) : staged } catch (e) {
      return withWarning({ decision: 'deny', reason: `could not read what the commit records (${e.message}); fix that, then commit` }, ctx)
    }
    const r = checkCommit(command, d, opts)
    if (r) return withWarning(r, ctx)
  }
  // the HyperFrames rule holds everywhere: the foundation repo is where tools/motion has the CLI installed
  const hf = hyperframesCheck(command, cwd)
  if (hf) return withWarning({ decision: 'deny', reason: hf.reason ?? `${hf.problem}: only hyperframes render, snapshot and telemetry disable are allowed (the rest talks to the network or an account)` }, ctx)
  const spin = spinLoopDecision(command)
  if (spin) return withWarning(spin, ctx)
  const browser = visibleBrowserDecision(command)
  if (browser) return withWarning(browser, ctx)
  if (uploadsPrivate(command, cwd)) return withWarning({ decision: 'ask', reason: 'yt youtube upload-private sends a video to YouTube (as Private); it needs the owner\'s yes every time' }, ctx)
  if (cleansArchive(command, cwd)) return withWarning({ decision: 'ask', reason: 'yt archive clean removes footage from the disk; it needs the owner\'s yes for that video every time' }, ctx)
  if (ctx.kind !== 'video') return ALLOW
  const g = ctx.config.guard ?? {}
  if (matchesAny(withoutPaths(command), g.denyCommands)) return withWarning({ decision: 'deny', reason: 'uploads and publishing are the owner\'s job' }, ctx)
  if (ctx.recording && matchesAny(command, g.heavyCommands)) return withWarning({ decision: 'deny', reason: 'OBS is recording; heavy jobs make the recording stutter. Run it after yt rec stop.' }, ctx)
  const { hit, why, push } = rawScan(command, cwd, rawDirs(ctx), g)
  if (hit) return withWarning({ decision: 'deny', reason: `${hit} is or holds raw footage; it is never deleted, moved or overwritten by an agent${why ? ` (${why})` : ''}` }, ctx)
  if (push) return withWarning({ decision: 'ask', reason: 'pushing needs the owner\'s yes every time' }, ctx)
  const stray = strayOutScan(command, cwd, ctx)
  if (stray) return withWarning({ decision: 'deny', reason: stray }, ctx)
  return ALLOW
}

// Commands that only read, list or remove: naming the stray out folder is fine for them (the doctor tells you to clean it).
const OUT_OK = new Set(['ls', 'cat', 'head', 'tail', 'less', 'rg', 'grep', 'find', 'stat', 'du', 'file', 'wc', 'ffprobe', 'tree', 'open', 'rm', 'rmdir', 'test', '[', 'git'])

// A command that writes under <video>/out while video.json points the output elsewhere: the refusal text, else null.
function strayOutScan(command, cwd, ctx) {
  let msg = null
  const visit = (inv, words, here) => {
    if (msg || !words.length) return
    for (const r of redirectTargets(words)) {
      const m = outputRefusal(resolve(here, expandPath(r)), ctx.config, ctx.root)
      if (m) { msg = m; return }
    }
    const verb = basename(inv?.verb ?? words[0])
    if (OUT_OK.has(verb)) return
    for (const w of words.slice(1)) {
      if (!w || w.startsWith('-') && !w.includes('/')) continue
      const m = outputRefusal(resolve(here, expandPath(w.replace(/^[A-Za-z-]+=/, ''))), ctx.config, ctx.root)
      if (m) { msg = m; return }
    }
  }
  try { walk(command, cwd, visit) } catch { return null }
  return msg
}

// Whether a command runs yt youtube upload-private for real (not its --preview). Asked in any folder, since the command
// can change into the video folder itself.
function uploadsPrivate(command, cwd) {
  if (!/\bupload-private\b/.test(command)) return false
  let hit = false
  walk(command, cwd, (inv, words) => {
    const at = words.indexOf('upload-private')
    if (at > 0 && words.slice(0, at).some(w => /(?:^|\/)youtube(?:\.mjs)?$/.test(w)) && !words.includes('--preview')) hit = true
  })
  return hit
}

// Whether a command runs yt archive clean, in any folder.
function cleansArchive(command, cwd) {
  if (!/\barchive\b/.test(command)) return false
  let hit = false
  walk(command, cwd, (inv, words) => {
    if (words.some((w, i) => /(?:^|\/)archive(?:\.mjs)?$/.test(w) && words[i + 1] === 'clean')) hit = true
  })
  return hit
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

export function decidePreWrite(filePath, ctx, toolInput) {
  const browser = visibleBrowserWriteDecision(toolInput)
  if (browser) return withWarning(browser, ctx)
  if (ctx.kind !== 'video' || !filePath) return ALLOW
  const target = realish(resolve(ctx.cwd ?? ctx.root, expandPath(filePath)))
  if (rawDirs(ctx).some(d => isInside(target, d))) return withWarning({ decision: 'deny', reason: `${target} is in a raw footage folder; agents never write there` }, ctx)
  const stray = outputRefusal(target, ctx.config, ctx.root)
  if (stray) return withWarning({ decision: 'deny', reason: stray }, ctx)
  return ALLOW
}

export function sessionStartSummary(ctx, scratchpadText) {
  const c = ctx.config
  const lines = [`yt video: ${c.slug ?? '(no slug)'}, "${c.title ?? ''}", pitch ${c.pitch?.id ?? '(none)'}`]
  for (const e of ctx.configErrors ?? []) lines.push(`video.json problem: ${e}`)
  const open = (scratchpadText ?? '').split('\n').filter(l => /^\s*- \[ \]/.test(l)).map(l => l.replace(/^\s*- \[ \]\s*/, ''))
  if (open.length) {
    lines.push('Open scratchpad items:')
    for (const o of open.slice(0, 10)) lines.push(`- ${o}`)
    if (open.length > 10) lines.push(`- and ${open.length - 10} more`)
  }
  return lines.join('\n')
}
