import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { clean, openIn, busy } from '../lib/clean.mjs'
import { buildPlan, manifestFile, planFile, planText, readPlan, writePlan } from '../lib/plan.mjs'
import { push } from '../lib/push.mjs'
import { restore } from '../lib/restore.mjs'
import { statusAll, statusOne } from '../lib/status.mjs'
import { memoryBucket, world } from './lib/fake.mjs'

const film = () => null
function setup(t, { archive, files } = {}) {
  const w = world(t, { archive })
  w.out('OBS 1.mp4'); w.out('retimed/a b.mp4'); w.out('retimed/spare.mp4'); w.out('preview/p.mp4'); w.out('export/x-final.mp4')
  w.out('.env', 'S=1')
  w.home_('Music/song.wav', 'song')
  w.fcpxml('cut.fcpxml', [path.join(w.output, 'retimed/a b.mp4'), path.join(w.home, 'Music/song.wav')])
  for (const f of files ?? []) w.out(f)
  w.put('cut.json', { beats: [] })
  w.ship()
  const bucket = memoryBucket(w.home)
  const ctx = { root: w.root, config: w.config, home: w.home, bucket, film }
  const plan = () => { const p = buildPlan(ctx); writePlan(w.output, p); return p }
  return Object.assign(w, {
    bucket, plan, ctx,
    push: (o) => push({ ...ctx, ...o }),
    clean: (o) => clean({ ...ctx, words: 'yes, clean it', isBusy: () => null, opened: () => null, ...o }),
    restore: (o) => restore({ ...ctx, ...o }),
    all: () => fs.readdirSync(w.output, { recursive: true }).filter((f) => !f.startsWith('archive') && fs.lstatSync(path.join(w.output, f)).isFile()).sort(),
  })
}
const ready = async (w) => { w.plan(); await w.push() }
const refuses = async (w, why, o) => {
  const before = w.all()
  await assert.rejects(w.clean(o), why)
  assert.deepEqual(w.all(), before)
}

test('the whole way: plan, push, clean, restore', async (t) => {
  const w = setup(t)
  const before = Object.fromEntries(w.all().map((f) => [f, fs.readFileSync(path.join(w.output, f), 'utf8')]))
  const p = w.plan()
  assert.deepEqual(p.counts, { ...p.counts, all: { ...p.counts.all, files: 7 }, stay: { ...p.counts.stay, files: 1 } })
  assert.equal(p.counts.keep.files + p.counts.remove.files + p.counts.stay.files, p.counts.all.files)
  await w.push()
  assert.deepEqual([...w.bucket.objects.keys()].sort(), ['Movies/yt/my vid/OBS 1.mp4', 'Movies/yt/my vid/archive/manifest.json', 'Movies/yt/my vid/cut.fcpxml', 'Movies/yt/my vid/export/x-final.mp4', 'Movies/yt/my vid/retimed/a b.mp4', 'Music/song.wav'])
  const r = await w.clean()
  assert.equal(r.files, 6)
  assert.deepEqual(w.all(), ['.env'])
  assert.equal(fs.existsSync(path.join(w.output, 'retimed')), false)
  assert.ok(fs.existsSync(path.join(w.home, 'Music/song.wav')))
  assert.match(fs.readFileSync(path.join(w.root, 'scratchpad.md'), 'utf8'), /removed 6 files.*Owner: "yes, clean it"/s)
  const back = await w.restore()
  assert.deepEqual([back.back, back.had, back.bad, back.different], [4, 1, [], []])
  for (const f of ['OBS 1.mp4', 'retimed/a b.mp4', 'cut.fcpxml', 'export/x-final.mp4']) assert.equal(fs.readFileSync(path.join(w.output, f), 'utf8'), before[f])
})

test('seven keep files are all there after clean, and a kept upload is in the bucket too', async (t) => {
  const keep = Array.from({ length: 7 }, (_, i) => `retimed/keep ${i}.mp4`)
  const w = setup(t, { archive: { keep: [...keep, 'src/'] }, files: [...keep, 'src/deep/a.mp4', 'retimed/keep.mp4'] })
  await ready(w)
  await w.clean()
  assert.deepEqual(w.all().filter((f) => f !== '.env'), [...keep, 'src/deep/a.mp4'].sort())
  assert.ok(w.bucket.objects.has(w.key('src/deep/a.mp4')))
})

