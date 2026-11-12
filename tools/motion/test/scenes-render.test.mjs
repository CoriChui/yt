// Each generic scene renders a still with neutral props, and its text stays off the frame's edges.
// Skipped without ffmpeg (it makes the test pictures) or a browser for the renderer.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { main } from '../render.mjs'

const have = spawnSync('ffmpeg', ['-version']).status === 0
const skip = have ? false : 'ffmpeg is not installed'
const sh = (args) => spawnSync('ffmpeg', ['-v', 'error', ...args], { encoding: 'utf8' })

/** The share of pixels in the outer `band` of a PNG that differ from its corner pixel (gray, 0 to 1). */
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

test('every generic scene renders a still from neutral props, and the text scenes keep the edges clear', { skip, timeout: 300000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-scenes-'))
  try {
    sh(['-f', 'lavfi', '-i', 'gradients=s=1280x720:c0=0x2f7fd1:c1=0xd97a2b:duration=1:rate=1', '-frames:v', '1', '-y', path.join(dir, 'wide.png')])
    sh(['-f', 'lavfi', '-i', 'color=c=0xfbfcfd:s=500x350', '-vf', 'drawbox=x=10:y=10:w=480:h=330:color=0x1d2329:t=6', '-frames:v', '1', '-y', path.join(dir, 'card.png')])
    sh(['-f', 'lavfi', '-i', 'gradients=s=640x360:c0=0x2f9e55:c1=0x1e1e2e:duration=1:rate=10', '-pix_fmt', 'yuv420p', '-y', path.join(dir, 'clip.mp4')])
    const f = (n) => `file:${path.join(dir, n)}`
    const shots = [
      { name: 'picture', composition: 'Picture', props: { seconds: 3, image: f('wide.png'), loop: { x: 0.5, y: 0.3, w: 0.2, h: 0.2, at: 0.5 } } },
      { name: 'doodle', composition: 'Doodle', props: { seconds: 3, pop: { image: f('card.png'), at: 0.2, hold: 1.5, x: 0.5, y: 0.5, h: 0.45, tilt: -3 } } },
      { name: 'lines', composition: 'Lines', props: { seconds: 4, lines: [{ text: 'Three tries' }, { text: 'Two failed', tone: 'fail' }, { text: 'One worked', tone: 'match' }] } },
      { name: 'quote', composition: 'Quote', props: { seconds: 5, who: 'Agent', time: '15:04', source: 'a log', text: 'The fix is one line: check the length first.', highlight: ['one line'] } },
      { name: 'deck', composition: 'Deck', props: { seconds: 6, cards: [{ title: 'First', image: f('wide.png') }, { title: 'Second', line: 'A clip', video: f('clip.mp4'), at: 2 }, { title: 'Third', image: f('wide.png'), at: 4 }] } },
      { name: 'notes', composition: 'Notes', props: { seconds: 4, cover: ['hidden'], pages: [{ file: 'a.md', lines: ['# Plan', '- one hidden step', '- one test'], glow: 'one test', from: 'left' }, { lines: ['10:00 start', '10:05 done'], from: 'right' }] } },
    ]
    const listFile = path.join(dir, 'motion.json')
    fs.writeFileSync(listFile, JSON.stringify({ video: path.join(path.dirname(new URL(import.meta.url).pathname), '..', '..', '..', 'sample'), out: path.join(dir, 'out'), shots }))
    const log = console.log
    console.log = () => {}
    const publicDir = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'public')
    const listPublic = () => fs.readdirSync(publicDir, { recursive: true }).sort()
    const before = listPublic()
    try { assert.equal(await main([listFile, '--still']), true) } finally { console.log = log }
    const after = new Set(listPublic())
    assert.deepEqual(before.filter((f) => !after.has(f)), [], 'the public folder is linked into the bundle, and removing the bundle leaves it whole')
    for (const s of shots) {
      const png = path.join(dir, 'out', `${s.name}.draft.png`)
      assert.ok(fs.existsSync(png) && fs.statSync(png).size > 2000, `${s.name}: a still was written`)
    }
    // text stays off the edges at the last frame (Picture fills the frame, so it is left out)
    for (const name of ['lines', 'quote', 'deck', 'notes']) {
      const share = edgeInk(path.join(dir, 'out', `${name}.draft.png`))
      assert.ok(share < 0.01, `${name}: ${(share * 100).toFixed(1)}% of the outer 4% of the frame is drawn on`)
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('the render links the public folder into its bundle instead of copying it', () => {
  const src = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'render.mjs'), 'utf8')
  assert.match(src, /await bundle\(\{[^}]*symlinkPublicDir: true/)
})
