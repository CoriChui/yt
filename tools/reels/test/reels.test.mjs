// yt reels prep shorts/<name>/cut.json: what the owner needs to post a Short as an Instagram Reel from the phone. A caption
// from the Short's packaging.json, a 1080x1920 cover frame from its render and a checklist. No network, no API, no browser.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { loadConfig } from '../../core/lib/project.mjs'
import { reelsCaption, reelsChecklist } from '../lib/reels.mjs'
import { shortFolder } from '../../packaging/test/short-folder.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const yt = join(here, '..', '..', 'yt', 'yt.mjs')
const ffmpegOk = spawnSync('ffmpeg', ['-version']).status === 0
const { config } = loadConfig(null)

const DOC = {
  title: 'I Gave Orion One Prompt: Build a Harbour Town',
  intro: ['Orion built a whole harbour town from one sentence.', 'Roads, boats and lamp posts, all from one prompt.'],
  credits: ['Footage: Pexels creators'],
  link: 'https://youtu.be/abc123',
  hashtags: ['#AI', '#Orion', '#Shorts'],
  synthetic: { answer: 'no', why: 'All real footage.' },
}
const CUT = { name: 's', fps: 30, media: { m1: '~/Music/Make It - Real Heroes.mp3' }, beats: [{ scene: 'A', label: 'one', placeholder: 5 }] }

test('the caption is the intro, the credits and the hashtags; the link is left out', () => {
  assert.equal(reelsCaption(DOC), 'Orion built a whole harbour town from one sentence.\nRoads, boats and lamp posts, all from one prompt.\n\nFootage: Pexels creators\n\n#AI #Orion #Shorts\n')
})

const list = (cut, doc, extra = {}) => reelsChecklist({ doc, cut, config, files: { video: '/x/short.mp4', cover: '/x/reels/cover.png', caption: '/x/reels/caption.txt' }, ...extra })

test('the checklist names the three files and the cover step', () => {
  const t = list(CUT, DOC)
  assert.match(t, /\/x\/short\.mp4/)
  assert.match(t, /\/x\/reels\/cover\.png/)
  assert.match(t, /\/x\/reels\/caption\.txt/)
  assert.match(t, /cover/i)
  assert.doesNotMatch(t, /—/)
})

test('a beat marked synthetic puts the AI label step in, naming the beat', () => {
  const cut = { ...CUT, beats: [{ ...CUT.beats[0], synthetic: "a line in the owner's cloned voice" }] }
  const t = list(cut, DOC)
  assert.match(t, /AI label/)
  assert.match(t, /beat 1 "one" at 0:00/)
})

test('a packaging answer of yes puts the AI label step in even with no marked beat', () => {
  assert.match(list(CUT, { ...DOC, synthetic: { answer: 'yes', why: 'x' } }), /AI label/)
})

test('no synthetic media: the checklist says no label is needed', () => {
  assert.match(list(CUT, DOC), /no AI label/i)
})

test('music in the cut puts the safelist step in, naming the track and the account', () => {
  const cut = { ...CUT, music: [{ src: 'm1', from: 1, to: 1 }] }
  const t = list(cut, { ...DOC, reels: { handle: 'agent_devlog' } })
  assert.match(t, /safelist/i)
  assert.match(t, /Make It - Real Heroes/)
  assert.match(t, /agent_devlog/)
})

test('no music: the checklist says there is nothing to safelist', () => {
  assert.match(list(CUT, DOC), /no music.*nothing to safelist/i)
})

function prepared(over = {}, { video = true, doc } = {}) {
  const f = shortFolder({ doc: doc ?? { ...DOC, credits: undefined, ...over } })
  const exp = join(f.out, 'shorts', 'town', 'export')
  mkdirSync(exp, { recursive: true })
  if (video) assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x204060:s=1080x1920:r=30:d=3', '-pix_fmt', 'yuv420p', join(exp, 'town.mp4')]).status, 0)
  const run = (...a) => spawnSync(process.execPath, [yt, 'reels', ...a], { cwd: f.root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
  return { ...f, reels: join(f.out, 'shorts', 'town', 'reels'), runReels: run }
}

test('prep writes caption.txt, cover.png (1080x1920) and checklist.md next to the Short\'s outputs', { skip: !ffmpegOk && 'no ffmpeg' }, () => {
  const f = prepared()
  const r = f.runReels('prep', 'shorts/town/cut.json')
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.equal(readFileSync(join(f.reels, 'caption.txt'), 'utf8'), reelsCaption({ ...DOC, credits: undefined }))
  const p = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0:s=x', join(f.reels, 'cover.png')], { encoding: 'utf8' })
  assert.equal(p.stdout.trim(), '1080x1920')
  assert.match(readFileSync(join(f.reels, 'checklist.md'), 'utf8'), /town\.mp4/)
  assert.match(r.stdout, /caption\.txt/)
  assert.match(r.stdout, /cover\.png/)
  assert.match(r.stdout, /checklist\.md/)
})

test('prep takes --from for the render and --at for the cover frame', { skip: !ffmpegOk && 'no ffmpeg' }, () => {
  const f = prepared({}, { video: false })
  const other = join(f.dir, 'other.mp4')
  assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=red:s=1080x1920:r=30:d=4', '-pix_fmt', 'yuv420p', other]).status, 0)
  const r = f.runReels('prep', 'shorts/town/cut.json', '--from', other, '--at', '2.5')
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(readFileSync(join(f.reels, 'checklist.md'), 'utf8'), /other\.mp4/)
  assert.ok(existsSync(join(f.reels, 'cover.png')))
})

test('prep refuses a cover time past the end of the render', { skip: !ffmpegOk && 'no ffmpeg' }, () => {
  const f = prepared()
  const r = f.runReels('prep', 'shorts/town/cut.json', '--at', '9')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /9 s is past the end of the render/)
  assert.equal(existsSync(join(f.reels, 'cover.png')), false)
})

test('prep refuses a render that is not 9:16', { skip: !ffmpegOk && 'no ffmpeg' }, () => {
  const f = prepared({}, { video: false })
  const wide = join(f.dir, 'wide.mp4')
  assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=red:s=1280x720:r=30:d=2', '-pix_fmt', 'yuv420p', wide]).status, 0)
  const r = f.runReels('prep', 'shorts/town/cut.json', '--from', wide)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /1280x720.*9:16/)
})

test('prep with no render says where to export', () => {
  const f = prepared({}, { video: false })
  const r = f.runReels('prep', 'shorts/town/cut.json')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /no export folder|no \.mp4/)
})

test('prep refuses while the packaging file has problems, and prints them', () => {
  const f = prepared({ hashtags: ['#AI'] })
  const r = f.runReels('prep', 'shorts/town/cut.json')
  assert.equal(r.status, 1)
  assert.match(r.stdout + r.stderr, /hashtags: 1; want 3 to 6/)
  assert.equal(existsSync(join(f.reels, 'caption.txt')), false)
})

test('prep needs a Short', () => {
  const f = prepared()
  const r = f.runReels('prep', 'cut.json')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /not a Short/)
})

test('prep opens no network and starts no browser: it reads and writes files and runs ffmpeg', () => {
  const src = readFileSync(join(here, '..', 'reels.mjs'), 'utf8') + readFileSync(join(here, '..', 'lib', 'reels.mjs'), 'utf8')
  assert.doesNotMatch(src, /\bfetch\(|node:https?|node:net|playwright|puppeteer|graph\.facebook|instagram\.com/i)
})
