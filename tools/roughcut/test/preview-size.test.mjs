import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { ffFixture } from '../../core/test/ff-fixture.mjs'
import { loadConfig } from '../../core/lib/project.mjs'
import { preview, previewSize } from '../preview.mjs'

const has = (cmd) => spawnSync(cmd, ['-version']).status === 0

test('a landscape cut keeps the 16:9 preview size it always had', () => {
  assert.deepEqual(previewSize({ width: 3840, height: 2160 }), { width: 1920, height: 1080 })
  assert.deepEqual(previewSize({ width: 1440, height: 1080 }), { width: 1920, height: 1080 })
  assert.deepEqual(previewSize({ width: 3840, height: 2160 }, 720), { width: 1280, height: 720 })
})

test('a portrait cut previews at its own aspect, 1080 wide', () => {
  assert.deepEqual(previewSize({ width: 1080, height: 1920 }), { width: 1080, height: 1920 })
  assert.deepEqual(previewSize({ width: 1080, height: 1920 }, 540), { width: 540, height: 960 })
})

test('a portrait preview file is 1080x1920 and its parts are not shared with a landscape preview', { skip: !has('ffmpeg') && 'no ffmpeg', timeout: 120000 }, () => {
  // a 320x180 clip, one 2 s beat; the same beat in a 1080x1920 cut and a 3840x2160 cut, in two output folders
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-prev-size-')))
  const clip = path.join(dir, 'clip.mp4')
  ffFixture(['-f', 'lavfi', '-i', 'color=c=0x202030:s=320x180:r=30:d=3', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', '3', '-shortest', '-pix_fmt', 'yuv420p', '-c:a', 'aac', clip])
  const keys = {}
  for (const [name, width, height] of [['tall', 1080, 1920], ['wide', 3840, 2160]]) {
    const root = path.join(dir, name)
    fs.mkdirSync(root)
    fs.writeFileSync(path.join(root, 'video.json'), JSON.stringify({ slug: name, title: name, pitch: { id: 'p1' }, paths: { outputBase: path.join(dir, 'Movies') } }))
    const raw = { name, fps: 30, width, height, media: { A: clip }, beats: [{ label: 'One', src: 'A', in: 0, dur: 2 }] }
    const file = path.join(root, 'cut.json')
    fs.writeFileSync(file, JSON.stringify(raw))
    const config = loadConfig(root).config
    const out = path.join(dir, `${name}.mp4`)
    preview({ root, config, file, raw }, { out, voiceless: true, musicBed: false })
    keys[name] = fs.readdirSync(path.join(config.paths.output, 'preview', 'parts')).filter((f) => f.endsWith('.mov'))
    if (name === 'tall') {
      const p = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', out], { encoding: 'utf8' })
      assert.equal(p.stdout.trim(), '1080,1920')
    }
  }
  assert.equal(keys.tall.length, 1)
  assert.equal(keys.wide.length, 1)
  assert.notEqual(keys.tall[0], keys.wide[0])
})
