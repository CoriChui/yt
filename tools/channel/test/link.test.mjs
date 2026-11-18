// yt channel link: plans and applies the one channel-rules import line. Temp folders only.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { rtPaths } from '../../core/lib/foundation.mjs'
import { planLink, applyLink } from '../lib/link.mjs'
import { runChannel } from '../channel.mjs'

const NAME = rtPaths().instructionsFileName

function foundation() {
  const r = mkdtempSync(join(tmpdir(), 'yt-link-f-'))
  for (const id of ['agent-devlog', 'story']) {
    mkdirSync(join(r, 'channels', id), { recursive: true })
    writeFileSync(join(r, 'channels', id, 'config.json'), '{}')
  }
  return r
}
function video(channel, text, { json = true } = {}) {
  const d = mkdtempSync(join(tmpdir(), 'yt-link-v-'))
  if (json) writeFileSync(join(d, 'video.json'), JSON.stringify({ slug: 'v', ...(channel ? { channel } : {}) }))
  if (text !== null) writeFileSync(join(d, NAME), text)
  return d
}
const F = '/found'
const old = `@${F}/AGENTS.md\n@AGENTS.md\n`

test('planLink adds the import after the foundation line, for the video channel, default when none', () => {
  const fr = foundation()
  const a = video('story', `@${fr}/AGENTS.md\n@AGENTS.md\n`)
  const b = video(null, `@${fr}/AGENTS.md\n@AGENTS.md\n`)
  const plan = planLink([a, b], { foundationRoot: fr })
  assert.deepEqual(plan.map(p => [p.dir, p.file, p.add]), [
    [a, join(a, NAME), `@${fr}/channels/story/rules.md`],
    [b, join(b, NAME), `@${fr}/channels/agent-devlog/rules.md`],
  ])
})

test('planLink skips a folder that already has the import', () => {
  const fr = foundation()
  const a = video('story', `@${fr}/AGENTS.md\n@${fr}/channels/story/rules.md\n@AGENTS.md\n`)
  assert.deepEqual(planLink([a], { foundationRoot: fr }), [])
})

test('an unknown channel is an error naming the folder; missing files are reported and skipped', () => {
  const fr = foundation()
  const bad = video('nope', old)
  assert.throws(() => planLink([bad], { foundationRoot: fr }), (e) => e.message.includes(bad) && e.message.includes('nope'))
  const noFile = video('story', null)
  const noJson = video(null, old, { json: false })
  const skipped = []
  assert.deepEqual(planLink([noFile, noJson], { foundationRoot: fr, skip: (d, why) => skipped.push([d, why]) }), [])
  assert.equal(skipped.length, 2)
  assert.equal(skipped[0][0], noFile)
  assert.equal(skipped[1][0], noJson)
})

test('applyLink changes only by inserting one line, keeping every other byte and the trailing newline', () => {
  const fr = foundation()
  for (const tail of ['\n', '', '\n\n']) {
    const text = `# note\n@${fr}/AGENTS.md\n@AGENTS.md\nextra  line${tail}`
    const d = video('story', text)
    applyLink(planLink([d], { foundationRoot: fr }))
    assert.equal(readFileSync(join(d, NAME), 'utf8'), `# note\n@${fr}/AGENTS.md\n@${fr}/channels/story/rules.md\n@AGENTS.md\nextra  line${tail}`)
    assert.deepEqual(planLink([d], { foundationRoot: fr }), [])
  }
})

test('runChannel link without --apply prints the plan and writes nothing; --apply writes', () => {
  const fr = foundation()
  const d = video('story', `@${fr}/AGENTS.md\n@AGENTS.md\n`)
  let out = '', err = ''
  const io = { foundationRoot: fr, out: s => { out += s + '\n' }, err: s => { err += s + '\n' } }
  assert.equal(runChannel(['link', d], io), 0)
  assert.match(out, /channels\/story\/rules\.md/)
  assert.equal(readFileSync(join(d, NAME), 'utf8'), `@${fr}/AGENTS.md\n@AGENTS.md\n`)
  assert.equal(runChannel(['link', '--apply', d], io), 0)
  assert.match(readFileSync(join(d, NAME), 'utf8'), /channels\/story\/rules\.md\n@AGENTS\.md\n$/)
  assert.equal(runChannel(['link', '--apply', video('nope', old)], io), 1)
  assert.match(err, /nope/)
  assert.equal(runChannel(['link'], io), 1)
})

test('runChannel link exits 1 and says why when every folder is skipped', () => {
  const fr = foundation()
  const d = video(null, `@/elsewhere/AGENTS.md\n@AGENTS.md\n`)
  const out = [], err = []
  const code = runChannel(['link', d], { foundationRoot: fr, cwd: d, env: {}, out: (s) => out.push(s), err: (s) => err.push(s) })
  assert.equal(code, 1)
  assert.ok(err.some((l) => l.includes(`none found under ${fr}`)), err.join('\n'))
  assert.equal(out.includes('nothing to link'), false)
})

test('runChannel link still exits 0 with nothing to link when every folder already has the import', () => {
  const fr = foundation()
  const d = video(null, `@${fr}/AGENTS.md\n@${fr}/channels/agent-devlog/rules.md\n@AGENTS.md\n`)
  const out = []
  assert.equal(runChannel(['link', d], { foundationRoot: fr, cwd: d, env: {}, out: (s) => out.push(s), err: () => {} }), 0)
  assert.deepEqual(out, ['nothing to link'])
})

// A channel with a voice.md also gets its import, under the rules line.
function foundationWithVoice() {
  const r = foundation()
  writeFileSync(join(r, 'channels', 'agent-devlog', 'voice.md'), '# voice\n')
  return r
}

test('planLink adds both lines when a channel has a voice.md and neither import is there', () => {
  const fr = foundationWithVoice()
  const a = video(null, `@${fr}/AGENTS.md\n@AGENTS.md\n`)
  const [p] = planLink([a], { foundationRoot: fr })
  assert.equal(p.add, `@${fr}/channels/agent-devlog/rules.md\n@${fr}/channels/agent-devlog/voice.md`)
  assert.equal(p.after, 0)
  applyLink([p])
  assert.equal(readFileSync(join(a, NAME), 'utf8'), `@${fr}/AGENTS.md\n@${fr}/channels/agent-devlog/rules.md\n@${fr}/channels/agent-devlog/voice.md\n@AGENTS.md\n`)
  assert.deepEqual(planLink([a], { foundationRoot: fr }), [])
})

test('planLink adds only the voice line when the rules import is already there', () => {
  const fr = foundationWithVoice()
  const a = video(null, `@${fr}/AGENTS.md\n@${fr}/channels/agent-devlog/rules.md\n@AGENTS.md\n`)
  const [p] = planLink([a], { foundationRoot: fr })
  assert.equal(p.add, `@${fr}/channels/agent-devlog/voice.md`)
  assert.equal(p.after, 1)
  applyLink([p])
  assert.equal(readFileSync(join(a, NAME), 'utf8'), `@${fr}/AGENTS.md\n@${fr}/channels/agent-devlog/rules.md\n@${fr}/channels/agent-devlog/voice.md\n@AGENTS.md\n`)
})

test('the story channel has no voice.md, so nothing about voice is planned for it', () => {
  const fr = foundationWithVoice()
  const a = video('story', `@${fr}/AGENTS.md\n@${fr}/channels/story/rules.md\n@AGENTS.md\n`)
  assert.deepEqual(planLink([a], { foundationRoot: fr }), [])
})
