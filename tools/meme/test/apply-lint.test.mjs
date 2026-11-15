// yt meme apply lints cut.memes.json against the video folder, not the folder it was run from, so a relative voice.file
// still finds its clone sidecar and the clone-mark check stays on.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { loadConfig } from '../../core/lib/project.mjs'
import { applyLint } from '../meme.mjs'

test('applyLint resolves a relative voice.file against the video folder: an unmarked cloned beat is still caught', () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-meme-lint-')))
  fs.mkdirSync(path.join(root, 'audio'))
  fs.writeFileSync(path.join(root, 'audio', 'voice-clone.json'), JSON.stringify({ clone: true, mode: 'read', lines: [{ n: 1, beat: 1, label: 'Hook', line: 'It rings.' }] }))
  fs.writeFileSync(path.join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { output: path.join(root, 'out') }, voice: { file: 'audio/voice-clone.loud.wav' } }))
  const { config } = loadConfig(root)
  const raw = {
    name: 'Sample', media: { A: '/m/a.mp4' }, story: { artifact: 'a timer', use: 'it counts down', claim: 'it rings on time' },
    beats: [{ label: 'Hook', src: 'A', in: 0, dur: 6, shows: 'artifact', built: true, goal: true, peak: 'reveal', voice: 'It rings.' }],
  }
  assert.notEqual(process.cwd(), root)
  const { problems } = applyLint(raw, { config, root }, new Set())
  assert.equal(problems.filter((p) => /cloned voice/.test(p)).length, 1, problems.join('\n'))
})
