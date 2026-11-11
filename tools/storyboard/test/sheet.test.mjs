import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { resolveTool } from '../../yt/lib/dispatch.mjs'
import { loadConfig } from '../../core/lib/project.mjs'
import { captionLines, checkTiles, pickFont, sheetHtml, sheetPng, textWidth, wrapLine } from '../lib/sheet.mjs'

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0
const skipFf = !hasFfmpeg && 'no ffmpeg'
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

// the share of a region's pixels that are the sheet's background colour
function bgShare(file, x, y, w, h) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', `crop=${w}:${h}:${x}:${y},format=rgb24`, '-f', 'rawvideo', '-'], { maxBuffer: 1e8 })
  let bg = 0
  for (let i = 0; i < r.stdout.length; i += 3) if (r.stdout[i] === 0x11 && r.stdout[i + 1] === 0x11 && r.stdout[i + 2] === 0x18) bg++
  return bg / (r.stdout.length / 3)
}
const probe = (f) => spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', f], { encoding: 'utf8' }).stdout.trim().split(',').map(Number)
const testImage = (dir) => {
  const img = join(dir, 'a.jpg')
  spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x360', '-frames:v', '1', '-update', '1', img])
  return img
}

test('at tile width 640 with a 3-line caption, every cell of the PNG holds its tile', { skip: skipFf }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-sheet-'))
  const img = testImage(dir)
  const voice = 'word '.repeat(16).trim()
  const tiles = [tile({ image: img, voice }), tile({ beat: 2, kind: 'placeholder', card: 'later', voice }), tile({ beat: 3, image: img, voice })]
  const out = join(dir, 'sheet.png')
  const L = sheetPng(tiles, out, { columns: 2, tileWidth: 640, work: join(dir, 'work') })
  assert.equal(L.tileH % 2, 0, 'an even tile height')
  const [w, h] = probe(out)
  assert.equal(w, 2 * 640 + 3 * 8)
  assert.equal(h, L.top + L.rows * L.tileH + (L.rows - 1) * 8 + 8)
  tiles.forEach((_, i) => {
    const x = 8 + (i % 2) * (640 + 8)
    const y = L.top + Math.floor(i / 2) * (L.tileH + 8)
    assert.ok(bgShare(out, x, y, 640, L.tileH) < 0.5, `cell ${i + 1} holds its tile`)
  })
})

test('tiles of different sizes are refused before tiling, by name', { skip: skipFf }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-sheet-'))
  const a = join(dir, 'tile_0000.png')
  const b = join(dir, 'tile_0001.png')
  spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=s=64x36', '-frames:v', '1', a])
  spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=s=64x38', '-frames:v', '1', b])
  assert.throws(() => checkTiles([a, b], 64, 36), /tile_0001\.png is 64x38, the others are 64x36/)
  assert.doesNotThrow(() => checkTiles([a], 64, 36))
})

test('the sheet names the cut fingerprint: in the HTML and in a header line of the PNG', { skip: skipFf }, () => {
  const html = sheetHtml([tile()], { title: 't', htmlDir: '/o', hash: '1a2b3c4d5e6f' })
  assert.match(html, /Cut 1a2b3c4d\b/)
  const dir = mkdtempSync(join(tmpdir(), 'yt-sheet-'))
  const out = join(dir, 'sheet.png')
  const L = sheetPng([tile({ image: testImage(dir) })], out, { columns: 1, tileWidth: 320, work: join(dir, 'work'), header: 'Storyboard: c  Cut 1a2b3c4d' })
  assert.ok(L.top > 8, 'a header band above the tiles')
  assert.ok(bgShare(out, 8, 0, 300, L.top) < 0.995, 'the header line is drawn')
})

