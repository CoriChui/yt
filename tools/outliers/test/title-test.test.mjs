import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { findBannedWord, findEmDashes } from '../../core/lib/text-rules.mjs'
import { renderTitleTest, titleFeatures, titleTest } from '../lib/title-test.mjs'

const ROWS = [
  { id: 'a', title: 'I made 3 games', score: 10 },
  { id: 'b', title: 'a game', score: 2 },
  { id: 'c', title: 'The Long Road To A Working Clock In One Evening Of Work', score: 6 },
]

test('titleFeatures reads length, a number, first person and Title Case', () => {
  assert.deepEqual(titleFeatures('I Built 3 Games in 1 Hour'), { chars: 25, words: 7, hasNumber: true, firstPerson: true, titleCase: true })
  assert.deepEqual(titleFeatures('making a game with ai'), { chars: 21, words: 5, hasNumber: false, firstPerson: false, titleCase: false })
  assert.equal(titleFeatures('AI WROTE THIS GAME').titleCase, false)
  assert.equal(titleFeatures("I'm done and I’ve won").firstPerson, true)
  assert.equal(titleFeatures('Our robot, my clock').firstPerson, true)
  assert.equal(titleFeatures('i think so').firstPerson, false)
})

test('titleTest dedupes by id and gives the median score with and without each feature', () => {
  const r = titleTest([{ id: 'a', title: 'I made 3 games', score: 10 }, { id: 'b', title: 'a game', score: 2 }, { id: 'a', title: 'I made 3 games', score: 10 }])
  assert.equal(r.n, 2)
  assert.deepEqual(r.features.hasNumber, { with: { n: 1, median: 10 }, without: { n: 1, median: 2 } })
})

test('titleTest buckets by length: up to 40, 41 to 60, over 60 characters', () => {
  const r = titleTest([...ROWS, { id: 'd', title: 'x'.repeat(50), score: 4 }])
  assert.deepEqual(r.length.map(b => [b.bucket, b.n]), [['up to 40', 2], ['41 to 60', 2], ['over 60', 0]])
  assert.equal(r.length[2].median, null)
})

test('the report says the rows are winners only and never names a channel', () => {
  const md = renderTitleTest(titleTest(ROWS), { date: '2026-11-18', folders: 2 })
  assert.match(md, /winners only/)
  assert.match(md, /thumbnails are not stored/)
  assert.deepEqual(findEmDashes(md), [])
  assert.deepEqual(findBannedWord(md), [])
})

test('yt outliers titles reads every folder and writes the report', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-titles-'))
  for (const f of ['one', 'two']) {
    mkdirSync(join(dir, 'finder', f), { recursive: true })
    writeFileSync(join(dir, 'finder', f, 'outliers.json'), JSON.stringify(ROWS.map(r => ({ ...r, channel: 'SecretChannel', view_count: 1 }))))
  }
  mkdirSync(join(dir, 'finder', 'empty'))
  const bin = join(dirname(fileURLToPath(import.meta.url)), '..', 'outliers.mjs')
  const out = join(dir, 'out', 'title-test.md')
  const r = spawnSync(process.execPath, [bin, 'titles', join(dir, 'finder'), out], { encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
  assert.equal(r.status, 0, r.stdout + r.stderr)
  const md = readFileSync(out, 'utf8')
  assert.match(md, /3 unique titles from 2 searches/)
  assert.doesNotMatch(md, /SecretChannel/)
})
