// The ported kit scenes render a still on HyperFrames from neutral props, and their text keeps off the frame's edges.
// Skipped with the reason when the engine or its headless Chrome is missing, as render-hf.test.mjs skips.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { checkEngine } from '../lib/hf.mjs'
import { main } from '../render.mjs'

const engine = checkEngine()
const ffmpeg = spawnSync('ffmpeg', ['-version']).status === 0
const skip = !engine.ok ? `HyperFrames engine not ready: ${engine.problems.join('; ')}` : ffmpeg ? false : 'ffmpeg is not installed'

/** The share of pixels in the outer `band` of a PNG that differ from its corner pixel (gray, 0 to 1), as scenes-render.test.mjs measures. */
function edgeInk(png, band = 0.04) {
  const W = 480
  const H = 270
  const raw = spawnSync('ffmpeg', ['-v', 'error', '-i', png, '-vf', `scale=${W}:${H}:flags=area,format=gray`, '-f', 'rawvideo', '-'], { maxBuffer: 1 << 24 }).stdout
  const bx = Math.round(W * band)
  const by = Math.round(H * band)
  let n = 0
  let diff = 0
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (x >= bx && x < W - bx && y >= by && y < H - by) continue
      n++
      if (Math.abs(raw[y * W + x] - raw[0]) > 24) diff++
    }
  }
  return diff / n
}

test('Card renders a still on HyperFrames from neutral props, and its text keeps off the frame edges', { skip, timeout: 300000 }, async () => {
  await stillsKeepOffEdges([
    { name: 'card', composition: 'Card', engine: 'hyperframes', props: { seconds: 3, heading: 'Three steps', lines: [{ text: 'Write the test' }, { text: 'Watch it fail', tone: 'fail' }, { text: 'Make it pass', tone: 'match' }] } },
  ])
})

test('Lines renders a still on HyperFrames from neutral props, and its text keeps off the frame edges', { skip, timeout: 300000 }, async () => {
  await stillsKeepOffEdges([
    { name: 'lines', composition: 'Lines', engine: 'hyperframes', props: { seconds: 3, heading: 'What went wrong', lines: [{ text: 'The test ran twice' }, { text: 'The cache kept old frames', tone: 'fail' }, { text: 'One line fixed it', tone: 'match' }] } },
    { name: 'lines-voice', composition: 'Lines', engine: 'hyperframes', props: { seconds: 3, lines: [{ text: 'Short' }, { text: 'and done.' }], times: [{ word: 'short', at: 0.3 }, { word: 'and', at: 0.9 }, { word: 'done', at: 1.1 }] } },
  ])
})

test('Quote renders a still on HyperFrames from neutral props, and its text keeps off the frame edges', { skip, timeout: 300000 }, async () => {
  await stillsKeepOffEdges([
    { name: 'quote', composition: 'Quote', engine: 'hyperframes', props: { seconds: 3, text: 'We shipped it on Friday and nothing broke', who: 'Sam', time: '15:04', source: 'chat.log line 4', highlight: ['nothing broke'] } },
    { name: 'quote-mono', composition: 'Quote', engine: 'hyperframes', props: { seconds: 3, text: 'npm test: 42 passing, 0 failing', who: 'the test run', source: 'test.log', face: 'mono', tone: 'match', highlight: ['42 passing'], times: [{ word: 'npm', at: 0.2 }, { word: 'test', at: 0.4 }, { word: '42', at: 0.9 }] } },
  ])
})

