import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const render = join(dirname(fileURLToPath(import.meta.url)), '..', 'render.mjs')

test('--keys gives each shot a key for its plain still too, so a stale still can be told from a current one', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-still-key-'))
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p' }, paths: { output: join(dir, 'out') } }))
  const list = join(dir, 'motion.json')
  writeFileSync(list, JSON.stringify({ shots: [{ name: 'c', composition: 'Card', props: { seconds: 2, lines: [{ text: 'x' }] } }] }))
  const r = spawnSync(process.execPath, [render, list, '--keys'], { encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  const keys = JSON.parse(r.stdout.trim().split('\n').pop()).c
  assert.match(keys.still?.draft ?? '', /^[0-9a-f]{40}$/)
  assert.match(keys.still?.final ?? '', /^[0-9a-f]{40}$/)
  assert.notEqual(keys.still.draft, keys.draft, 'a still is not the video')
  assert.notEqual(keys.still.draft, keys.still.final)
})
