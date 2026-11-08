// Ways an agent could get past the guards by accident, from the whole-branch review.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { decidePreBash, decidePreWrite, addedLines, commitSpecs } from '../lib/decide.mjs'
import { loadConfig } from '../../tools/core/lib/project.mjs'
import { runtimeName } from '../../tools/core/lib/foundation.mjs'

const { config: defaults } = loadConfig(null)
const root = '/v/my-video'
function ctx(over = {}) {
  return { kind: 'video', root, cwd: root, config: { ...defaults, slug: 'my-video', title: 'My video', pitch: { id: 'abcdef12' } }, configErrors: [], recording: false, ...over }
}
const deny = (cmd, c = ctx()) => assert.equal(decidePreBash(cmd, c, { diff: '' }).decision, 'deny', cmd)
const allow = (cmd, c = ctx()) => assert.equal(decidePreBash(cmd, c, { diff: '' }).decision, 'allow', cmd)
const ask = (cmd, c = ctx()) => assert.equal(decidePreBash(cmd, c, { diff: '' }).decision, 'ask', cmd)

test('deleting a folder that holds raw is denied', () => {
  for (const cmd of ['rm -rf .', 'rm -rf /v/my-video', 'rm -rf ../my-video', 'rm -rf *', 'rm -r r*', 'rmdir raw', 'git clean -fdx', 'git clean -fdX .']) deny(cmd)
})

test('a glob that cannot match raw is allowed', () => {
  allow('rm *.txt')
  allow('rm -rf build/*')
  allow('git clean -fdx build')
})

test('raw folders match case-insensitively on macOS', { skip: process.platform !== 'darwin' }, () => {
  deny('rm RAW/a.mp4')
  deny('rm -rf Raw')
  deny('cd RAW && rm a.mp4')
  assert.equal(decidePreWrite('RAW/a.mp4', ctx()).decision, 'deny')
})

test('wrappers and absolute paths do not hide rm', () => {
  for (const cmd of ['/bin/rm raw/a', 'sudo rm raw/a', 'env rm raw/a', 'env FOO=1 rm raw/a', 'FOO=1 rm raw/a', 'command rm raw/a',
    'nice -n 5 rm raw/a', 'nohup rm raw/a', 'time rm raw/a', 'xargs rm raw/a', 'find . | xargs -0 rm -f raw/a']) deny(cmd)
})

test('sh -c and bash -c are read too', () => {
  deny('sh -c "rm raw/a"')
  deny("bash -lc 'cd raw && rm a'")
  deny('zsh -c "git clean -fdx"')
})

test('single & and subshells split commands', () => {
  deny('true & rm raw/a')
  deny('(cd raw && rm a)')
  deny('pushd raw && rm a')
})

test('other ways to overwrite or delete raw files are denied', () => {
  for (const cmd of ['echo x >| raw/a', 'echo x &> raw/a', 'cp x raw/a', 'cp -t raw x', 'tee raw/a', 'dd if=/dev/zero of=raw/a', 'ln -sf x raw/a',
    'rsync -a --delete empty/ raw/', 'sed -i "" s/a/b/ raw/a', 'find raw -delete', 'find . -name "*.mp4" -delete', 'find raw -exec rm {} +',
    'git rm -r raw', 'shred raw/a', 'truncate -s 0 raw/a']) deny(cmd)
})

test('reading raw stays allowed', () => {
  for (const cmd of ['ls raw', 'cp raw/a /tmp/a', 'ffprobe raw/a.mp4', 'find raw -name "*.mp4"', 'cat raw/a > notes.txt']) allow(cmd)
})

test('git push asks however git is called', () => {
  for (const cmd of ['git -C . push', 'git -c x=y push', 'git --no-pager push', 'env git push', 'command git push', '/usr/bin/git push',
    'GIT_TRACE=1 git push', 'true & git push', '(git push)', 'sh -c "git push"']) ask(cmd)
})

test('commit specs: -a, --all, -am and pathspecs read the working tree, -C and cd pick the folder', () => {
  assert.deepEqual(commitSpecs('git commit -m x', root), [{ dir: root, all: false, paths: [] }])
  assert.deepEqual(commitSpecs('git commit -am x', root), [{ dir: root, all: true, paths: [] }])
  assert.deepEqual(commitSpecs('git commit -a -m x', root), [{ dir: root, all: true, paths: [] }])
  assert.deepEqual(commitSpecs('git commit --all -m x', root), [{ dir: root, all: true, paths: [] }])
  assert.deepEqual(commitSpecs('git commit a.md -m x', root), [{ dir: root, all: false, paths: ['a.md'] }])
  assert.deepEqual(commitSpecs('git commit -m x -- a.md', root), [{ dir: root, all: false, paths: ['a.md'] }])
  assert.deepEqual(commitSpecs('git -C /other commit -m x', root), [{ dir: '/other', all: false, paths: [] }])
  assert.deepEqual(commitSpecs('cd /other && git commit -m x', root), [{ dir: '/other', all: false, paths: [] }])
  assert.deepEqual(commitSpecs('git --no-pager --git-dir=.git commit -m x', root), [{ dir: root, all: false, paths: [] }])
  assert.deepEqual(commitSpecs('env git commit -F msg.txt', root), [{ dir: root, all: false, paths: [] }])
  assert.deepEqual(commitSpecs('sh -c "git commit -m x"', root), [{ dir: root, all: false, paths: [] }])
  assert.deepEqual(commitSpecs('git status', root), [])
})

test('the commit check reads the diff for the spec the command implies', () => {
  const word = runtimeName()
  const seen = []
  const getDiff = spec => { seen.push(spec); return { diff: `+++ b/a.md\n@@ -0,0 +1 @@\n+by ${word}\n`, names: ['a.md'] } }
  assert.equal(decidePreBash('git commit -am x', ctx(), getDiff).decision, 'deny')
  assert.deepEqual(seen, [{ dir: root, all: true, paths: [] }])
})

test('a commit whose diff cannot be read is denied with the reason', () => {
  const r = decidePreBash('git commit -m x', ctx(), () => { throw new Error('ENOBUFS') })
  assert.equal(r.decision, 'deny')
  assert.match(r.reason, /ENOBUFS/)
})

test('a committed file name with the runtime word is denied', () => {
  const name = `${runtimeName().toUpperCase()}.md`
  const r = decidePreBash('git commit -m x', ctx(), { diff: '', names: [name] })
  assert.equal(r.decision, 'deny')
  assert.match(r.reason, new RegExp(name.replace('.', '\\.')))
})

test('em-dashes are caught in json, yaml and txt lines, not in code', () => {
  for (const file of ['video.json', 'a.yaml', 'b.yml', 'c.txt', 'd.md']) {
    const r = decidePreBash('git commit -m x', ctx(), { diff: `+++ b/${file}\n@@ -0,0 +1 @@\n+a — b\n` })
    assert.equal(r.decision, 'deny', file)
  }
  assert.equal(decidePreBash('git commit -m x', ctx(), { diff: '+++ b/a.mjs\n@@ -0,0 +1 @@\n+// a — b\n' }).decision, 'allow')
})

test('addedLines keeps an added line that starts with ++', () => {
  const diff = '+++ b/a.md\n@@ -0,0 +1,2 @@\n+++ looks like a header\n+second\n'
  assert.deepEqual(addedLines(diff).map(a => a.text), ['++ looks like a header', 'second'])
})
