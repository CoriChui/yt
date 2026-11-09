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

export function profileBlock({ repoRoot, pluginDirsEnv }) {
  const bin = `${repoRoot}/bin`
  return [
    BLOCK_START,
    `export PATH=${dq(bin).slice(0, -1)}:$PATH"`,
    `export ${pluginDirsEnv}=${dq(repoRoot)}`,
    '# oh-my-zsh\'s yarn plugin aliases yt to "yarn test"; the yt command needs the name',
    'unalias yt 2>/dev/null',
    '# keep on-camera state changes out of arrow-key recall (zsh)',
    'HISTORY_IGNORE="(${HISTORY_IGNORE:+$HISTORY_IGNORE|}yt marker*|yt * approve*)"',
    BLOCK_END,
    '',
  ].join('\n')
}

export function applyProfileBlock(existing, block) {
  const start = existing.indexOf(BLOCK_START)
  const end = existing.indexOf(BLOCK_END)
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
    { label: 'install the motion npm packages (Remotion)', args: ['ci', '--silent', '--ignore-scripts', '--prefix', 'tools/motion'] },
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
