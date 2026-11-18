// channelPaths: new path first, the old one only for agent-devlog and only when it holds something. Fakes only: no real home.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { channelPaths, warnLegacyPaths } from '../lib/channel.mjs'

const base = '/fake/Movies/yt'
const root = '/fake/foundation'
const cfg = (id) => ({
  paths: { outputBase: base },
  channel: { id, paths: {
    ideas: `${base}/channels/${id}/ideas`, brand: `${base}/channels/${id}/brand`,
    ledger: `${base}/channels/${id}/packaging-ledger.jsonl`, ranks: `${base}/channels/${id}/measure-ranks.jsonl`,
  } },
})
// `present` maps a path to its entry count; a path not in it does not exist.
const fake = (present) => ({ exists: (p) => p in present, isEmpty: (p) => present[p] === 0, foundationRoot: root })

test('fresh home: every path is the new one and legacy is empty', () => {
  const p = channelPaths(cfg('agent-devlog'), fake({}))
  assert.equal(p.ideas, `${base}/channels/agent-devlog/ideas`)
  assert.equal(p.ranks, `${base}/channels/agent-devlog/measure-ranks.jsonl`)
  assert.equal(p.profile, `${root}/channels/agent-devlog/profile.md`)
  assert.equal(p.scoutConfig, `${root}/channels/agent-devlog/scout`)
  assert.equal(p.scoutData, `${root}/scout/data/agent-devlog`)
  assert.deepEqual(p.legacy, [])
})

test('only the old ideas folder exists: ideas is the old one', () => {
  const p = channelPaths(cfg('agent-devlog'), fake({ [`${base}/ideas`]: 3 }))
  assert.equal(p.ideas, `${base}/ideas`)
  assert.equal(p.brand, `${base}/channels/agent-devlog/brand`)
  assert.deepEqual(p.legacy, ['ideas'])
})

test('prefers the old path when the new one is empty', () => {
  const p = channelPaths(cfg('agent-devlog'), fake({ [`${base}/channels/agent-devlog/ideas`]: 0, [`${base}/ideas`]: 1 }))
  assert.equal(p.ideas, `${base}/ideas`)
})

test('the new path wins when it holds something, even if the old one exists', () => {
  const p = channelPaths(cfg('agent-devlog'), fake({ [`${base}/channels/agent-devlog/ideas`]: 2, [`${base}/ideas`]: 1 }))
  assert.equal(p.ideas, `${base}/channels/agent-devlog/ideas`)
  assert.deepEqual(p.legacy, [])
})

test('ledgers and scout data fall back too', () => {
  const p = channelPaths(cfg('agent-devlog'), fake({ [`${base}/measure-ranks.jsonl`]: 1, [`${base}/packaging-ledger.jsonl`]: 1, [`${root}/scout/data`]: 4 }))
  assert.equal(p.ranks, `${base}/measure-ranks.jsonl`)
  assert.equal(p.ledger, `${base}/packaging-ledger.jsonl`)
  assert.equal(p.scoutData, `${root}/scout/data`)
  assert.deepEqual(p.legacy.sort(), ['ledger', 'ranks', 'scoutData'])
})

test('story never falls back to a legacy path', () => {
  const p = channelPaths(cfg('story'), fake({ [`${base}/ideas`]: 3, [`${base}/measure-ranks.jsonl`]: 1, [`${root}/scout/data`]: 4 }))
  assert.equal(p.ideas, `${base}/channels/story/ideas`)
  assert.equal(p.ranks, `${base}/channels/story/measure-ranks.jsonl`)
  assert.equal(p.scoutData, `${root}/scout/data/story`)
  assert.deepEqual(p.legacy, [])
})

test('the old-path line prints once per key', () => {
  const p = channelPaths(cfg('agent-devlog'), fake({ [`${base}/brand`]: 1 }))
  const lines = []
  warnLegacyPaths(p, (l) => lines.push(l))
  warnLegacyPaths(p, (l) => lines.push(l))
  assert.deepEqual(lines, [`using the old brand path ${base}/brand: run yt channel migrate agent-devlog to move it`])
})

test('the old-path line can be limited to the keys a command uses', () => {
  const p = channelPaths(cfg('agent-devlog'), fake({ [`${base}/ideas`]: 1, [`${base}/measure-ranks.jsonl`]: 1 }))
  const lines = []
  warnLegacyPaths(p, (l) => lines.push(l), ['ranks'])
  assert.equal(lines.length, 1)
  assert.match(lines[0], /old ranks path/)
})
