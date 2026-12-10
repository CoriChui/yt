// Text that install writes: the plugin manifest, the hook wiring and the shell
// profile block. All of it is generated and stays untracked.
export const BLOCK_START = '# >>> yt foundation >>>'
export const BLOCK_END = '# <<< yt foundation <<<'

export function renderManifest(pkg) {
  return JSON.stringify({ name: 'yt', version: pkg.version, description: 'Video production foundation' }, null, 2) + '\n'
}

function sq(s) {
  return `'${String(s).replaceAll("'", "'\\''")}'`
}

// The foundation as a one-plugin marketplace, loaded from the repo folder in place (untracked, like the manifest).
export const MARKETPLACE_NAME = 'yt-foundation'
export const PLUGIN_KEY = `yt@${MARKETPLACE_NAME}`

export function renderMarketplace() {
  return JSON.stringify({ name: MARKETPLACE_NAME, owner: { name: 'Agent Devlog' }, plugins: [{ name: 'yt', source: './' }] }, null, 2) + '\n'
}

// Merge the two user-settings entries that load the plugin. Everything else in the file is kept.
// existing is the file text, or null/blank when there is no file yet.
export function mergeUserSettings(existing, repoRoot) {
  const blank = existing == null || existing.trim() === ''
  let obj = {}
  if (!blank) {
    try { obj = JSON.parse(existing) } catch { throw new Error('the user settings file is not valid JSON; fix it by hand first') }
    if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('the user settings file is not a JSON object; fix it by hand first')
  }
  const markets = { ...(obj.extraKnownMarketplaces ?? {}) }
  markets[MARKETPLACE_NAME] = { ...(markets[MARKETPLACE_NAME] ?? {}), source: { source: 'directory', path: repoRoot } }
  obj.extraKnownMarketplaces = markets
  obj.enabledPlugins = { ...(obj.enabledPlugins ?? {}), [PLUGIN_KEY]: true }
  const text = JSON.stringify(obj, null, 2) + '\n'
  return { text, changed: blank ? true : text !== existing }
}

// The node that ran ./install, or the node on PATH when that one is gone (an fnm or brew upgrade removes it), so the
// guards keep working until ./install runs again.
export function renderHooks({ nodePath, guardPath }) {
  const cmd = event => ({ type: 'command', command: `n=${sq(nodePath)}; [ -x "$n" ] || n=node; "$n" ${sq(guardPath)} ${event}` })
  return JSON.stringify({
    hooks: {
      PreToolUse: [
        { matcher: 'Bash', hooks: [cmd('pre-bash')] },
        { matcher: 'Write|Edit|MultiEdit', hooks: [cmd('pre-write')] },
        { matcher: 'Agent|Task', hooks: [cmd('pre-agent')] },
        // big pictures in helper agents (hooks/lib/image-gate.mjs)
        { matcher: 'Read', hooks: [cmd('pre-read')] },
      ],
      // the helper agents' context cap: a handoff at 150k, compaction at 200k (hooks/lib/agent-context.mjs)
      PostToolUse: [{ matcher: '*', hooks: [cmd('post-tool')] }],
      SessionStart: [{ hooks: [cmd('session-start')] }],
      // capture: logs the owner's prompt and closes the open requirement card (hooks/lib/capture.mjs)
      UserPromptSubmit: [{ hooks: [cmd('prompt')] }],
      // the flow: which agent ran a step, and whether a step is left (hooks/lib/flow-hooks.mjs)
      SubagentStop: [{ hooks: [cmd('agent-stop')] }],
      Stop: [{ hooks: [cmd('stop')] }],
    },
  }, null, 2) + '\n'
}

function dq(s) {
  return `"${String(s).replace(/["\\$`]/g, c => `\\${c}`)}"`
}

// The lines that change state on camera and must not come back with the up arrow (config guard.noRecall).
export const NO_RECALL = ['yt marker*', 'yt hook pick*', 'yt scout verdict*', 'just verdict*', 'yt rec stop*', 'yt rec start*', 'yt obs setup*', 'yt storyboard approve*']

// A config glob as a zsh pattern: * stays a wildcard, every other special character is literal.
const zshPattern = p => String(p).replace(/[\\ ()|<>~#^?[\]"'$`;&!]/g, c => `\\${c}`)

export function profileBlock({ repoRoot, noRecall = NO_RECALL }) {
  const bin = `${repoRoot}/bin`
  return [
    BLOCK_START,
    `export PATH=${dq(bin).slice(0, -1)}:$PATH"`,
    '# oh-my-zsh\'s yarn plugin aliases yt to "yarn test"; the yt command needs the name',
    'unalias yt 2>/dev/null',
    '# on-camera state changes never come back with the up arrow: zsh drops a line this hook refuses',
    '# from recall once the next line runs (HISTORY_IGNORE would only keep it out of the history file)',
    'if [ -n "$ZSH_VERSION" ]; then',
    `  _yt_no_recall() { [[ \${1%%$'\\n'} == (${noRecall.map(zshPattern).join('|')}) ]] && return 1; return 0 }`,
    '  autoload -Uz add-zsh-hook && add-zsh-hook zshaddhistory _yt_no_recall',
    'fi',
    BLOCK_END,
    '',
  ].join('\n')
}

export function applyProfileBlock(existing, block) {
  const start = existing.indexOf(BLOCK_START)
  // the end marker that closes this block; a stray one above the start doesn't count
  const end = start >= 0 ? existing.indexOf(BLOCK_END, start) : -1
  if (start >= 0 && end > start) {
    let after = end + BLOCK_END.length
    if (existing[after] === '\n') after++
    return existing.slice(0, start) + block + existing.slice(after)
  }
  if (existing === '') return block
  const sepr = existing.endsWith('\n') ? '\n' : '\n\n'
  return existing + sepr + block
}

// npm ci runs in the foundation root; the scout keeps its own packages.
export function npmInstalls() {
  return [
    { label: 'install npm packages', args: ['ci', '--silent'] },
    { label: 'install the scout npm packages', args: ['ci', '--silent', '--prefix', 'scout'] },
    { label: 'install the motion npm packages (HyperFrames)', args: ['ci', '--silent', '--ignore-scripts', '--prefix', 'tools/motion'] },
  ]
}

// What install does with the shell profile block. Without a terminal it cannot
// ask, so it applies only with --yes and otherwise says why it did nothing.
export function profileAction({ changed, tty, yes, noProfile }) {
  if (!changed) return 'unchanged'
  if (noProfile) return 'skip'
  if (yes) return 'apply'
  return tty ? 'ask' : 'no-terminal'
}
