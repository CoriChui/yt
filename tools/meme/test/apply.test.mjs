import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadConfig } from '../../core/lib/project.mjs'
import { readCut } from '../../roughcut/lib/cut.mjs'
import { coverage, decisionsFrom } from '../../roughcut/lib/coverage.mjs'
import { lint } from '../../roughcut/lib/lint.mjs'
import { memeBeats } from '../lib/beats.mjs'
import { applyMemes } from '../lib/apply.mjs'
import { pyArgs } from '../lib/py.mjs'
import { vaultIds } from '../lib/vault.mjs'

const { config } = loadConfig(null)
const noVoice = { ...config, voice: { ...config.voice, file: null } }
const RAW = {
  name: 'Apply test', fps: 30, width: 1920, height: 1080,
  media: { A: '/fixtures/a.mp4' },
  beats: [
    { label: 'One', src: 'A', in: 0, dur: 2, voice: 'It counts down.' },
    { label: 'Two', src: 'A', in: 2, dur: 2 },
  ],
}
const beats = memeBeats(RAW, readCut(RAW, { config: noVoice }), { config: noVoice })
const cand = (url) => ({ title: 't', url, durSec: 3, source: 'youtube' })

// A temp vault, the real vault.py, no network. Records every call.
function setup() {
  const base = mkdtempSync(join(tmpdir(), 'yt-apply-test-'))
  const vault = join(base, 'vault')
  const memeDir = join(base, 'memes')
  mkdirSync(memeDir)
  const cfg = { ...config, memes: { ...config.memes, vault } }
  const calls = []
  const run = (sub, args) => {
    calls.push([sub, ...args])
    const { cmd, argv, env } = pyArgs(sub, args, { config: cfg })
    const r = spawnSync(cmd, argv, { env, encoding: 'utf8' })
    return { status: r.status ?? 1, stdout: r.stdout, stderr: r.stderr }
  }
  const make = (n, name, over = {}) => {
    const file = join(memeDir, `${name}.mp4`)
    const raw = join(base, `${name}-raw.mp4`)
    writeFileSync(file, 'x')
    writeFileSync(raw, 'x')
    return {
      n, kind: 'clip', name, id: name, after: 1, at: null, why: 'w', pick: 0, candidates: [cand(`https://example.com/${name}`)],
      file, raw, section: null, durSec: 3, struck: false, ...over,
    }
  }
  return { vault, memeDir, run, calls, make, base }
}
const opts = (o, over = {}) => ({ memeDir: o.memeDir, run: o.run, slug: 'my-video', beats, videoDir: '/video', ...over })

test('apply adds each meme to the vault and writes its real id into the cut', () => {
  const o = setup()
  const first = o.make(1, 'galaxy-brain', { name: 'Galaxy Brain', after: 2 })
  const second = o.make(2, 'galaxy-brain-b', { name: 'Galaxy Brain', file: first.file, candidates: [cand('https://example.com/other')], after: 1 })
  const r = applyMemes({ memes: [first, second] }, RAW, null, opts(o))
  assert.deepEqual(r.dropped, [])
  assert.deepEqual(r.ids, { 1: 'galaxy-brain', 2: 'galaxy-brain-2' })
  assert.deepEqual(r.proposal.memes.map((m) => m.vaultId), ['galaxy-brain', 'galaxy-brain-2'])
  assert.deepEqual(r.cut.beats.filter((b) => b.meme).map((b) => b.meme), ['galaxy-brain-2', 'galaxy-brain'])
  assert.deepEqual(vaultIds(o.vault), new Set(['galaxy-brain', 'galaxy-brain-2']))
  const add = o.calls.find((c) => c[1] === 'add')
  const entry = JSON.parse(add[add.indexOf('--entry') + 1])
  assert.deepEqual(entry, {
    name: 'Galaxy Brain', aliases: [], kind: 'clip', source_url: 'https://example.com/galaxy-brain',
    source_query: 'Galaxy Brain', situations: [], emotions: [], tags: [],
  })
  const addTwo = o.calls.filter((c) => c[1] === 'add')[1]
  assert.deepEqual(JSON.parse(addTwo[addTwo.indexOf('--entry') + 1]).situations, ['It counts down.'])
  assert.deepEqual(o.calls.filter((c) => c[1] === 'used'), [['vault', 'used', 'galaxy-brain', '--video', 'my-video'], ['vault', 'used', 'galaxy-brain-2', '--video', 'my-video']])
})

test('a rerun does not add again but still records the use', () => {
  const o = setup()
  const p = { memes: [o.make(1, 'clip-one')] }
  const first = applyMemes(p, RAW, null, opts(o))
  o.calls.length = 0
  const again = applyMemes(first.proposal, RAW, null, opts(o))
  assert.deepEqual(vaultIds(o.vault), new Set(['clip-one']))
  assert.equal(o.calls.filter((c) => c[1] === 'add').length, 0)
  assert.equal(o.calls.filter((c) => c[1] === 'used').length, 1)
  assert.deepEqual(again.ids, { 1: 'clip-one' })
})

test('struck, dropped and fileless memes are not stored', () => {
  const o = setup()
  const memes = [o.make(1, 'a', { struck: true }), o.make(2, 'b', { dropped: { why: 'x' } }), o.make(3, 'c', { file: null })]
  const r = applyMemes({ memes }, RAW, null, opts(o))
  assert.equal(o.calls.length, 0)
  assert.deepEqual(r.ids, {})
  assert.equal(r.cut.beats.length, 2)
})

