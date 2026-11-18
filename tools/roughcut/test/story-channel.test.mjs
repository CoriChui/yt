// The story channel switches off the checks that only make sense for a video about building something.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { loadConfig } from '../../core/lib/project.mjs'
import { listConfig } from '../../core/lib/short.mjs'
import { analyzeStory, storyOptions } from '../lib/story.mjs'

const CUT = {
  name: 'Inline',
  media: {},
  beats: [
    { scene: 'S01', label: 'Opening', placeholder: 6, shows: 'person', goal: true, peak: 'reveal', voice: 'A man walks in.' },
    { scene: 'S01', label: 'Setup', placeholder: 8, shows: 'explain', voice: 'Nobody knew.' },
    { scene: 'S02', label: 'Result', placeholder: 5, shows: 'process', voice: 'It ended.' },
  ],
}
const OFF = ['artifact-share', 'artifact-first', 'promise-first', 'built-first', 'artifact-last', 'ends-on-artifact']

function video(channel) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-story-channel-'))
  fs.writeFileSync(path.join(dir, 'video.json'), JSON.stringify({ slug: 'sc', title: 'SC', pitch: { id: 'p' }, ...(channel ? { channel } : {}), paths: { outputBase: path.join(dir, 'out') } }))
  return dir
}

test('story channel: no artifact beats, none of the build-only findings', () => {
  const dir = video('story')
  try {
    const { config } = loadConfig(dir)
    const rules = analyzeStory(CUT, storyOptions(config)).findings.map((f) => f.rule)
    for (const r of OFF) assert.ok(!rules.includes(r), `${r} must be off, got ${rules}`)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

const LATE = {
  ...CUT,
  beats: [
    { scene: 'S01', label: 'Opening', placeholder: 14, shows: 'person', goal: true, peak: 'reveal', voice: 'A man walks in.' },
    { scene: 'S01', label: 'Setup', placeholder: 8, shows: 'explain', voice: 'Nobody knew.' },
    { scene: 'S02', label: 'Result', placeholder: 5, shows: 'artifact', voice: 'It ended.' },
  ],
}

test('story channel: a late artifact beat raises no promise-first or artifact-first', () => {
  const dir = video('story')
  try {
    const { config } = loadConfig(dir)
    const rules = analyzeStory(LATE, storyOptions(config)).findings.map((f) => f.rule)
    assert.ok(!rules.includes('promise-first') && !rules.includes('artifact-first'), String(rules))
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('agent-devlog keeps promise-first on a late artifact beat', () => {
  const dir = video(null)
  try {
    const { config } = loadConfig(dir)
    const rules = analyzeStory(LATE, storyOptions(config)).findings.map((f) => f.rule)
    assert.ok(rules.includes('promise-first') || rules.includes('artifact-first'), String(rules))
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('story channel: a Short does not need to end on the artifact either', () => {
  const dir = video('story')
  try {
    const { config } = loadConfig(dir)
    const file = path.join(dir, 'shorts', 'one', 'cut.json')
    const sc = listConfig(config, { root: dir, file })
    const rules = analyzeStory(CUT, storyOptions(sc)).findings.map((f) => f.rule)
    for (const r of OFF) assert.ok(!rules.includes(r), `${r} must be off, got ${rules}`)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('story channel: hook families and generic title words are empty', () => {
  const dir = video('story')
  try {
    const { config } = loadConfig(dir)
    assert.deepEqual(config.hook.families, {})
    assert.deepEqual(config.packaging.candidates.genericWords, [])
    assert.deepEqual(config.packaging.candidates.capsAllow, [])
    assert.equal(config.story.thresholds.artifactFirstBy, null)
    assert.equal(config.shorts.story.thresholds.artifactFirstBy, null)
    assert.equal(config.shorts.story.thresholds.endOnArtifact, false)
    assert.equal(config.story.thresholds.endOnArtifact, false)
    assert.match(config.story.why.artifactShareWarn, /story channel: build-video evidence, not yet researched for this channel \(spec 2026-11-18\)/)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('agent-devlog still gets the artifact-share error on the same cut', () => {
  const dir = video(null)
  try {
    const { config } = loadConfig(dir)
    const f = analyzeStory(CUT, storyOptions(config)).findings.find((x) => x.rule === 'artifact-share')
    assert.equal(f?.level, 'error')
    assert.ok(config.hook.families.mystery)
    assert.ok(analyzeStory(CUT, storyOptions(config)).findings.some((x) => x.rule === 'artifact-last'))
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
