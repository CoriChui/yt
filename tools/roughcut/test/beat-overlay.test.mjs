// A beat's overlay (kinetic type): a transparent clip on its own video track over the beat, `at` seconds into the beat.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { ffFixture } from '../../core/test/ff-fixture.mjs'
import { loadConfig } from '../../core/lib/project.mjs'
import { validate } from '../../core/lib/validate.mjs'
import { readCut } from '../lib/cut.mjs'
import { beatHashes } from '../lib/cut-hash.mjs'
import { buildFcpxml } from '../lib/fcpxml.mjs'
import { lint } from '../lib/lint.mjs'
import { importFile } from '../lib/resolve.mjs'
import { preview } from '../preview.mjs'

const { config } = loadConfig(null)
const has = cmd => spawnSync(cmd, ['-version']).status === 0
const raw = over => ({
  name: 'ov', fps: 60, width: 3840, height: 2160,
  media: { A: '/m/a.mp4', K: '/m/kc.mov' },
  beats: [
    { label: 'One', src: 'A', in: 0, dur: 2 },
    { label: 'Two', src: 'A', in: 10, dur: 4, speed: 0.5, ...over },
  ],
})
const probes = { A: { width: 3840, height: 2160, fps: 60, durationSec: 100 }, K: { width: 3840, height: 2160, fps: 60, durationSec: 2 } }

test('overlay: readCut keeps src and at; a bad shape or a key not in media is a problem', () => {
  assert.deepEqual(readCut(raw({ overlay: { src: 'K', at: 1.5 } })).beats[1].overlay, { src: 'K', atSec: 1.5 })
  assert.equal(readCut(raw()).beats[1].overlay, undefined)
  assert.throws(() => readCut(raw({ overlay: { src: 'Z', at: 1 } })), /beat 2 "Two".*overlay src "Z" is not in media/)
  assert.throws(() => readCut(raw({ overlay: { src: 'K', at: -1 } })), /overlay must be/)
  assert.deepEqual(validate('cut', raw({ overlay: { src: 'K', at: 1 } })), [])
  assert.notDeepEqual(validate('cut', raw({ overlay: { src: 'K', at: 1, x: 2 } })), [])
})

test('overlay: the timeline hangs it on its beat, at frames into the beat, on lane 1 named Kinetic type', () => {
  // beat 2 plays from its source frame 600; the build has already turned its speed into a 480-frame clip from 0
  const c = readCut(raw({ overlay: { src: 'K', at: 1.5 } }))
  const { xml } = buildFcpxml(c, probes)
  assert.match(xml, /<asset id="r5" name="kc.mov" start="0s" duration="120\/60s" hasVideo="1" format="r4">/)
  assert.match(xml, /<asset-clip ref="r5" lane="1" name="Kinetic type" offset="690\/60s" start="0s" duration="120\/60s"\/>/)
  // over the temporary captions it goes one lane up
  const caps = { file: '/m/caps.mov', sec: 10, width: 3840, height: 2160, fps: 60 }
  assert.match(buildFcpxml(c, probes, caps).xml, /lane="2" name="Kinetic type"/)
  // a clip longer than what is left of the beat is cut at the beat's end
  const late = buildFcpxml(readCut(raw({ overlay: { src: 'K', at: 3 } })), probes).xml
  assert.match(late, /name="Kinetic type" offset="780\/60s" start="0s" duration="60\/60s"/)
  // no overlay: no asset, ids as before
  assert.doesNotMatch(buildFcpxml(readCut(raw()), probes).xml, /Kinetic type|kc\.mov/)
})

