// yt motion render refuses while OBS records (no heavy job on a recording machine); --keys renders nothing and stays allowed.
// The recording state is a fake state file in a temp video folder, never the real OBS.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'

const here = path.dirname(fileURLToPath(import.meta.url))
const MOTION = path.join(here, '..', 'motion.mjs')

function video(recording) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-motion-guard-')))
  const out = path.join(dir, 'out')
  fs.mkdirSync(path.join(out, 'state'), { recursive: true })
  if (recording) fs.writeFileSync(path.join(out, 'state', 'recording.json'), '{}')
  fs.writeFileSync(path.join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, paths: { output: out } }))
  fs.writeFileSync(path.join(dir, 'motion.json'), JSON.stringify({ shots: [{ name: 'a', composition: 'Card', props: { seconds: 2, title: 'Hi' } }] }))
  return { dir, out }
}
const motion = (dir, ...args) => spawnSync('node', [MOTION, 'render', path.join(dir, 'motion.json'), ...args], { cwd: dir, encoding: 'utf8' })

test('render refuses while OBS records, before any render output exists', () => {
  const { dir, out } = video(true)
  const r = motion(dir)
  assert.notEqual(r.status, 0)
  assert.match(r.stderr, /OBS is recording; this renders with Remotion and ffmpeg and would make the recording stutter\. Run it after yt rec stop\./)
  assert.equal(fs.existsSync(path.join(out, 'motion')), false)
})

test('--keys still works while OBS records', () => {
  const { dir } = video(true)
  const r = motion(dir, '--keys')
  assert.doesNotMatch(r.stderr, /OBS is recording/)
})

test('without a recording the guard does not fire', () => {
  const { dir } = video(false)
  const r = motion(dir, '--keys')
  assert.doesNotMatch(r.stderr, /OBS is recording/)
})
