// The OCR content cache: a frame read once costs nothing next time, whatever its file name.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { copyFileSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { failedRead, ocrContentCache, ocrStats } from '../lib/ocr.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const bin = join(here, 'fixtures', 'fake-ocr.mjs')
const tmp = () => mkdtempSync(join(tmpdir(), 'yt-ocrc-'))
const png = (dir, name, body) => { const f = join(dir, name); writeFileSync(f, body); return f }

test('a frame with the same content under another name is not read again, and a new run loads the saved file', async () => {
  const dir = tmp()
  const a = png(dir, 'a.png', 'one')
  const b = join(dir, 'b.png')
  copyFileSync(a, b)
  const file = join(dir, 'cache', 'ocr.json')
  const read0 = ocrStats.read
  const first = await ocrContentCache(file).read([a], { bin })
  assert.equal(first.get(a)[0].text, 'TIMER 10')
  assert.deepEqual(first.get(a)[0].box, [0.1, 0.1, 0.5, 0.05])
  assert.equal(ocrStats.read - read0, 1)
  const again = ocrContentCache(file)
  const second = await again.read([b], { bin })
  assert.deepEqual(second.get(b), first.get(a))
  assert.equal(ocrStats.read - read0, 1, 'answered from the saved file')
  // other content is read; the same content twice in one batch is read once
  const c = png(dir, 'c.png', 'two')
  const d = png(dir, 'd.png', 'two')
  await again.read([c, d], { bin })
  assert.equal(ocrStats.read - read0, 2)
})

test('the languages are part of the key', async () => {
  const dir = tmp()
  const a = png(dir, 'a.png', 'one')
  const file = join(dir, 'ocr.json')
  const read0 = ocrStats.read
  await ocrContentCache(file, { languages: [] }).read([a], { bin })
  const ja = await ocrContentCache(file, { languages: ['ja-JP'] }).read([a], { bin })
  assert.equal(ocrStats.read - read0, 2)
  assert.ok(ja.get(a).some(l => l.text === 'langs ja-JP'))
})

test('note is told how many frames are about to be read, and nothing is read for none', async () => {
  const dir = tmp()
  const a = png(dir, 'a.png', 'one')
  const file = join(dir, 'ocr.json')
  const seen = []
  const cache = ocrContentCache(file)
  assert.equal((await cache.read([], { bin, note: n => seen.push(n) })).size, 0)
  await cache.read([a], { bin, note: n => seen.push(n) })
  await cache.read([a], { bin, note: n => seen.push(n) })
  assert.deepEqual(seen, [1])
})

test('a frame the helper could not read is not kept, and is asked for again', async () => {
  const dir = tmp()
  const blind = join(dir, 'blind.mjs')
  writeFileSync(blind, "#!/usr/bin/env node\nfor (const f of process.argv.slice(2)) console.log(f + (f.endsWith('bad.png') ? '\\tERROR: cannot read' : '\\tok\\t0.1,0.1,0.5,0.05'))\n", { mode: 0o755 })
  const good = png(dir, 'good.png', 'one')
  const bad = png(dir, 'bad.png', 'two')
  const file = join(dir, 'ocr.json')
  const first = await ocrContentCache(file).read([good, bad], { bin: blind })
  assert.equal(failedRead(first.get(bad)), true)
  assert.equal(failedRead(first.get(good)), false)
  const read0 = ocrStats.read
  const second = await ocrContentCache(file).read([good, bad], { bin })
  assert.equal(ocrStats.read - read0, 1, 'only the failed one')
  assert.equal(second.get(bad)[0].text, 'TIMER 10')
})
