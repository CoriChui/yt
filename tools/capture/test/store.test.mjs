import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { captureSettings, isFinal, OFF_LINE } from '../lib/settings.mjs'
import { appendPrompt, capturePaths, findCard, localIso, nextCardId, nextFlagId, readCards, readPrompts, readState, takeLock, writeCards, writeState } from '../lib/store.mjs'

const tmp = () => mkdtempSync(join(tmpdir(), 'yt-capture-store-'))
const pathsIn = (root) => capturePaths({ paths: { output: join(root, 'out') } }, root)

test('settings fill every key, the bare string means { mode }, anything but final is build', () => {
  assert.deepEqual(captureSettings({}), { mode: 'build', freeze: { kind: 'copy', paths: [], exclude: ['node_modules', '.git'], build: null, serve: null }, replay: { port: 5299 } })
  assert.equal(captureSettings({ capture: 'final' }).mode, 'final')
  assert.equal(captureSettings({ capture: { freeze: { kind: 'static', paths: ['world'] } } }).freeze.exclude[0], 'node_modules')
  assert.equal(isFinal({ capture: { mode: 'final' } }), true)
  assert.equal(isFinal({ capture: 'build' }), false)
  assert.match(OFF_LINE, /capture is off/)
})

test('paths put cards and flags in the video folder and machine state in the output folder', () => {
  const root = tmp()
  const p = pathsIn(root)
  assert.equal(p.cards, join(root, 'capture', 'cards.jsonl'))
  assert.equal(p.state, join(root, 'out', 'capture', 'state.json'))
  assert.equal(capturePaths({ paths: { output: 'rel' } }, root).out, join(root, 'rel', 'capture'))
})

test('cards round trip in id order and cards.md quotes the words as typed', () => {
  const p = pathsIn(tmp())
  assert.deepEqual(readCards(p), [])
  assert.equal(nextCardId([]), 'R1')
  const cards = [
    { id: 'R10', state: 'closed', promptAt: '2026-11-25T21:45:10+05:00', words: 'make it blue\nand big', before: 'R10-before', after: 'R10-after', changed: 'blue sky' },
    { id: 'R2', state: 'open', promptAt: '2026-11-25T20:00:00+05:00', words: 'fix teh road', before: 'R2-before', after: null },
  ]
  writeCards(p, cards)
  assert.deepEqual(readCards(p).map((c) => c.id), ['R2', 'R10'])
  assert.equal(nextCardId(readCards(p)), 'R11')
  assert.equal(findCard(readCards(p), 'R2').words, 'fix teh road')
  const md = readFileSync(p.cardsMd, 'utf8')
  assert.match(md, /## R2 \(2026-11-25 20:00\) open/)
  assert.match(md, /> fix teh road/)
  assert.match(md, /> make it blue\n> and big/)
  assert.ok(md.indexOf('R2') < md.indexOf('R10'))
  assert.equal(nextFlagId([{ id: 'F1' }, { id: 'F3' }]), 'F4')
})

test('state is empty when missing or broken, and round trips', () => {
  const p = pathsIn(tmp())
  assert.deepEqual(readState(p), { pending: [], open: null })
  writeState(p, { pending: [{ at: 'x', words: 'y' }], open: 'R1' })
  assert.deepEqual(readState(p), { pending: [{ at: 'x', words: 'y' }], open: 'R1' })
  writeFileSync(p.state, '{not json')
  assert.deepEqual(readState(p), { pending: [], open: null })
})

test('prompts append one a line and a broken line is skipped', () => {
  const p = pathsIn(tmp())
  appendPrompt(p, { at: 'a', words: 'one' })
  writeFileSync(p.prompts, readFileSync(p.prompts, 'utf8') + 'broken\n')
  appendPrompt(p, { at: 'b', words: 'two' })
  assert.deepEqual(readPrompts(p).map((e) => e.words), ['one', 'two'])
})

test('the lock is single, gives up after its wait, and takes over a stale one', () => {
  const p = pathsIn(tmp())
  const release = takeLock(p)
  assert.ok(release)
  assert.equal(takeLock(p, { waitMs: 50 }), null)
  release()
  assert.equal(existsSync(p.lock), false)
  const again = takeLock(p)
  writeFileSync(join(p.lock, 'at'), String(Date.now() - 60000))
  const stolen = takeLock(p, { waitMs: 50 })
  assert.ok(stolen)
  stolen()
  again()
})

test('localIso has the local offset', () => {
  assert.match(localIso(new Date()), /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d[+-]\d\d:\d\d$/)
})
