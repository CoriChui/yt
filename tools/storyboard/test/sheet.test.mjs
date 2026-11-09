import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { resolveTool } from '../../yt/lib/dispatch.mjs'
import { captionLines, sheetHtml, sheetPng, wrapLine } from '../lib/sheet.mjs'

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0
const tile = (over = {}) => ({ beat: 1, time: '0:01.0', len: 4, label: 'Beat', scene: 'S01', voice: 'A line.', evidence: 'footage', kind: 'footage', image: null, ...over })

test('the HTML shows every field and escapes what the cut list says', () => {
  const html = sheetHtml([tile({ label: 'Tom & "Jerry" <b>', voice: 'It said: 100% <done> & ready. 終わった' })], { title: 'Cut <1>', htmlDir: '/o/storyboard' })
  assert.match(html, /Tom &amp; &quot;Jerry&quot; &lt;b&gt;/)
  assert.match(html, /It said: 100% &lt;done&gt; &amp; ready\. 終わった/)
  assert.match(html, /<title>Cut &lt;1&gt;<\/title>/)
  assert.doesNotMatch(html, /<b>/)
  assert.match(html, /0:01\.0/)
})

test('a card or a missing frame is a tile too, with its text', () => {
  const html = sheetHtml([tile({ kind: 'placeholder', card: 'the bell rings here' }), tile({ beat: 2, kind: 'missing', note: 'a.mp4 is missing' })], { title: 't', htmlDir: '/o' })
  assert.match(html, /the bell rings here/)
  assert.match(html, /a\.mp4 is missing/)
})

test('a 300-character voice line wraps to the tile width and loses no word', () => {
  const words = Array.from({ length: 50 }, (_, i) => `word${i}`)
  const voice = words.join(' ')
  assert.ok(voice.length > 300)
  const lines = wrapLine(voice, 40)
  assert.ok(lines.every(l => l.length <= 40))
  assert.deepEqual(lines.join(' ').split(' '), words)
  const caption = captionLines(tile({ voice }), 40)
  assert.match(caption[0], /0:01\.0 {2}beat 1 {2}Beat/)
  for (const w of words) assert.ok(caption.join(' ').includes(w), w)
})

test('the PNG has one tile per beat in the configured columns', { skip: !hasFfmpeg && 'no ffmpeg' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-sheet-'))
  const img = join(dir, 'a.jpg')
  spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x360', '-frames:v', '1', img])
  const tiles = [tile({ image: img }), tile({ beat: 2, kind: 'placeholder', card: 'later' }), tile({ beat: 3, image: img, voice: 'x '.repeat(200) }), tile({ beat: 4, kind: 'missing', note: 'gone' })]
  const out = join(dir, 'sheet.png')
  sheetPng(tiles, out, { columns: 3, tileWidth: 320, work: join(dir, 'work') })
  assert.ok(existsSync(out))
  const [w, h] = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', out], { encoding: 'utf8' }).stdout.trim().split(',').map(Number)
  assert.equal(w, 3 * 320 + 4 * 8, 'three tiles across with an 8 px gap and margin')
  assert.ok(h > 2 * 180, 'two rows of frames plus their captions')
  for (const f of readdirSync(join(dir, 'work')).filter(f => f.endsWith('.txt'))) assert.ok(!readFileSync(join(dir, 'work', f), 'utf8').includes('\n'), `${f}: one line per text file (a newline draws as a box)`)
})

const yt = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'yt', 'yt.mjs')
test('yt storyboard is a tool and refuses an empty cut', () => {
  assert.deepEqual(resolveTool('storyboard'), { entry: 'storyboard/storyboard.mjs' })
  const dir = mkdtempSync(join(tmpdir(), 'yt-sb-'))
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p' }, paths: { output: join(dir, 'out') } }))
  writeFileSync(join(dir, 'cut.json'), JSON.stringify({ name: 'c', fps: 30, media: {}, beats: [] }))
  const r = spawnSync(process.execPath, [yt, 'storyboard'], { cwd: dir, encoding: 'utf8', env: { ...process.env, YT_PROJECT: dir } })
  assert.equal(r.status, 1)
  assert.match(r.stderr, /the cut list has no beats/)
})
