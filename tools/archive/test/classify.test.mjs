import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { classify, clean, keyLike } from '../lib/classify.mjs'
import { scan, same } from '../lib/scan.mjs'
import { listValues, references, timelineSources } from '../lib/sources.mjs'
import { world } from './lib/fake.mjs'

const file = (rel, more = {}) => ({ rel, size: 1, mtimeMs: 1, link: false, ...more })
const run = (rels, { timeline = [], refs = [], dirs = [], cfg = {}, known = [], keptByShort = [] } = {}) => {
  const out = classify({
    files: rels.map((r) => (typeof r === 'string' ? file(r) : r)), cfg, known: new Set(known.map(same)),
    timeline: new Map(timeline.map((r) => [same(r), 'used by the timeline'])), refs: { files: new Set(refs.map(same)), dirs: new Set(dirs.map(same)) }, keptByShort: new Set(keptByShort.map(same)),
  })
  return (rel) => { const f = out.find((x) => x.rel === rel); return f.keep ? (f.upload ? 'keep+upload' : 'keep') : f.remove ? (f.upload ? 'upload' : 'delete') : 'stay' }
}

const HASH = '0123456789abcdef'

test('unsure means upload, also in a folder a tool writes', () => {
  const rels = ['OBS 1.mp4', 'run/a.mp4', 'notes.md', 'capture/f_0001.png', 'review/x.mp4', 'export/a-final.mp4', 'motion/a.mp4', 'motion/a.draft.mp4', 'build/scripts/wall.py', 'build/a.png', 'preview/data.json', 'preview/take.mp4', 'preview/parts/hand.mp4', 'retimed/a.mp4', 'silent/a.mp4', 'storyboard/a.jpg', 'x/preview/parts/joined.mp4', `x/preview/parts/${HASH}.mp4`, 'shorts/preview/parts/joined.mp4', 'run.log', 'x/node_modules']
  const l = run(rels)
  for (const r of rels) assert.equal(l(r), 'upload', r)
})

test('only pieces the preview and the captions make, by their exact names, go without an upload', () => {
  const rels = [`preview/parts/${HASH}.mov`, `preview/parts/${HASH}.mp4`, 'preview/parts/joined.mp4', 'preview/parts/music-bed.wav', 'preview/parts/sfx-bed-nocues.wav', 'preview/captions-overlay.mov', 'preview/captions-overlay-0a1b2c3d.mov', `shorts/one/preview/parts/${HASH}.mov`, 'app/node_modules/x/index.js']
  const l = run(rels)
  for (const r of rels) assert.equal(l(r), 'delete', r)
})

test('what a timeline or a list uses, or an earlier push uploaded, is uploaded wherever it is', () => {
  const part = (n) => `preview/parts/${n.repeat(16)}.mp4`
  const rels = [part('a'), part('b'), part('c'), part('d'), 'shorts/one/preview/parts/joined.mp4', 'run/node_modules/rec.mp4', 'run/node_modules/other.mp4']
  const l = run(rels, { timeline: [part('A'), 'run/node_modules/rec.mp4'], refs: [part('b')], known: [part('c')], dirs: ['preview', 'preview/parts', '', 'shorts', 'shorts/one', 'shorts/one/preview'] })
  for (const r of [part('a'), part('b'), part('c'), 'run/node_modules/rec.mp4']) assert.equal(l(r), 'upload', r)
  for (const r of [part('d'), 'shorts/one/preview/parts/joined.mp4', 'run/node_modules/other.mp4']) assert.equal(l(r), 'delete', r)
  assert.equal(run(['x/node_modules/y/a.mp4'], { dirs: ['x/node_modules/y'] })('x/node_modules/y/a.mp4'), 'upload')
})

test('hidden files, key-like files, links and odd names stay; packages go', () => {
  const stay = ['.env', 'app/.git/config', 'app/.cache/node_modules/x.js', 'run/api-key.txt', 'run/id_rsa', 'run/prod.pem', 'a\nb.mp4', file('run/link', { link: true }), file('run/node_modules', { link: true })]
  const go = ['run/.DS_Store', file('a/node_modules/.bin/x', { link: true })]
  const l = run([...stay, ...go])
  for (const r of stay) assert.equal(l(r.rel ?? r), 'stay', r.rel ?? r)
  for (const r of go) assert.equal(l(r.rel ?? r), 'delete', r.rel ?? r)
  assert.equal(run(['run/api-key.txt'], { timeline: ['run/api-key.txt'] })('run/api-key.txt'), 'stay')
})

