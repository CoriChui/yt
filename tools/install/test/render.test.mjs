import { test } from 'node:test'
import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { renderManifest, renderHooks, profileBlock, applyProfileBlock, BLOCK_START, BLOCK_END, npmInstalls, profileAction, renderMarketplace, mergeUserSettings, MARKETPLACE_NAME, PLUGIN_KEY } from '../lib/render.mjs'

test('manifest names the plugin yt', () => {
  const m = JSON.parse(renderManifest({ version: '0.1.0' }))
  assert.equal(m.name, 'yt')
  assert.equal(m.version, '0.1.0')
})

test('hooks file uses absolute paths and every event', () => {
  const h = JSON.parse(renderHooks({ nodePath: '/opt/node/bin/node', guardPath: '/a b/hooks/guard.mjs' })).hooks
  assert.deepEqual(Object.keys(h).sort(), ['PostToolUse', 'PreToolUse', 'SessionStart', 'Stop', 'SubagentStop', 'UserPromptSubmit'])
  const bash = h.PreToolUse.find(x => x.matcher === 'Bash').hooks[0]
  assert.equal(bash.type, 'command')
  assert.equal(bash.command, `n='/opt/node/bin/node'; [ -x "$n" ] || n=node; "$n" '/a b/hooks/guard.mjs' pre-bash`)
  assert.equal(h.PreToolUse.find(x => x.matcher === 'Write|Edit|MultiEdit').hooks[0].command.endsWith(' pre-write'), true)
  assert.match(h.PreToolUse.find(x => x.matcher === 'Agent|Task').hooks[0].command, / pre-agent$/)
  assert.match(h.SubagentStop[0].hooks[0].command, / agent-stop$/)
  assert.match(h.PreToolUse.find(x => x.matcher === 'Read').hooks[0].command, / pre-read$/)
  assert.equal(h.PostToolUse[0].matcher, '*')
  assert.match(h.PostToolUse[0].hooks[0].command, / post-tool$/)
  assert.match(h.Stop[0].hooks[0].command, / stop$/)
  assert.match(h.SessionStart[0].hooks[0].command, / session-start$/)
  // the prompt event takes no matcher; its input carries the owner's words in prompt
  assert.equal(h.UserPromptSubmit[0].matcher, undefined)
  assert.equal(h.UserPromptSubmit[0].hooks[0].command, `n='/opt/node/bin/node'; [ -x "$n" ] || n=node; "$n" '/a b/hooks/guard.mjs' prompt`)
})

const block = profileBlock({ repoRoot: '/r/video-editing' })

test('profile block sets PATH and no longer exports the plugin-dir variable', () => {
  assert.ok(block.startsWith(BLOCK_START) && block.trimEnd().endsWith(BLOCK_END))
  assert.match(block, /export PATH="\/r\/video-editing\/bin:\$PATH"/)
  assert.doesNotMatch(block, /X_PLUGIN_DIRS/)
  assert.doesNotMatch(block, /HISTORY_IGNORE=/, 'HISTORY_IGNORE only filters the history file; the recall guard is a zshaddhistory hook')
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
  const b = profileBlock({ repoRoot: '/My Drive/$yt' })
  const r = spawnSync('zsh', ['-f', '-c', `${b}\nprint -r -- "\${path[1]}"`], { encoding: 'utf8' })
  assert.equal(r.stdout.trim(), '/My Drive/$yt/bin')
})

// the block run for real in a bare zsh (-f: no user config)
const zsh = (script, env = {}) => spawnSync('zsh', ['-f', '-c', script], { encoding: 'utf8', env: { PATH: process.env.PATH, ...env } })
const recall = profileBlock({ repoRoot: '/r/video-editing', noRecall: ['yt marker*', 'yt hook pick*', 'just verdict*'] })

test('in zsh, an on-camera state change is kept out of recall and other lines are not', () => {
  const r = zsh(`${recall}
for l in 'yt marker first test' 'yt hook pick h2 --words "go"' 'just verdict 5a3c taken why' 'ls -la' 'yt marked' 'git status'; do
  _yt_no_recall "$l"$'\n'; print -r -- "$? $l"
done`)
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(r.stdout.trim().split('\n'), [
    '1 yt marker first test', '1 yt hook pick h2 --words "go"', '1 just verdict 5a3c taken why', '0 ls -la', '0 yt marked', '0 git status',
  ])
})

test('sourcing the block twice adds the hook once and leaves the plugin-dir variable alone', () => {
  const r = zsh(`${recall}\n${recall}\nprint -r -- \${#zshaddhistory_functions}; print -r -- "$X_PLUGIN_DIRS"`, { X_PLUGIN_DIRS: '/other/plugin' })
  assert.deepEqual(r.stdout.trim().split('\n'), ['1', '/other/plugin'])
})