test('a kept Short keeps its folder and what its lists and timeline use', async (t) => {
  const w = setup(t, { archive: { keepShorts: ['one'] }, files: ['shorts/one/a.mp4', 'shorts/two/b.mp4', 'run/used.mp4', 'run/listed.mp4', 'run/no.mp4'] })
  w.fcpxml('shorts/one/cut.fcpxml', [path.join(w.output, 'run/used.mp4')])
  w.put('shorts/one/cut.json', { beats: [{ src: 'run/listed.mp4' }] })
  w.put('shorts/two/cut.json', { beats: [{ src: 'run/no.mp4' }] })
  const p = w.plan()
  assert.match(planText(p), /shorts\/two\/cut.json: 1 files, NOT SHIPPED/)
  await w.push()
  await w.clean()
  assert.deepEqual(w.all(), ['.env', 'run/listed.mp4', 'run/used.mp4', 'shorts/one/a.mp4', 'shorts/one/cut.fcpxml'])
  const r = await w.restore({ short: 'two' })
  assert.equal(r.back, 2)
  assert.ok(w.has('shorts/two/b.mp4') && w.has('run/no.mp4') && !w.has('OBS 1.mp4'))
})

test('clean refuses', async (t) => {
  const w = setup(t, { archive: { keep: ['export'] } })
  await refuses(w, /no plan yet/)
  w.plan()
  await refuses(w, /not in the bucket/)
  await w.push()
  await refuses(w, /owner's words/, { words: '  ' })
  await refuses(w, /recording is running/, { recording: () => true })
  await refuses(w, /heavy job is running: render/, { isBusy: () => 'render' })
  await refuses(w, /works in the folder/, { opened: () => 'Resolve has x open' })
  let n = 0
  await refuses(w, /works in the folder/, { opened: () => (n++ ? 'Resolve has x open' : null) })
  fs.rmSync(path.join(w.root, 'measure/shipped.json'))
  await refuses(w, /no ship record/)
  await refuses(w, /no ship record/, { unshipped: ' ' })
  w.ship()
  const k = w.key('OBS 1.mp4')
  const was = w.bucket.objects.get(k)
  w.bucket.objects.set(k, Buffer.from('x'.repeat(was.length)))
  await refuses(w, /different in the bucket/)
  w.bucket.objects.delete(k)
  await refuses(w, /not in the bucket/)
  w.bucket.objects.set(k, was)
  w.bucket.noHash.add(k)
  await refuses(w, /no md5/)
  w.bucket.noHash.clear()
  const mk = w.key('archive/manifest.json')
  const man = w.bucket.objects.get(mk)
  w.bucket.objects.delete(mk)
  await refuses(w, /manifest/)
  w.bucket.objects.set(mk, man)
  const p = JSON.parse(fs.readFileSync(planFile(w.output), 'utf8'))
  fs.writeFileSync(planFile(w.output), JSON.stringify({ ...p, entries: p.entries.map((e) => ({ ...e, remove: true, keep: false })) }))
  await refuses(w, /changed by hand/)
  fs.writeFileSync(planFile(w.output), JSON.stringify(p))
  w.out('new.mp4')
  await refuses(w, /new.mp4 is new since the plan/)
  fs.rmSync(path.join(w.output, 'new.mp4'))
  fs.renameSync(path.join(w.output, 'export'), path.join(w.home, 'export'))
  await refuses(w, /gone since the plan|keep path/)
  fs.renameSync(path.join(w.home, 'export'), path.join(w.output, 'export'))
  w.config.archive.keep = []
  await refuses(w, /keep or rebuildable changed/)
  w.config.archive.keep = ['export']
  w.put('cut.json', { beats: [{ src: 'preview/p.mp4' }] })
  await refuses(w, /another label/)
  w.put('cut.json', { beats: [] })
  await w.clean({ unshipped: null })
  assert.deepEqual(w.all(), ['.env', 'export/x-final.mp4'])
})

test('a keep path that never was refuses', async (t) => {
  const w = setup(t, { archive: { keep: ['no such'] } })
  assert.match(planText(w.plan()), /KEEP PATH NOT FOUND: no such/)
  await w.push()
  await refuses(w, /keep path is not there: no such/)
})

test('a file that changed with the same size is not removed', async (t) => {
  const w = setup(t)
  await ready(w)
  const f = path.join(w.output, 'OBS 1.mp4')
  const st = fs.statSync(f)
  fs.writeFileSync(f, 'B'.repeat(st.size))
  fs.utimesSync(f, st.atime, st.mtime)
  await refuses(w, /changed since the plan|different in the bucket/)
})

test('a folder swapped for a link during the check: nothing outside is touched', async (t) => {
  const w = setup(t, { files: ['run/a.mp4'] })
  await ready(w)
  await assert.rejects(w.clean({ checked: () => {
    fs.renameSync(path.join(w.output, 'run'), path.join(w.home, 'run'))
    fs.symlinkSync(path.join(w.home, 'run'), path.join(w.output, 'run'))
  } }), /run\/a.mp4: its folder is a link now/)
  assert.ok(fs.existsSync(path.join(w.home, 'run/a.mp4')))
})

test('a file that changes after the check stops the clean, and it says how far it got', async (t) => {
  const w = setup(t, { files: ['zz.mp4'] })
  await ready(w)
  await assert.rejects(w.clean({ checked: () => w.out('zz.mp4', 'a new take') }), /stopped after \d+ files at zz.mp4/)
  assert.ok(w.has('zz.mp4'))
  assert.match(fs.readFileSync(path.join(w.root, 'scratchpad.md'), 'utf8'), /Stopped at zz.mp4/)
})

test('a missing keep file after clean is an error', async (t) => {
  const w = setup(t, { archive: { keep: ['export'] } })
  await ready(w)
  await assert.rejects(w.clean({ checked: () => fs.rmSync(path.join(w.output, 'export/x-final.mp4')) }), /keep files are missing: export\/x-final.mp4/)
})

test('push: a file that never arrives fails, a second push picks up only what is missing', async (t) => {
  const w = setup(t)
  w.plan()
  w.bucket.drop.add(w.key('OBS 1.mp4'))
  await assert.rejects(w.push(), /OBS 1.mp4: not in the bucket/)
  assert.equal(fs.existsSync(manifestFile(w.output)), false)
  w.bucket.drop.clear()
  w.bucket.copied.length = 0
  await w.push()
  assert.deepEqual(w.bucket.copied, [w.key('OBS 1.mp4'), w.key('archive/manifest.json')])
})

test('push never writes over a different object unless told', async (t) => {
  const w = setup(t)
  w.plan()
  w.bucket.objects.set(w.key('OBS 1.mp4'), Buffer.from('an older take'))
  await assert.rejects(w.push(), /something else, nothing was uploaded/)
  assert.deepEqual(w.bucket.copied, [])
  await w.push({ replace: true })
  assert.equal(w.bucket.objects.get(w.key('OBS 1.mp4')).toString(), 'bytes of OBS 1.mp4')
})

test('push refuses a stale plan and a recording', async (t) => {
  const w = setup(t)
  w.plan()
  await assert.rejects(w.push({ recording: () => true }), /recording/)
  w.out('late.mp4')
  await assert.rejects(w.push(), /late.mp4 is new/)
  assert.deepEqual(w.bucket.copied, [])
})

test('a second archive keeps the first one\'s files in the manifest, also from a fresh disk', async (t) => {
  const w = setup(t)
  await ready(w)
  await w.clean()
  w.out('OBS 2.mp4'); w.out('cut.fcpxml', w.bucket.objects.get(w.key('cut.fcpxml')).toString())
  fs.rmSync(manifestFile(w.output))
  const p = w.plan()
  await w.push()
  const m = JSON.parse(w.bucket.objects.get(w.key('archive/manifest.json')).toString())
  assert.ok(m.files[w.key('OBS 1.mp4')] && m.files[w.key('OBS 2.mp4')])
  assert.equal(m.pushes.length, 2)
  const again = w.plan()
  assert.match(planText(again), /1 files the timelines use are only in the bucket/)
  assert.equal(p.warnings.length, 1)
  fs.writeFileSync(manifestFile(w.output), '{"half')
  await assert.rejects(w.push(), /manifest does not read/)
})

test('restore leaves a different file alone and says so', async (t) => {
  const w = setup(t)
  await ready(w)
  await w.clean()
  w.out('OBS 1.mp4', 'something new')
  fs.rmSync(path.join(w.output, 'archive'), { recursive: true })
  const r = await w.restore()
  assert.deepEqual(r.different.map((d) => d.path), [w.key('OBS 1.mp4')])
  assert.equal(fs.readFileSync(path.join(w.output, 'OBS 1.mp4'), 'utf8'), 'something new')
  assert.equal(r.back, 3)
})

test('restore: a link in the path, a full disk, a dropped connection, a spoiled object', async (t) => {
  const w = setup(t, { files: ['run/a.mp4'] })
  await ready(w)
  await w.clean()
  await assert.rejects(w.restore({ free: () => 10 }), /the disk has/)
  fs.mkdirSync(path.join(w.home, 'away'))
  fs.symlinkSync(path.join(w.home, 'away'), path.join(w.output, 'run'))
  const pull = w.bucket.pull
  let n = 0
  w.bucket.pull = async (p) => { if (!n++) { await pull(p.slice(0, 1)); throw new Error('the connection dropped') } return pull(p) }
  const good = w.bucket.objects.get(w.key('OBS 1.mp4'))
  w.bucket.objects.set(w.key('OBS 1.mp4'), Buffer.from('x'.repeat(good.length)))
  const r = await w.restore()
  assert.deepEqual(r.different.map((d) => [d.path, d.why]), [[w.key('run/a.mp4'), 'a link is in its path']])
  assert.deepEqual(r.bad.map((d) => d.why), ['came back different'])
  assert.deepEqual(fs.readdirSync(path.join(w.home, 'away')), [])
  assert.ok(w.has('export/x-final.mp4'))
})

test('the output folder must be the video\'s own', (t) => {
  const w = setup(t)
  const bad = (output, more = {}) => assert.throws(() => buildPlan({ ...w.ctx, config: { ...w.config, paths: { ...w.config.paths, output } }, ...more }), /output folder/)
  bad(w.base)
  bad(w.home)
  bad(path.join(w.base, 'none'))
  bad(path.join(w.output, 'retimed'))
  bad(w.output, { root: path.join(w.output, 'retimed') })
  fs.symlinkSync(path.join(w.home, 'Music'), path.join(w.base, 'linked'))
  bad(path.join(w.base, 'linked'))
})

test('a list that does not read stops the plan', (t) => {
  const w = setup(t)
  w.put('motion.json', '{"half')
  assert.throws(() => w.plan(), /can't read motion.json/)
})

test('a missing timeline source is named, a source outside home is not uploaded', (t) => {
  const w = setup(t)
  w.fcpxml('cut.fcpxml', [path.join(w.output, 'gone.mp4'), '/usr/share/dict/words', path.join(w.home, '.ssh/id_rsa')])
  w.home_('.ssh/id_rsa', 'x')
  const p = w.plan()
  assert.deepEqual(p.extras, [])
  assert.match(planText(p), /neither on the disk nor in the bucket: .*gone.mp4/)
  assert.match(planText(p), /outside the home folder, not uploaded: \/usr/)
  assert.match(planText(p), /never uploaded.*id_rsa/)
  assert.ok(!planText(p).includes('S=1'))
})

test('status reads only', async (t) => {
  const w = setup(t)
  const before = fs.readdirSync(w.output, { recursive: true }).sort()
  assert.match(statusOne({ ...w.ctx }), /on disk, nothing in the bucket\n.*can be freed/)
  assert.match(statusAll({ config: w.config }), /my vid: .*no plan yet/)
  assert.deepEqual(fs.readdirSync(w.output, { recursive: true }).sort(), before)
  await ready(w)
  assert.match(statusAll({ config: w.config }), /in the bucket \(\$0\.00 a month\), .* can be freed by the plan of/)
  assert.ok(readPlan(w.output))
})

test('busy: a lock of a live process or nobody counts, a dead one does not', (t) => {
  const w = world(t)
  const env = { YT_RENDER_LOCK: path.join(w.home, 'lock'), YT_HEAVY_LOCK: path.join(w.home, 'slots') }
  const b = (alive) => busy({ env, home: w.home, alive: () => alive })
  assert.equal(b(true), null)
  w.home_('slots/slot-0/owner.json', { pid: 99999, what: 'draft' })
  assert.match(b(true), /draft, pid 99999/)
  assert.equal(b(false), null)
  fs.mkdirSync(path.join(w.home, 'lock'))
  assert.match(b(false), /no owner/)
})

test('openIn: an open file counts, a shell standing in the folder does not', () => {
  const run = (stdout) => () => ({ stdout })
  assert.equal(openIn('/v/x', run('p1\ncResolve\nfcwd\nn/v/x\nf3\nn/v/xy/a.mp4\n')), null)
  assert.match(openIn('/v/x', run('p1\ncResolve\nf3\nn/v/x/a.mp4\n')), /Resolve has \/v\/x\/a.mp4 open/)
  assert.throws(() => openIn('/v/x', run('')), /lsof did not run/)
})
