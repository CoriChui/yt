// Commands, skills, templates and docs say `yt channel path <key>` (or "the channel's folder"), never the old
// single-channel folders. Only the migration code, which has to name them, and the test that asserts the old
// profile file is gone, may. The patterns are built from pieces so this file does not match itself.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'

const OLD = [['scout', 'config', 'channel.md'], ['Movies', 'yt', 'ideas'], ['Movies', 'yt', 'brand']].map(p => p.join('/'))
const FOLDERS = ['commands', 'skills', 'templates', 'hooks', 'docs', 'scout/docs', 'tools']
const ALLOWED = ['tools/channel', 'tools/yt/test/rules-split.test.mjs', 'tools/yt/test/channel-paths-prose.test.mjs']

test('the old single-channel paths are named nowhere outside the migration code', () => {
  const args = ['grep', '-n', ...OLD.flatMap(p => ['-e', p]), '--', ...FOLDERS, ...ALLOWED.map(a => `:(exclude)${a}`)]
  const r = spawnSync('git', args, { cwd: FOUNDATION_ROOT, encoding: 'utf8' })
  assert.ok(r.status === 0 || r.status === 1, r.stderr)
  assert.equal(r.stdout.trim(), '', 'old paths still named:\n' + r.stdout)
})