test('a name that says key', () => {
  for (const n of ['secrets/prod.txt', 'service-account.json', 'run/accessToken.json', 'apikey.log', 'api-key.log', 'secrets.log', 'client_secret_1.json', 'keys/stripe.txt', 'oauth.json', 'cookies.sqlite', 'session.json', 'id_rsa.bak', 'aws-creds.txt', 'SECRET_KEY', 'passwd.txt', 'auth.json', 'storageState.json', 'run/my_secrets.yaml', 'x/token.json', 'x.keychain-db']) assert.ok(keyLike(n), n)
  for (const n of ['run/keyboard.json', 'motion/key-frame.mp4', 'run/monkey.txt', 'run/environment.md', 'src/tokenizer.py', 'src/keys.ts', 'tokens/a.mp4']) assert.ok(!keyLike(n), n)
})

test('the seven keep files, a folder with a slash at its end, a Short', () => {
  const part = (i) => `preview/parts/${String(i).repeat(16)}.mp4`
  const rels = Array.from({ length: 7 }, (_, i) => part(i))
  const l = run([...rels, part(8), 'motion-src/a/b.mp4', 'shorts/one/cut.fcpxml', 'run/x.mp4', 'motion-src2/a.mp4'], { cfg: { keep: [...rels, './motion-src/'], keepShorts: ['one'] }, keptByShort: ['run/x.mp4'] })
  for (const r of rels) assert.equal(l(r), 'keep', r)
  for (const r of ['motion-src/a/b.mp4', 'shorts/one/cut.fcpxml', 'run/x.mp4']) assert.equal(l(r), 'keep+upload', r)
  assert.equal(l(part(8)), 'delete')
  assert.equal(l('motion-src2/a.mp4'), 'upload')
})

test('a keep path climbs nowhere', () => {
  for (const p of ['..', '../x', '/x', '', '.', './', 'a/../..']) assert.throws(() => clean(p), undefined, p)
  assert.equal(clean('./a//b/'), 'a/b')
})

test('scan follows no link and leaves out only the tool\'s own two files', (t) => {
  const w = world(t)
  w.out('a/b.mp4'); w.out('archive/plan.json', '{}'); w.out('archive/manifest.json.12.tmp', '{}'); w.out('archive/old.mp4'); w.home_('elsewhere/x.mp4', 'x'); w.out('x/archive/keep.txt')
  fs.symlinkSync(path.join(w.home, 'elsewhere'), path.join(w.output, 'away'))
  assert.deepEqual(scan(w.output).map((f) => [f.rel, f.link]), [['a/b.mp4', false], ['archive/old.mp4', false], ['away', true], ['x/archive/keep.txt', false]])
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

test('a list names files in its keys too, and one that is not JSON still names them', (t) => {
  const w = world(t)
  w.out('a b.mp4')
  const at = (v) => [...references(v, [w.output], w.home).files]
  assert.deepEqual(at({ 'a b.mp4': 1 }), [`${w.output}/a b.mp4`])
  assert.deepEqual(at(listValues('{ // a comment\n "x": "a b.mp4" }', false)), [`${w.output}/a b.mp4`])
  assert.equal(listValues('{"half', true), null)
})

test('finals only keeps and uploads the finals of the video and its Shorts and deletes the rest, keys and locked files stay', () => {
  const finals = ['export/a.mp4', 'packaging/t.png', 'measure/7d.json', 'reels/c.png', 'shorts/one/export/one.mp4', 'shorts/one/reels/c.png']
  const gone = ['OBS 1.mp4', 'clips/a.mp4', 'preview/parts/joined.mp4', 'cut.fcpxml', 'run/used.mp4', '.build/x.json', 'shorts/one/clips/a.mp4', 'export/sub/x.mp4']
  const l = run([...finals, ...gone, 'secrets.txt', file('voice/t.wav', { locked: true }), 'kept/x.mp4'], { cfg: { finalsOnly: true, keep: ['kept'] }, timeline: ['run/used.mp4'], refs: ['clips/a.mp4'] })
  for (const r of finals) assert.equal(l(r), 'keep+upload', r)
  for (const r of gone) assert.equal(l(r), 'delete', r)
  assert.equal(l('secrets.txt'), 'stay')
  assert.equal(l('voice/t.wav'), 'stay')
  assert.equal(l('kept/x.mp4'), 'keep+upload')
})

test('a locked file is uploaded but never removed in the normal archive', () => {
  assert.equal(run([file('voice/t.wav', { locked: true })])('voice/t.wav'), 'stay')
})