/** A test picture (ffmpeg testsrc) at dir/name. */
function picture(dir, name, w, h) {
  const f = path.join(dir, name)
  assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc=size=${w}x${h}:rate=1:duration=1`, '-frames:v', '1', f]).status, 0)
  return `file:${f}`
}

test('Picture renders a still on HyperFrames from a real picture, and a contained picture keeps off the frame edges', { skip, timeout: 300000 }, async () => {
  await stillsKeepOffEdges(dir => [
    { name: 'picture', composition: 'Picture', engine: 'hyperframes', props: { seconds: 3, image: picture(dir, 'a.png', 800, 600), fit: 'contain', heading: 'Illustration: a layout', loop: { x: 0.4, y: 0.4, w: 0.1, h: 0.1, at: 0.5 } } },
  ])
})

test('Doodle renders a still on HyperFrames from a real picture, and the card keeps off the frame edges', { skip, timeout: 300000 }, async () => {
  await stillsKeepOffEdges(dir => [
    { name: 'doodle', composition: 'Doodle', engine: 'hyperframes', props: { seconds: 4, heading: 'Illustration: a sketch', pop: { image: picture(dir, 'd.png', 600, 600), at: 0.3, x: 0.5, y: 0.55, h: 0.5, tilt: -3 } } },
  ])
})

test('Notes renders a still on HyperFrames from neutral props, and its sheets keep off the frame edges', { skip, timeout: 300000 }, async () => {
  await stillsKeepOffEdges([
    { name: 'notes', composition: 'Notes', engine: 'hyperframes', props: { seconds: 4, heading: 'Real files', cover: ['sk-1234'], pages: [{ file: 'notes.md', lines: ['hello world', 'the key is sk-1234'], glow: 'world' }, { file: 'b.md', lines: ['second page'] }] } },
  ])
})

test('StandIn renders a still on HyperFrames from neutral props, and its panes keep off the frame edges', { skip, timeout: 300000 }, async () => {
  await stillsKeepOffEdges([
    { name: 'standin', composition: 'StandIn', engine: 'hyperframes', props: { seconds: 3, panes: 4, captions: ['build', 'test', 'fix', 'ship'], forWhat: 'the four panes', line: 'it ran by itself' } },
  ])
})

/** A test clip (ffmpeg testsrc, 30 fps) at dir/name. */
function clip(dir, name, seconds) {
  const f = path.join(dir, name)
  assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc=size=320x180:rate=30:duration=${seconds}`, '-pix_fmt', 'yuv420p', f]).status, 0)
  return `file:${f}`
}

test('Deck renders a still on HyperFrames with a picture card and a video card, and its cards keep off the frame edges', { skip, timeout: 300000 }, async () => {
  await stillsKeepOffEdges(dir => [
    { name: 'deck', composition: 'Deck', engine: 'hyperframes', props: { seconds: 3, heading: 'Three cards', cards: [{ title: 'First', line: 'a picture', image: picture(dir, 'a.png', 800, 600) }, { title: 'Second', video: clip(dir, 'c.mp4', 3), at: 1 }, { title: 'Third', image: picture(dir, 'b.png', 640, 480), at: 2 }] } },
  ])
})

/** Renders `shots` as stills through render.mjs into a temp folder and checks each keeps off the frame edges. */
async function stillsKeepOffEdges(make) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-hf-scenes-')))
  const shots = typeof make === 'function' ? make(dir) : make
  try {
    // the layout at rest: a channel's slow push on holds (Agent Devlog) grows a picture toward the edges by design
    fs.writeFileSync(path.join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, paths: { output: path.join(dir, 'video-out') }, motion: { drift: 0, peakDrift: 0 } }))
    const list = path.join(dir, 'motion.json')
    // the 06 stage is one flat colour, so the corner pixel stands for the whole edge band and only the scene's own drawing counts
    fs.writeFileSync(list, JSON.stringify({ out: path.join(dir, 'out'), shots }))
    const log = console.log
    console.log = () => {}
    try { assert.equal(await main([list, '--still']), true) } finally { console.log = log }
    for (const s of shots) {
      const png = path.join(dir, 'out', `${s.name}.draft.png`)
      assert.ok(fs.existsSync(png) && fs.statSync(png).size > 2000, `${s.name}: a still was written`)
      const share = edgeInk(png)
      assert.ok(share < 0.01, `${s.name}: ${(share * 100).toFixed(1)}% of the outer 4% of the frame is drawn on`)
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

test('Bars renders a still on HyperFrames from neutral props, and its text keeps off the frame edges', { skip, timeout: 300000 }, async () => {
  await stillsKeepOffEdges([
    { name: 'bars', composition: 'Bars', engine: 'hyperframes', props: { seconds: 3, heading: 'Minutes and dollars', columns: [{ max: 100, unit: 'min' }, { max: 40, prefix: '$' }], rows: [{ label: 'One', tone: 'accent', values: [34, 8.7] }, { label: 'Two', tone: 'match', values: [96, 15.9] }, { label: 'Three', tone: 'fail', values: [46, 9.2] }] } },
  ])
})

test('MinuteGrid renders a still on HyperFrames from neutral props and a picture, and keeps off the frame edges', { skip, timeout: 300000 }, async () => {
  await stillsKeepOffEdges(dir => {
    const png = path.join(dir, 'pic.png')
    fs.writeFileSync(png, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'))
    const row = (label, minutes, extra = {}) => ({ label, minutes, tokens: 8.1, frame: `file:${png}`, ...extra })
    return [{ name: 'minute-grid', composition: 'MinuteGrid', engine: 'hyperframes', props: { seconds: 5, heading: 'How long it took', rows: [row('One', 34), row('Two', 96.1, { note: 'incl. failed runs' }), row('Three', 107.9)] } }]
  })
})
