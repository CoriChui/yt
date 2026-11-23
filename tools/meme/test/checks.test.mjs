import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'
import { loadConfig } from '../../core/lib/project.mjs'
import { readCut } from '../../roughcut/lib/cut.mjs'
import { analyzeStory } from '../../roughcut/lib/story.mjs'
import { honesty } from '../../roughcut/lib/honesty.mjs'
import { footageProblems } from '../../roughcut/lib/footage-dates.mjs'
import { memeBeats } from '../lib/beats.mjs'
import { insertMemes } from '../lib/insert.mjs'

const raw = JSON.parse(readFileSync(join(FOUNDATION_ROOT, 'sample', 'cut.json'), 'utf8'))
const { config } = loadConfig(null)
// the foundation's story numbers, not the default channel's shot-length checks
config.story = JSON.parse(readFileSync(join(FOUNDATION_ROOT, 'config', 'defaults.json'), 'utf8')).story
const noVoice = { ...config, voice: { ...config.voice, file: null } }
const bare = { ...raw, sfx: undefined }
const dir = '/out/memes'
const cand = { title: 't', url: 'https://example.com/x', durSec: 3, source: 'youtube' }
const base = { pick: 0, candidates: [cand], raw: null, section: null, struck: false, why: 'x', at: null }
const proposal = {
  memes: [
    { ...base, n: 1, kind: 'clip', name: 'Galaxy Brain', id: 'galaxy-brain', after: 2, file: `${dir}/galaxy-brain.mp4`, durSec: 3 },
    { ...base, n: 2, kind: 'sound', name: 'Boom', id: 'boom', after: 3, at: 1, file: `${dir}/boom.wav`, durSec: 1 },
  ],
}

// Runtime and pacing findings may change with a clip in; nothing else may.
const LENGTH_RULES = new Set(['runtime', 'pacing'])
const stable = (findings) => findings.filter((f) => !LENGTH_RULES.has(f.rule)).map((f) => `${f.rule}|${f.level}|${f.detail}`)

test('adding a clip and a sound changes only runtime and pacing findings, honesty and footage dates stay', () => {
  const beats = memeBeats(bare, readCut(bare, { config: noVoice }), { config: noVoice })
  const { cut } = insertMemes(bare, null, proposal, { memeDir: dir, videoDir: '/video', beats })
  assert.equal(cut.beats.length, bare.beats.length + 1)
  assert.equal(cut.sfx.length, 1)
  const before = analyzeStory(bare, { ...config.story })
  const after = analyzeStory(cut, { ...config.story })
  assert.deepEqual(stable(after.findings), stable(before.findings))
  assert.deepEqual(honesty(cut, { config }), honesty(bare, { config }))
  const dates = { }
  assert.deepEqual(footageProblems(cut, { config, dates }), footageProblems(bare, { config, dates }))
})
