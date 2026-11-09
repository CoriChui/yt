import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderManifest, renderHooks, profileBlock, applyProfileBlock, BLOCK_START, BLOCK_END, npmInstalls, profileAction } from '../lib/render.mjs'

test('manifest names the plugin yt', () => {
  const m = JSON.parse(renderManifest({ version: '0.1.0' }))
  assert.equal(m.name, 'yt')
  assert.equal(m.version, '0.1.0')
})

test('hooks file uses absolute paths and the three events', () => {
  const h = JSON.parse(renderHooks({ nodePath: '/opt/node/bin/node', guardPath: '/a b/hooks/guard.mjs' })).hooks
  assert.deepEqual(Object.keys(h).sort(), ['PreToolUse', 'SessionStart'])
  const bash = h.PreToolUse.find(x => x.matcher === 'Bash').hooks[0]
  assert.equal(bash.type, 'command')
  assert.equal(bash.command, "'/opt/node/bin/node' '/a b/hooks/guard.mjs' pre-bash")
  assert.equal(h.PreToolUse.find(x => x.matcher === 'Write|Edit|MultiEdit').hooks[0].command.endsWith(' pre-write'), true)
  assert.match(h.SessionStart[0].hooks[0].command, / session-start$/)
})

const block = profileBlock({ repoRoot: '/r/video-editing', pluginDirsEnv: 'X_PLUGIN_DIRS' })

test('profile block sets PATH, the plugin dir and history ignore', () => {
  assert.ok(block.startsWith(BLOCK_START) && block.trimEnd().endsWith(BLOCK_END))
  assert.match(block, /export PATH="\/r\/video-editing\/bin:\$PATH"/)
  assert.match(block, /export X_PLUGIN_DIRS="\/r\/video-editing"/)
  assert.match(block, /HISTORY_IGNORE=.*yt marker\*/)
})

test('profile block removes a shell alias named yt (oh-my-zsh yarn plugin)', () => {
  assert.match(block, /^unalias yt 2>\/dev\/null$/m)
})

test('applyProfileBlock appends once', () => {
  const out = applyProfileBlock('alias ll="ls -l"\n', block)
  assert.equal(out, `alias ll="ls -l"\n\n${block}`)
})

test('applyProfileBlock replaces an old block and keeps other lines', () => {
  const old = `a\n${BLOCK_START}\nold stuff\n${BLOCK_END}\nb\n`
  assert.equal(applyProfileBlock(old, block), `a\n${block}b\n`)
})

test('a second apply changes nothing', () => {
  const once = applyProfileBlock('x\n', block)
  assert.equal(applyProfileBlock(once, block), once)
})

test('profile block quotes a repo path with spaces and dollar signs', () => {
  const b = profileBlock({ repoRoot: '/My Drive/$yt', pluginDirsEnv: 'X' })
  assert.match(b, /export X="\/My Drive\/\\\$yt"/)
})

test('npm installs cover the foundation, the scout and the motion engine (no install scripts there)', () => {
  assert.deepEqual(npmInstalls(), [
    { label: 'install npm packages', args: ['ci', '--silent'] },
    { label: 'install the scout npm packages', args: ['ci', '--silent', '--prefix', 'scout'] },
    { label: 'install the motion npm packages (Remotion)', args: ['ci', '--silent', '--ignore-scripts', '--prefix', 'tools/motion'] },
  ])
})

test('profileAction: --yes applies without a terminal, no terminal and no flag says why', () => {
  assert.equal(profileAction({ changed: false, tty: false, yes: false, noProfile: false }), 'unchanged')
  assert.equal(profileAction({ changed: true, tty: false, yes: false, noProfile: true }), 'skip')
  assert.equal(profileAction({ changed: true, tty: false, yes: true, noProfile: false }), 'apply')
  assert.equal(profileAction({ changed: true, tty: true, yes: false, noProfile: false }), 'ask')
  assert.equal(profileAction({ changed: true, tty: false, yes: false, noProfile: false }), 'no-terminal')
})
