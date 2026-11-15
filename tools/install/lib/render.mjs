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

export function renderHooks({ nodePath, guardPath }) {
  const cmd = event => ({ type: 'command', command: `${sq(nodePath)} ${sq(guardPath)} ${event}` })
  return JSON.stringify({
    hooks: {
      PreToolUse: [
        { matcher: 'Bash', hooks: [cmd('pre-bash')] },
        { matcher: 'Write|Edit|MultiEdit', hooks: [cmd('pre-write')] },
      ],
      SessionStart: [{ hooks: [cmd('session-start')] }],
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

export function profileBlock({ repoRoot, pluginDirsEnv, noRecall = NO_RECALL }) {
  const bin = `${repoRoot}/bin`
  const root = dq(repoRoot)
  const v = pluginDirsEnv
  return [
    BLOCK_START,
    `export PATH=${dq(bin).slice(0, -1)}:$PATH"`,
    '# the foundation joins the plugin dirs once, after any that are already set',
    `case ":\${${v}:-}:" in *:${root}:*) ;; *) export ${v}="\${${v}:+\$${v}:}"${root} ;; esac`,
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
