import { test } from 'node:test'
import assert from 'node:assert/strict'
import { decidePreBash, decidePreWrite } from '../lib/decide.mjs'
import { loadConfig } from '../../tools/core/lib/project.mjs'
import { checkStrayOut, outputRefusal, strayOutDir } from '../../tools/core/lib/output-guard.mjs'

const { config: defaults } = loadConfig(null)
const root = '/v/my-video'
const cfg = (output) => ({ ...defaults, slug: 'my-video', title: 'My video', pitch: { id: 'abcdef12' }, paths: { ...defaults.paths, output } })
const ctx = (output = '/Movies/yt/my-video') => ({ kind: 'video', root, cwd: root, config: cfg(output), configErrors: [], recording: false })
const bash = (cmd, c = ctx()) => decidePreBash(cmd, c, { diff: '' })

test('a write under <video>/out is refused with the real output path', () => {
  const w = decidePreWrite('/v/my-video/out/draft.mp4', ctx(), {})
  assert.equal(w.decision, 'deny')
  assert.match(w.reason, /\/Movies\/yt\/my-video/)
  assert.equal(bash('ffmpeg -i a.mp4 out/draft.mp4').decision, 'deny')
  assert.equal(bash('echo x > out/log.txt').decision, 'deny')
  assert.match(bash('cp a.mp4 /v/my-video/out/').reason, /output folder is \/Movies\/yt\/my-video/)
})

test('the real output folder, reads and cleanup are allowed', () => {
  assert.equal(decidePreWrite('/Movies/yt/my-video/draft.mp4', ctx(), {}).decision, 'allow')
  assert.equal(bash('ffmpeg -i a.mp4 /Movies/yt/my-video/draft.mp4').decision, 'allow')
  assert.equal(bash('ls out').decision, 'allow')
  assert.equal(bash('rm -r out').decision, 'allow')
})

test('with output set to <video>/out itself, nothing is refused', () => {
  assert.equal(decidePreWrite('/v/my-video/out/draft.mp4', ctx('/v/my-video/out'), {}).decision, 'allow')
  assert.equal(strayOutDir(cfg('/v/my-video/out'), root), null)
})

test('doctor warns when a stray out exists next to a different output', () => {
  assert.equal(checkStrayOut(cfg('/Movies/yt/my-video'), root, () => true).level, 'warn')
  assert.equal(checkStrayOut(cfg('/Movies/yt/my-video'), root, () => false).level, 'ok')
  assert.equal(checkStrayOut(cfg('/v/my-video/out'), root, () => true).level, 'ok')
  assert.equal(outputRefusal('/v/my-video/outer/x', cfg('/x'), root), null)
})
