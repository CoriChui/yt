import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { classify, clean, keyLike } from '../lib/classify.mjs'
import { filmOf, filmsNear, sequences } from '../lib/frames.mjs'
import { scan, same } from '../lib/scan.mjs'
import { references, timelineSources } from '../lib/sources.mjs'
import { world } from './lib/fake.mjs'

const file = (rel, more = {}) => ({ rel, size: 1, mtimeMs: 1, link: false, ...more })
const run = (rels, { timeline = [], refs = [], dirs = [], cfg = {}, film = () => null, keptByShort = [] } = {}) => {
  const out = classify({
    files: rels.map((r) => (typeof r === 'string' ? file(r) : r)), cfg, film, abs: (r) => r,
    timeline: new Map(timeline.map((r) => [same(r), 'used by the timeline'])), refs: { files: new Set(refs.map(same)), dirs: new Set(dirs.map(same)) }, keptByShort: new Set(keptByShort.map(same)),
  })
  return (rel) => { const f = out.find((x) => x.rel === rel); return f.keep ? (f.upload ? 'keep+upload' : 'keep') : f.remove ? (f.upload ? 'upload' : 'delete') : 'stay' }
}

test('unsure means upload', () => {
  const l = run(['OBS 1.mp4', 'run/a.mp4', 'notes.md', 'capture/f_0001.png', 'review/x.mp4', 'export/a-final.mp4', 'motion/a.mp4', 'build/scripts/wall.py', 'build/scripts/a.png', 'preview/data.json', 'x/preview/a.mp4'])
  for (const r of ['OBS 1.mp4', 'run/a.mp4', 'notes.md', 'capture/f_0001.png', 'review/x.mp4', 'export/a-final.mp4', 'motion/a.mp4', 'build/scripts/wall.py', 'build/scripts/a.png', 'preview/data.json', 'x/preview/a.mp4']) assert.equal(l(r), 'upload', r)
})

test('tool places are rebuildable, at the top and in a Short', () => {
  const rels = ['preview/parts/a.mp4', 'build/cut-qa.log', 'build/music/a.wav', 'build/clip-sound/a.wav', 'silent/a.mp4', 'retimed/a.mp4', 'storyboard/a.jpg', 'shorts/one/preview/a.mov', 'motion/a.draft.mp4', 'shorts/one/motion/b.draft.mp4', 'app/node_modules/x/index.js']
  const l = run(rels)
  for (const r of rels) assert.equal(l(r), 'delete', r)
})

test('what a timeline or a list uses is uploaded wherever it is', () => {
  const l = run(['preview/rec.mp4', 'retimed/a.mp4', 'silent/Été.mp4', 'storyboard/pick/a.png', 'preview/b.mp4'], { timeline: ['retimed/A.mp4', 'silent/Été.mp4'], refs: ['preview/rec.mp4'], dirs: ['storyboard/pick', 'preview', ''] })
  for (const r of ['preview/rec.mp4', 'retimed/a.mp4', 'silent/Été.mp4', 'storyboard/pick/a.png']) assert.equal(l(r), 'upload', r)
  assert.equal(l('preview/b.mp4'), 'delete')
})

test('hidden files, key-like files, links and odd names stay; packages go', () => {
  const l = run(['.env', 'app/.git/config', 'app/.cache/node_modules/x.js', 'run/api-key.txt', 'run/id_rsa', 'run/prod.pem', 'a\nb.mp4', 'run/.DS_Store', file('run/link', { link: true }), file('a/node_modules/.bin/x', { link: true })])
  for (const r of ['.env', 'app/.git/config', 'app/.cache/node_modules/x.js', 'run/api-key.txt', 'run/id_rsa', 'run/prod.pem', 'a\nb.mp4', 'run/link']) assert.equal(l(r), 'stay', r)
  for (const r of ['run/.DS_Store', 'a/node_modules/.bin/x']) assert.equal(l(r), 'delete', r)
  assert.ok(!keyLike('run/keyboard.json') && !keyLike('motion/key-frame.mp4') && !keyLike('run/monkey.txt') && !keyLike('run/environment.md'))
  assert.ok(keyLike('run/my_secrets.yaml') && keyLike('x/token.json'))
})

test('the seven keep files, a folder with a slash at its end, a Short', () => {
  const rels = Array.from({ length: 7 }, (_, i) => `preview/keep ${i}.mp4`)
  const l = run([...rels, 'preview/gone.mp4', 'motion-src/a/b.mp4', 'shorts/one/cut.fcpxml', 'run/x.mp4', 'preview/keep 10.mp4'], { cfg: { keep: [...rels, './motion-src/'], keepShorts: ['one'] }, keptByShort: ['run/x.mp4'] })
  for (const r of rels) assert.equal(l(r), 'keep', r)
  for (const r of ['motion-src/a/b.mp4', 'shorts/one/cut.fcpxml', 'run/x.mp4']) assert.equal(l(r), 'keep+upload', r)
  for (const r of ['preview/gone.mp4', 'preview/keep 10.mp4']) assert.equal(l(r), 'delete', r)
})

