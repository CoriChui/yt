// yt doctor's outward text check on a video folder with scraped research (2026-11-13): other creators'
// titles in hook/outliers/ name the runtime, and must neither be committed nor fail the check.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { FOUNDATION_ROOT, runtimeName } from '../../core/lib/foundation.mjs'
import { outwardTextHits } from '../lib/outward.mjs'

const SCRAPED = ['hook/outliers/outliers.json', 'hook/outliers/outliers.md']

test('the video gitignore, and the sample video\'s, keep the scraped outlier lists out of git', () => {
  for (const file of [join(FOUNDATION_ROOT, 'templates', 'project', 'gitignore'), join(FOUNDATION_ROOT, 'sample', '.gitignore')]) {
    const lines = readFileSync(file, 'utf8').split('\n')
    for (const s of SCRAPED) assert.ok(lines.includes(s), `${file} lacks ${s}`)
  }
})

test('the outward text check skips scraped research the video gitignore covers, lets the name through in a video folder, and still finds the instructions file name', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-outward-'))
  try {
    execFileSync('git', ['init', '-q'], { cwd: dir })
    writeFileSync(join(dir, '.gitignore'), readFileSync(join(FOUNDATION_ROOT, 'templates', 'project', 'gitignore')))
    mkdirSync(join(dir, 'hook', 'outliers'), { recursive: true })
    const title = `I built a game with ${runtimeName()} in a day`
    writeFileSync(join(dir, SCRAPED[0]), JSON.stringify([{ title }]))
    writeFileSync(join(dir, SCRAPED[1]), `- ${title}\n`)
    assert.deepEqual(outwardTextHits(dir), [])
    writeFileSync(join(dir, 'notes.md'), `made with ${runtimeName()}\n`)
    assert.deepEqual(outwardTextHits(dir), [], 'a video folder text with the name passes with no exception')
    const { rtPaths } = await import('../../core/lib/foundation.mjs')
    writeFileSync(join(dir, 'notes.md'), `read ${rtPaths().instructionsFileName}\n`)
    const hits = outwardTextHits(dir)
    assert.equal(hits.length, 1)
    assert.match(hits[0], /^notes\.md:1:/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('with the owner\'s vendor name exception in the video\'s own video.json the product name passes; the instructions file name does not', async () => {
  const { rtPaths } = await import('../../core/lib/foundation.mjs')
  const dir = mkdtempSync(join(tmpdir(), 'yt-outward-ex-'))
  try {
    execFileSync('git', ['init', '-q'], { cwd: dir })
    const video = { slug: 'v', title: 'V', pitch: { id: 'abc' } }
    writeFileSync(join(dir, 'video.json'), JSON.stringify(video))
    writeFileSync(join(dir, 'notes.md'), `entry four is ${runtimeName()}\n`)
    writeFileSync(join(dir, `${runtimeName()}-entry.md`), 'x\n')
    execFileSync('git', ['add', '-A'], { cwd: dir })
    assert.equal(outwardTextHits(dir).length, 1, 'file names stay blocked without the exception (they are committed)')
    writeFileSync(join(dir, 'video.json'), JSON.stringify({ ...video, privacy: { allowVendorName: { why: 'the owner said so', date: '2026-11-18' } } }))
    assert.deepEqual(outwardTextHits(dir), [])
    writeFileSync(join(dir, 'other.md'), `read ${rtPaths().instructionsFileName}\n`)
    writeFileSync(join(dir, rtPaths().instructionsFileName), 'x\n')
    execFileSync('git', ['add', '-A', '-f'], { cwd: dir }) // -f: the owner's global gitignore lists that file
    const hits = outwardTextHits(dir)
    assert.equal(hits.length, 2)
    assert.ok(hits.some((h) => h.startsWith('other.md:1:')))
    assert.ok(hits.some((h) => h.startsWith(`${rtPaths().instructionsFileName}:0:`)))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('the outward text check prints the exception note and never applies in the foundation', async () => {
  const { checkBannedWord } = await import('../lib/checks.mjs')
  const c = checkBannedWord(['/v'], () => '', "model name allowed by the owner's exception of 2026-11-18")
  assert.equal(c.level, 'ok')
  assert.match(c.detail, /owner's exception of 2026-11-18/)
  assert.equal(checkBannedWord(['/v'], () => 'a.md:1:x', 'note').level, 'fail')
  assert.doesNotMatch(checkBannedWord(['/v'], () => '').detail, /exception/)
  assert.deepEqual(outwardTextHits(FOUNDATION_ROOT).filter((l) => l.startsWith('NOPE')), [])
})
