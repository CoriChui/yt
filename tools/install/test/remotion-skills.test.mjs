import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { loadConfig } from '../../core/lib/project.mjs'
import { ensureRemotionSkills } from '../lib/remotion-skills.mjs'

const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...a], { cwd, encoding: 'utf8' }).trim()

// a local stand-in for the upstream repo: two commits, the skills change between them
function upstream() {
  const dir = mkdtempSync(join(tmpdir(), 'yt-skills-up-'))
  git(dir, 'init', '-q')
  mkdirSync(join(dir, 'skills', 'remotion-a'), { recursive: true })
  writeFileSync(join(dir, 'skills', 'remotion-a', 'SKILL.md'), 'first\n')
  writeFileSync(join(dir, 'README.md'), 'r\n')
  git(dir, 'add', '.')
  git(dir, 'commit', '-q', '-m', 'one')
  const first = git(dir, 'rev-parse', 'HEAD')
  writeFileSync(join(dir, 'skills', 'remotion-a', 'SKILL.md'), 'second\n')
  git(dir, 'commit', '-q', '-am', 'two')
  return { dir, first }
}

test('the Remotion skills come from the pinned commit, not the newest one, and a second run does nothing', () => {
  const up = upstream()
  const dest = mkdtempSync(join(tmpdir(), 'yt-skills-dest-'))
  mkdirSync(join(dest, 'build'))
  writeFileSync(join(dest, 'build', 'SKILL.md'), 'ours\n')
  assert.match(ensureRemotionSkills({ repo: up.dir, commit: up.first, dest }), /installed 1 skill at [0-9a-f]{7}/)
  assert.equal(readFileSync(join(dest, 'remotion-a', 'SKILL.md'), 'utf8'), 'first\n')
  assert.equal(readFileSync(join(dest, 'build', 'SKILL.md'), 'utf8'), 'ours\n', 'our own skills are untouched')
  assert.match(ensureRemotionSkills({ repo: up.dir, commit: up.first, dest }), /already at/)
})

test('a commit that is not in the repo fails with the commit named, and leaves the skills as they were', () => {
  const up = upstream()
  const dest = mkdtempSync(join(tmpdir(), 'yt-skills-dest-'))
  assert.throws(() => ensureRemotionSkills({ repo: up.dir, commit: 'f'.repeat(40), dest }), /ffffffff/)
  assert.equal(existsSync(join(dest, 'remotion-a')), false)
})

test('the pinned repo and commit live in config', () => {
  const { config } = loadConfig(null)
  assert.equal(config.motion.skillsRepo, 'https://github.com/remotion-dev/skills.git')
  assert.equal(config.motion.skillsCommit, 'a2824c67f8b4585c294a8101db9f9f0ad3c643f8')
})