test('the owner may call a folder rebuildable, but not what a timeline uses', () => {
  const l = run(['tmp/a.mp4', 'tmp/b.mp4', 'tmpx/c.mp4'], { cfg: { rebuildable: ['tmp/'] }, timeline: ['tmp/b.mp4'] })
  assert.deepEqual(['tmp/a.mp4', 'tmp/b.mp4', 'tmpx/c.mp4'].map(l), ['delete', 'upload', 'upload'])
})

test('a keep path climbs nowhere', () => {
  for (const p of ['..', '../x', '/x', '', '.', './', 'a/../..']) assert.throws(() => clean(p), undefined, p)
  assert.equal(clean('./a//b/'), 'a/b')
})

test('frames go only with their film', () => {
  const frames = Array.from({ length: 30 }, (_, i) => `t2/frames1/f_${String(i).padStart(4, '0')}.png`)
  const asked = []
  const film = (seq, films) => { asked.push(films.map((f) => f.rel)); return films[0]?.rel ?? null }
  let l = run([...frames, 't2/film1.mp4', 'other/film1.mp4'], { film })
  assert.deepEqual(asked, [['t2/film1.mp4']])
  assert.equal(l(frames[0]), 'delete')
  l = run([...frames, 'preview/film1.mp4'], { film })
  assert.equal(l(frames[0]), 'upload')
  l = run([...frames, 't2/film1.mp4'], { film, dirs: ['t2/frames1'] })
  assert.equal(l(frames[0]), 'upload')
  l = run([...frames, file('t2/film1.mp4', { link: true })], { film })
  assert.equal(l(frames[0]), 'upload')
})

test('a gap in the numbers, or a few pictures, is no sequence', () => {
  const mk = (n, skip) => Array.from({ length: n }, (_, i) => file(`a/f${i}.png`)).filter((_, i) => i !== skip)
  assert.equal(sequences(mk(30)).length, 1)
  assert.equal(sequences(mk(30, 12)).length, 0)
  assert.equal(sequences(mk(10)).length, 0)
  assert.deepEqual(filmsNear([file('a.mp4'), file('x/b.mp4'), file('x/y/c.mp4')], 'x/y/z').map((f) => f.rel), ['x/b.mp4', 'x/y/c.mp4'])
})

test('a film proves its frames by count and by picture (ffmpeg)', (t) => {
  const w = world(t)
  const dir = path.join(w.output, 'frames')
  fs.mkdirSync(dir)
  const ff = (...a) => { const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-nostdin', '-threads', '8', ...a], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr) }
  ff('-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=30', '-frames:v', '60', path.join(dir, 'f_%04d.png'))
  ff('-framerate', '30', '-i', path.join(dir, 'f_%04d.png'), '-c:v', 'libx264', '-crf', '12', '-pix_fmt', 'yuv420p', path.join(w.output, 'film.mp4'))
  ff('-f', 'lavfi', '-i', 'smptebars=size=640x360:rate=30', '-frames:v', '60', '-pix_fmt', 'yuv420p', path.join(w.output, 'other.mp4'))
  ff('-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=30', '-frames:v', '40', '-pix_fmt', 'yuv420p', path.join(w.output, 'short.mp4'))
  ff('-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30', '-frames:v', '60', '-pix_fmt', 'yuv420p', path.join(w.output, 'small.mp4'))
  const files = scan(w.output)
  const [seq] = sequences(files)
  const abs = (r) => path.join(w.output, r)
  assert.equal(filmOf(seq, [file('other.mp4'), file('short.mp4'), file('small.mp4')], abs), null)
  assert.equal(filmOf(seq, [file('other.mp4'), file('film.mp4')], abs), 'film.mp4')
})

test('scan follows no link and leaves the tool its own folder', (t) => {
  const w = world(t)
  w.out('a/b.mp4'); w.out('archive/plan.json', '{}'); w.home_('elsewhere/x.mp4', 'x'); w.out('x/archive/keep.txt')
  fs.symlinkSync(path.join(w.home, 'elsewhere'), path.join(w.output, 'away'))
  assert.deepEqual(scan(w.output).map((f) => [f.rel, f.link]), [['a/b.mp4', false], ['away', true], ['x/archive/keep.txt', false]])
})

test('timeline sources are decoded', () => {
  const xml = '<a src="file:///a/b%20c/d%26e.mp4"/><a src="file:///a/x&amp;y%25.mp4"/><a src=\'file://localhost/a/%D0%B6.mov\'/><a src="http://x/y.mp4"/><a src="file:///a/bad%zz.mp4"/>'
  assert.deepEqual(timelineSources(xml), ['/a/b c/d&e.mp4', '/a/x&y%.mp4', '/a/ж.mov', '/a/bad%zz.mp4'])
})

test('references find files and folders however a list spells them', (t) => {
  const w = world(t)
  w.out('a b.mp4'); w.out('f/x_0001.png'); w.put('kit/p.png', 'x')
  const r = references({ a: ['a b.mp4', { b: `file://${w.output}/a%20b.mp4` }], c: 'file:~/Movies/yt/my vid/a b.mp4', d: 'f/x_%04d.png', e: 'kit/p.png', g: 'kit/', h: 'no such' }, [w.root, w.output], w.home)
  assert.deepEqual([...r.files].sort(), [`${w.output}/a b.mp4`, `${w.root}/kit/p.png`])
  assert.deepEqual([...r.dirs].sort(), [`${w.output}/f`, `${w.root}/kit`])
})
