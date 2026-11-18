// Commands, skills, templates and docs say `yt channel path <key>` (or "the channel's folder"), never the old
// single-channel folders. Only the migration code, which has to name them, and the test that asserts the old
// profile file is gone, may. The patterns are built from pieces so this file does not match itself.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'

const OLD = [['scout', 'config', 'channel.md'], ['Movies', 'yt', 'ideas'], ['Movies', 'yt', 'brand'], ['config', 'channel.md']].map(p => p.join('/'))
const OLD_RE = ['config/(events|sources|channels|idea)\\.yaml']
const FOLDERS = ['commands', 'skills', 'templates', 'hooks', 'docs', 'scout/docs', 'tools']
const ALLOWED = ['tools/channel', 'tools/yt/test/rules-split.test.mjs', 'tools/yt/test/channel-paths-prose.test.mjs']

test('the old single-channel paths are named nowhere outside the migration code', () => {
  const args = ['grep', '-n', '-E', ...[...OLD, ...OLD_RE].flatMap(p => ['-e', p]), '--', ...FOLDERS, ...ALLOWED.map(a => `:(exclude)${a}`)]
  const r = spawnSync('git', args, { cwd: FOUNDATION_ROOT, encoding: 'utf8' })
  assert.ok(r.status === 0 || r.status === 1, r.stderr)
  assert.equal(r.stdout.trim(), '', 'old paths still named:\n' + r.stdout)
})

// Run directly, a scout recipe picks its channel from --channel or YT_CHANNEL only; `yt scout` adds the video folder's. The commands still name it.
test('every scout call in commands and skills names the channel', () => {
  const files = spawnSync('git', ['ls-files', 'commands', 'skills'], { cwd: FOUNDATION_ROOT, encoding: 'utf8' }).stdout.split('\n').filter(f => f.endsWith('.md'))
  assert.ok(files.length > 5)
  for (const f of files) {
    const text = readFileSync(join(FOUNDATION_ROOT, f), 'utf8')
    // the one sentence that explains the rule may show the bare form
    const calls = [...text.matchAll(/yt scout (?!--channel)(\S+)/g)].map(m => m[0]).filter(c => c !== 'yt scout <recipe>')
    assert.deepEqual(calls, [], `${f}: add --channel <id>`)
  }
})