test('a vault add failure drops that meme and names it', () => {
  const o = setup()
  const bad = o.make(1, 'bad', { kind: 'gif' })
  const good = o.make(2, 'good')
  const r = applyMemes({ memes: [bad, good] }, RAW, null, opts(o))
  assert.equal(r.dropped.length, 1)
  assert.equal(r.dropped[0].name, 'bad')
  assert.match(r.dropped[0].why, /vault add failed: .*kind/)
  assert.deepEqual(r.proposal.memes[0].dropped, { why: r.dropped[0].why })
  assert.equal(r.proposal.memes[0].vaultId, undefined)
  assert.deepEqual(r.ids, { 2: 'good' })
  assert.deepEqual(r.cut.beats.filter((b) => b.meme).map((b) => b.meme), ['good'])
  assert.equal(o.calls.filter((c) => c[1] === 'used').length, 1)
})

test('the applied cut passes lint', () => {
  const o = setup()
  const r = applyMemes({ memes: [o.make(1, 'clip-one')] }, RAW, null, opts(o))
  assert.deepEqual(lint(r.cut, { config: noVoice, vault: vaultIds(o.vault) }).problems, [])
})

test('a decision lands on every meme beat and on the beat each sound reacts to, without duplicates', () => {
  const o = setup()
  const clip = o.make(1, 'clip-one', { after: 1 })
  const sound = o.make(2, 'boom', { kind: 'sound', after: 2, file: join(o.memeDir, 'boom.wav') })
  writeFileSync(sound.file, 'x')
  const raw = structuredClone(RAW)
  raw.beats[1].decisions = ['D1', 'D4']
  const r = applyMemes({ memes: [clip, sound] }, raw, null, opts(o, { decision: 'D4' }))
  // new order: One, meme, Two
  assert.deepEqual(r.cut.beats.map((b) => b.decisions ?? null), [null, ['D4'], ['D1', 'D4']])
  const r2 = applyMemes({ memes: [clip, sound] }, raw, null, opts(o, { decision: 'D5' }))
  assert.deepEqual(r2.cut.beats.map((b) => b.decisions ?? null), [null, ['D5'], ['D1', 'D4', 'D5']])
})

test('the cut copy passes coverage when the scratchpad holds the decision', () => {
  const o = setup()
  const raw = structuredClone(RAW)
  const r = applyMemes({ memes: [o.make(1, 'clip-one')] }, raw, null, opts(o, { decision: 'D7' }))
  const pad = '## Decisions\n\n- D7 (2026-11-12 10:00): --apply, "yes to every suggested meme"\n'
  assert.deepEqual(coverage(decisionsFrom(pad), r.cut), { uncovered: [], unknown: [] })
  const without = applyMemes({ memes: [o.make(1, 'clip-one')] }, raw, null, opts(o))
  assert.equal(coverage(decisionsFrom(pad), without.cut).uncovered.length, 1)
})

test('a bad decision id is refused', () => {
  const o = setup()
  assert.throws(() => applyMemes({ memes: [] }, RAW, null, opts(o, { decision: 'yes' })), /not a decision id/)
})

test('the motion list keeps its own cut, and has no video when it had none', () => {
  const o = setup()
  const motion = { out: '', cut: 'cut.json', shots: [] }
  const r = applyMemes({ memes: [o.make(1, 'clip-one')] }, RAW, motion, opts(o, { motionDir: '/video' }))
  assert.equal(r.motion.cut, 'cut.json')
  assert.equal('video' in r.motion, false)
  const kept = applyMemes({ memes: [o.make(1, 'clip-one')] }, RAW, { ...motion, video: '/elsewhere' }, opts(o, { motionDir: '/video' }))
  assert.equal(kept.motion.video, '/elsewhere')
  assert.equal(kept.motion.cut, 'cut.json')
})

test('a swap after apply clears vaultId on get, and the next apply adds the new file', async () => {
  const { getMemes } = await import('../lib/get.mjs')
  const o = setup()
  const first = applyMemes({ memes: [o.make(1, 'clip-one')] }, RAW, null, opts(o))
  assert.equal(first.proposal.memes[0].vaultId, 'clip-one')
  const swapped = structuredClone(first.proposal)
  swapped.memes[0].candidates.push(cand('https://example.com/second'))
  swapped.memes[0].pick = 1
  writeFileSync(join(o.base, 'second-raw.mp4'), 'y')
  const run = (sub, args) => {
    if (sub === 'fetch') return { status: 0, stdout: JSON.stringify({ file: join(o.base, 'second-raw.mp4') }), stderr: '' }
    writeFileSync(args[2], 'y')
    return { status: 0, stdout: '', stderr: '' }
  }
  const got = getMemes(swapped, { memeDir: o.memeDir, settings: { soundMaxSec: 2 }, run, seconds: () => 3 })
  assert.equal(got.proposal.memes[0].vaultId, null)
  o.calls.length = 0
  const again = applyMemes(got.proposal, RAW, null, opts(o))
  assert.equal(o.calls.filter((c) => c[1] === 'add').length, 1)
  assert.equal(again.proposal.memes[0].vaultId, 'clip-one-2')
})