test('a stray end marker above the block does not make a second block', () => {
  const stray = `${BLOCK_END}\nalias a=b\n${BLOCK_START}\nold\n${BLOCK_END}\n`
  const out = applyProfileBlock(stray, block)
  assert.equal(out.split(BLOCK_START).length - 1, 1)
  assert.ok(out.includes(block))
  assert.ok(out.startsWith(`${BLOCK_END}\nalias a=b\n`), 'the stray line and the owner\'s lines stay')
})

test('the recall patterns come from config', async () => {
  const { loadConfig } = await import('../../core/lib/project.mjs')
  const { config } = loadConfig(null)
  for (const p of ['yt marker*', 'yt hook pick*', 'yt scout verdict*', 'just verdict*', 'yt rec stop*']) assert.ok(config.guard.noRecall.includes(p), p)
})

test('npm installs cover the foundation, the scout and the motion engine (no install scripts there)', () => {
  assert.deepEqual(npmInstalls(), [
    { label: 'install npm packages', args: ['ci', '--silent'] },
    { label: 'install the scout npm packages', args: ['ci', '--silent', '--prefix', 'scout'] },
    { label: 'install the motion npm packages (HyperFrames)', args: ['ci', '--silent', '--ignore-scripts', '--prefix', 'tools/motion'] },
  ])
})

test('profileAction: --yes applies without a terminal, no terminal and no flag says why', () => {
  assert.equal(profileAction({ changed: false, tty: false, yes: false, noProfile: false }), 'unchanged')
  assert.equal(profileAction({ changed: true, tty: false, yes: false, noProfile: true }), 'skip')
  assert.equal(profileAction({ changed: true, tty: false, yes: true, noProfile: false }), 'apply')
  assert.equal(profileAction({ changed: true, tty: true, yes: false, noProfile: false }), 'ask')
  assert.equal(profileAction({ changed: true, tty: false, yes: false, noProfile: false }), 'no-terminal')
})

test('marketplace file names one plugin, yt, from the repo root', () => {
  const m = JSON.parse(renderMarketplace())
  assert.equal(m.name, MARKETPLACE_NAME)
  assert.equal(m.owner.name, 'Agent Devlog')
  assert.deepEqual(m.plugins, [{ name: 'yt', source: './' }])
  assert.equal(PLUGIN_KEY, `yt@${MARKETPLACE_NAME}`)
})

test('mergeUserSettings adds exactly the two keys and keeps everything else', () => {
  const before = JSON.stringify({ model: 'x', enabledPlugins: { 'a@b': true }, extraKnownMarketplaces: { other: { source: { source: 'github', repo: 'o/r' } } }, hooks: { A: [] } }, null, 2) + '\n'
  const { text, changed } = mergeUserSettings(before, '/r/video-editing')
  assert.equal(changed, true)
  const o = JSON.parse(text)
  assert.equal(o.model, 'x')
  assert.deepEqual(o.hooks, { A: [] })
  assert.deepEqual(o.enabledPlugins, { 'a@b': true, [PLUGIN_KEY]: true })
  assert.deepEqual(o.extraKnownMarketplaces[MARKETPLACE_NAME], { source: { source: 'directory', path: '/r/video-editing' } })
  assert.deepEqual(o.extraKnownMarketplaces.other, { source: { source: 'github', repo: 'o/r' } })
  assert.ok(text.endsWith('}\n') && text.includes('\n  "model"'))
})

test('mergeUserSettings on a missing or empty file creates the two keys', () => {
  for (const before of [null, '', '  \n']) {
    const o = JSON.parse(mergeUserSettings(before, '/r').text)
    assert.deepEqual(Object.keys(o).sort(), ['enabledPlugins', 'extraKnownMarketplaces'])
  }
})

test('mergeUserSettings run twice changes nothing the second time', () => {
  const once = mergeUserSettings('{"a":1}', '/r').text
  const twice = mergeUserSettings(once, '/r')
  assert.equal(twice.changed, false)
  assert.equal(twice.text, once)
})

test('mergeUserSettings repairs a wrong path or a disabled flag, and refuses invalid JSON', () => {
  const stale = JSON.stringify({ extraKnownMarketplaces: { [MARKETPLACE_NAME]: { source: { source: 'directory', path: '/old' }, extra: 1 } }, enabledPlugins: { [PLUGIN_KEY]: false } })
  const { text, changed } = mergeUserSettings(stale, '/new')
  assert.equal(changed, true)
  const o = JSON.parse(text)
  assert.equal(o.extraKnownMarketplaces[MARKETPLACE_NAME].source.path, '/new')
  assert.equal(o.enabledPlugins[PLUGIN_KEY], true)
  assert.throws(() => mergeUserSettings('{oops', '/r'), /not valid JSON/)
  assert.throws(() => mergeUserSettings('[]', '/r'), /not a JSON object/)
})