test('CJK captions wrap by their width (wide characters count 2) and the PNG draws them with a wide font', { skip: skipFf }, () => {
  assert.equal(textWidth('ab'), 2)
  assert.equal(textWidth('終わった'), 8)
  const voice = 'タイマーは一秒ずつ数えて、終わるとベルが鳴ります。これは一つの仕様から一つのエージェントが作りました。'
  const dir = mkdtempSync(join(tmpdir(), 'yt-sheet-'))
  const out = join(dir, 'sheet.png')
  const { config } = loadConfig(null)
  const font = pickFont(config)
  assert.ok(font && existsSync(font), 'a font file that exists')
  if (existsSync(config.storyboard.font ?? '')) assert.equal(font, config.storyboard.font, 'the wide-coverage storyboard font comes before the slate font')
  assert.equal(pickFont({ storyboard: { font: '/no/such.ttf' }, look: { slateFont: font } }), font, 'a missing font falls back')
  const L = sheetPng([tile({ image: testImage(dir), voice }), tile({ beat: 2, kind: 'placeholder', card: '後で' })], out, { columns: 2, tileWidth: 320, work: join(dir, 'work'), font })
  const lines = captionLines(tile({ voice }), L.maxChars)
  assert.ok(lines.length > 2, 'the line wraps')
  for (const l of lines) assert.ok(10 + textWidth(l) * L.fontSize * 0.56 <= 320, `"${l}" fits the tile`)
  assert.equal(lines.slice(1).join(''), voice, 'no character lost')
})

test('a work folder with a quote, a colon, a percent and a hash in its path still makes the PNG', { skip: skipFf }, () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'yt-sheet-')), "v'id:1 %d #2")
  mkdirSync(dir)
  const out = join(dir, 'sheet.png')
  sheetPng([tile({ image: testImage(dir) }), tile({ beat: 2, kind: 'placeholder', card: 'later' })], out, { columns: 2, tileWidth: 320, work: join(dir, 'work'), header: 'Cut 1a2b3c4d' })
  assert.ok(existsSync(out))
})

test('image paths in the HTML are URL-encoded segment by segment', () => {
  const html = sheetHtml([tile({ image: '/o/storyboard/frames/a #1?x%.jpg' })], { title: 't', htmlDir: '/o/storyboard' })
  assert.match(html, /src="frames\/a%20%231%3Fx%25\.jpg"/)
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

test('a PNG still (a graphic) makes a tile as well as a JPG frame does', { skip: !hasFfmpeg && 'no ffmpeg' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-sheet-png-'))
  const png = join(dir, 'title.draft.png')
  spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x360', '-frames:v', '1', png])
  const out = join(dir, 'sheet.png')
  sheetPng([tile({ image: png, kind: 'motion' })], out, { columns: 1, tileWidth: 320, work: join(dir, 'work') })
  assert.ok(existsSync(out))
})

test('without a timeline the page is byte-identical to the old one', () => {
  const tiles = [tile(), tile({ beat: 2, image: '/o/storyboard/frames/a.png', note: 'n' })]
  const golden = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'sheet-golden.html'), 'utf8')
  assert.equal(sheetHtml(tiles, { title: 'T', htmlDir: '/o/storyboard', hash: 'abcdef0123' }), golden)
  assert.equal(sheetHtml(tiles, { title: 'T', htmlDir: '/o/storyboard', hash: 'abcdef0123', timeline: null }), golden)
})

test('a timeline puts its css in the style, its lanes before main and its script before the end of body', () => {
  const timeline = { css: '.tl-x{color:red}', body: '<section id="tl-lanes">LANES</section>', script: '<script>/*S*/</script>' }
  const html = sheetHtml([tile()], { title: 'T', htmlDir: '/o', timeline })
  assert.ok(html.includes('.tl-x{color:red}'))
  assert.ok(html.indexOf('LANES') < html.indexOf('<main>'))
  assert.ok(html.indexOf('/*S*/') > html.indexOf('</main>'))
  assert.ok(html.indexOf('/*S*/') < html.indexOf('</body>'))
})