test('overlay: lint names a clip that runs past its beat, on the beat timeline length', () => {
  const fileSec = f => (f === '/m/kc.mov' ? 2 : null)
  // beat 2 is 4 s at speed 0.5: 8 s on the timeline
  assert.deepEqual(lint(raw({ overlay: { src: 'K', at: 6 } }), { config, musicFileSec: fileSec }).problems.filter(p => /overlay/.test(p)), [])
  const over = lint(raw({ overlay: { src: 'K', at: 6.5 } }), { config, musicFileSec: fileSec }).problems.filter(p => /overlay/.test(p))
  assert.equal(over.length, 1)
  assert.match(over[0], /^beat 2 "Two" .*overlay "K" runs 0\.50 s past the beat's end/)
  assert.match(lint(raw({ overlay: { src: 'K', at: 9 } }), { config, musicFileSec: fileSec }).problems.join('\n'), /starts at 9 s, after the beat ends/)
  assert.match(lint(raw({ overlay: { src: 'Z', at: 1 } }), { config, musicFileSec: fileSec }).problems.join('\n'), /overlay src "Z" is not in media/)
})

test('overlay: the cut hash counts it only once set', () => {
  const plain = beatHashes(raw())
  const withIt = beatHashes(raw({ overlay: { src: 'K', at: 1 } }))
  assert.equal(plain[0], withIt[0])
  assert.notEqual(plain[1], withIt[1])
  assert.notEqual(withIt[1], beatHashes(raw({ overlay: { src: 'K', at: 2 } }))[1])
})

test('overlay: the Resolve hand-off names the track', () => {
  const lua = importFile({ fcpxml: '/x.fcpxml', timelineName: 't', markers: [], report: '/r.txt', videoTrackNames: { 2: 'Kinetic type' } })
  assert.match(lua, /videoTrackNames = \{ \[2\] = "Kinetic type" \},/)
  assert.match(importFile({ fcpxml: '/x.fcpxml', timelineName: 't', markers: [], report: '/r.txt' }), /videoTrackNames = \{\s*\},/)
})

test('overlay: the preview draws it over the beat from at, and only there', { skip: !has('ffmpeg') && 'no ffmpeg', timeout: 120000 }, () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-beat-overlay-')))
  const clip = path.join(dir, 'clip.mp4')
  const card = path.join(dir, 'card.mov')
  // a black clip whose start time is not 0 (as a real render's often is), and a 0.5 s white box with alpha
  ffFixture(['-f', 'lavfi', '-i', 'color=c=black:s=320x180:r=30:d=3', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', '3', '-shortest', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-output_ts_offset', '1.3', clip])
  ffFixture(['-f', 'lavfi', '-i', 'color=c=white@1.0:s=320x180:r=30:d=0.5,format=rgba', '-c:v', 'prores_ks', '-profile:v', '4444', '-pix_fmt', 'yuva444p10le', card])
  const root = path.join(dir, 'v')
  fs.mkdirSync(root)
  fs.writeFileSync(path.join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'v', pitch: { id: 'p1' }, paths: { outputBase: path.join(dir, 'Movies') } }))
  const cut = { name: 'v', fps: 30, width: 1920, height: 1080, media: { A: clip, K: card }, beats: [{ label: 'One', src: 'A', in: 0, dur: 2, overlay: { src: 'K', at: 1 } }] }
  const file = path.join(root, 'cut.json')
  fs.writeFileSync(file, JSON.stringify(cut))
  const out = path.join(dir, 'p.mp4')
  preview({ root, config: loadConfig(root).config, file, raw: cut }, { out, voiceless: true, musicBed: false })
  const luma = t => {
    const r = spawnSync('ffmpeg', ['-v', 'error', '-ss', String(t), '-i', out, '-frames:v', '1', '-vf', 'crop=64:64:(iw-64)/2:(ih-64)/2,scale=1:1,format=gray', '-f', 'rawvideo', '-'], { encoding: 'buffer' })
    return r.stdout[0]
  }
  assert.ok(luma(0.5) < 40, `before at: ${luma(0.5)}`)
  assert.ok(luma(1.2) > 200, `inside the card: ${luma(1.2)}`)
  assert.ok(luma(1.8) < 40, `after the card ends: ${luma(1.8)}`)
})
