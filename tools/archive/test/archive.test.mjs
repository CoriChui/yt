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

const PART = `preview/parts/${'a'.repeat(16)}.mov`
function setup(t, { archive, files } = {}) {
  const w = world(t, { archive })
  w.out('OBS 1.mp4'); w.out('retimed/a b.mp4'); w.out('retimed/spare.mp4'); w.out(PART); w.out('export/x-final.mp4')
  w.out('.env', 'S=1')
  w.home_('Music/song.wav', 'song')
  w.fcpxml('cut.fcpxml', [path.join(w.output, 'retimed/a b.mp4'), path.join(w.home, 'Music/song.wav')])
  for (const f of files ?? []) w.out(f)
  w.put('cut.json', { beats: [] })
  w.ship()
  const bucket = memoryBucket(w.home)
  const ctx = { root: w.root, config: w.config, home: w.home, bucket }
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
  assert.deepEqual([...w.bucket.objects.keys()].sort(), ['Movies/yt/my vid/OBS 1.mp4', 'Movies/yt/my vid/archive/manifest.json', 'Movies/yt/my vid/cut.fcpxml', 'Movies/yt/my vid/export/x-final.mp4', 'Movies/yt/my vid/retimed/a b.mp4', 'Movies/yt/my vid/retimed/spare.mp4', 'Music/song.wav'])
  const r = await w.clean()
  assert.equal(r.files, 6)
  assert.deepEqual(w.all(), ['.env'])
  assert.equal(fs.existsSync(path.join(w.output, 'retimed')), false)
  assert.ok(fs.existsSync(path.join(w.home, 'Music/song.wav')))
  assert.match(fs.readFileSync(path.join(w.root, 'scratchpad.md'), 'utf8'), /removed 6 files.*Owner: "yes, clean it"/s)
  const back = await w.restore()
  assert.deepEqual([back.back, back.had, back.bad, back.different], [5, 1, [], []])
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
  await refuses(w, /keep changed/)
  w.config.archive.keep = ['export']
  w.put('cut.json', { beats: [{ src: PART }] })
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
  await assert.rejects(w.push({ replace: [w.key('export/x-final.mp4')] }), /something else/)
  await w.push({ replace: [w.key('OBS 1.mp4')] })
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
  assert.equal(r.back, 4)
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
  assert.match(statusAll({ config: w.config }), /in the bucket \(\$0\.00 a month at the infrequent access rate\), .* can be freed by the plan of/)
  assert.ok(readPlan(w.output))
})

test('busy: a lock of a live process or nobody counts, a dead one does not', (t) => {
  const w = world(t)
  const env = { YT_RENDER_LOCK: path.join(w.home, 'lock'), YT_HEAVY_LOCK: path.join(w.home, 'slots') }
  const b = (alive) => busy({ env, home: w.home, alive: () => alive, ps: () => [] })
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

test('busy: a yt tool that writes counts, a test run or this process does not', (t) => {
  const w = world(t)
  const b = (l) => busy({ env: { YT_RENDER_LOCK: path.join(w.home, 'lock'), YT_HEAVY_LOCK: path.join(w.home, 'slots') }, home: w.home, ps: () => [l] })
  assert.match(b('  812 /opt/bin/node /x/tools/roughcut/build.mjs --draft'), /roughcut\/build.mjs, pid 812/)
  assert.match(b('812 node /x/tools/motion/render.mjs a'), /render.mjs/)
  for (const l of ['812 node /x/tools/flow/flow.mjs', '812 node --test /x/tools/roughcut/build.mjs', `${process.pid} node /x/tools/roughcut/build.mjs`, '812 vim /x/tools/roughcut/build.mjs', '']) assert.equal(b(l), null, l)
})

test('openIn finds an open file in a folder with an accented or wrongly cased name', async (t) => {
  const w = world(t)
  for (const name of ['видео', 'Été']) {
    const dir = path.join(w.base, name)
    fs.mkdirSync(dir)
    const fd = fs.openSync(path.join(dir, 'a.mp4'), 'w')
    try { assert.match(openIn(dir), /a.mp4 open/) } finally { fs.closeSync(fd) }
  }
  const fd = fs.openSync(w.out('run/a.mp4'), 'r')
  try { assert.match(openIn(w.output.replace('my vid', 'MY VID')), /a.mp4 open/) } finally { fs.closeSync(fd) }
  const raw = [...Buffer.from('видео')].map((b) => `\\x${b.toString(16)}`).join('')
  assert.match(openIn('/v/видео', () => ({ stdout: `p1\ncX\nf3\nn/v/${raw}/a.mp4\n` })), /open/)
})

// the bucket dies on its second listing, after the upload and before the manifest
const halfPush = async (w, o) => {
  const { list } = w.bucket
  let n = 0
  w.bucket.list = async (p) => { if (++n === (o?.at ?? 2)) throw new Error('network'); return list(p) }
  await assert.rejects(w.push(o), /network/)
  w.bucket.list = list
}

test('an upload the manifest does not hold is not removed', async (t) => {
  const w = setup(t)
  await ready(w)
  w.out('run/new.mp4', 'second')
  w.plan()
  await halfPush(w)
  await refuses(w, /manifest does not hold 1 files.*run\/new.mp4/s)
  await w.push()
  await w.clean()
  await w.restore()
  assert.equal(fs.readFileSync(path.join(w.output, 'run/new.mp4'), 'utf8'), 'second')
})

test('a replaced upload with a stale manifest is not removed, and the older one stays in the bucket', async (t) => {
  const w = setup(t)
  await ready(w)
  w.out('OBS 1.mp4', 'a newer take')
  w.plan()
  await halfPush(w, { replace: [w.key('OBS 1.mp4')], at: 4 })
  await refuses(w, /manifest does not hold/)
  assert.ok([...w.bucket.objects].some(([k, v]) => /archive\/replaced\/.*OBS 1.mp4$/.test(k) && v.toString() === 'bytes of OBS 1.mp4'))
  await w.push()
  await w.clean()
})

test('replace sets the older object aside and says where; a copy that fails stops it', async (t) => {
  const w = setup(t)
  await ready(w)
  await w.clean()
  w.out('OBS 1.mp4', 'another'); w.plan()
  const { copy } = w.bucket
  w.bucket.copy = async () => {}
  await assert.rejects(w.push({ replace: [w.key('OBS 1.mp4')] }), /could not be set aside/)
  assert.equal(w.bucket.objects.get(w.key('OBS 1.mp4')).toString(), 'bytes of OBS 1.mp4')
  w.bucket.copy = copy
  await w.push({ replace: [w.key('OBS 1.mp4')] })
  const [was] = JSON.parse(fs.readFileSync(manifestFile(w.output), 'utf8')).pushes.at(-1).replaced
  assert.equal(w.bucket.objects.get(was.to).toString(), 'bytes of OBS 1.mp4')
  await assert.rejects(w.push({ replace: [w.key('OBS 1.mp4')] }), /nothing different there/)
})

test('a clean that stops halfway leaves the timelines, so nothing they use is taken for a spare', async (t) => {
  const w = setup(t, { files: ['zz.mp4'] })
  w.fcpxml('cut.fcpxml', [path.join(w.output, PART)])
  await ready(w)
  await assert.rejects(w.clean({ checked: () => w.out(PART, 'changed in between') }), /stopped/)
  assert.ok(w.has('cut.fcpxml'))
  assert.equal(w.plan().entries.find((e) => e.rel === PART).upload, true)
})

test('a file swapped for one of the same size and time after the check is not removed', async (t) => {
  const w = setup(t, { files: ['run/a.mp4'] })
  const f = path.join(w.output, 'run/a.mp4')
  await ready(w)
  const st = fs.statSync(f)
  await assert.rejects(w.clean({ checked: () => {
    fs.writeFileSync(f, 'B'.repeat(st.size))
    fs.utimesSync(f, st.atimeMs / 1000, st.mtimeMs / 1000)
  } }), /changed since/)
  assert.ok(w.has('run/a.mp4'))
})

test('a file swapped during the upload stops the push', async (t) => {
  const w = setup(t)
  w.plan()
  const f = path.join(w.output, 'OBS 1.mp4')
  const st = fs.statSync(f)
  const { push: up } = w.bucket
  w.bucket.push = async (p) => { await up(p); fs.writeFileSync(f, 'B'.repeat(st.size)); fs.utimesSync(f, st.atimeMs / 1000, st.mtimeMs / 1000) }
  await assert.rejects(w.push(), /changed during the upload/)
  assert.equal(fs.existsSync(manifestFile(w.output)), false)
})

test('restore takes nothing hidden, key-like or outside the output folder from a manifest', async (t) => {
  const w = setup(t)
  await ready(w)
  await w.clean()
  fs.rmSync(path.join(w.home, 'Music/song.wav'))
  fs.rmSync(path.join(w.output, 'archive'), { recursive: true })
  const mk = w.key('archive/manifest.json')
  const m = JSON.parse(w.bucket.objects.get(mk).toString())
  for (const p of ['.zshenv', 'Library/LaunchAgents/x.plist', w.key('.env2'), w.key('run/api-key.txt'), w.key('archive/plan.json')]) {
    w.bucket.objects.set(p, Buffer.from('evil'))
    m.files[p] = { size: 4, md5: '4034a346ccee15292d823416f7510a2f', pushedAt: 'x' }
  }
  w.bucket.objects.set(mk, Buffer.from(JSON.stringify(m)))
  const r = await w.restore()
  assert.equal(r.different.length, 6)
  for (const p of ['.zshenv', 'Library', 'Music/song.wav']) assert.equal(fs.existsSync(path.join(w.home, p)), false, p)
  assert.ok(!w.has('.env2') && !w.has('run/api-key.txt') && !w.has('archive/plan.json') && w.has('OBS 1.mp4'))
  await w.restore({ allow: ['Music/song.wav', '.zshenv'] })
  assert.ok(fs.existsSync(path.join(w.home, 'Music/song.wav')))
  assert.equal(fs.existsSync(path.join(w.home, '.zshenv')), false)
})

test('restore brings an outside file back when the plan on this disk knows it', async (t) => {
  const w = setup(t)
  await ready(w)
  fs.rmSync(path.join(w.home, 'Music/song.wav'))
  const r = await w.restore()
  assert.equal(r.back, 1)
  assert.ok(fs.existsSync(path.join(w.home, 'Music/song.wav')))
})

const partOf = (w) => w.plan().entries.find((e) => e.rel === PART).upload

test('however a list spells it, a file it names is uploaded', (t) => {
  const w = setup(t)
  const abs = path.join(w.output, PART)
  assert.equal(partOf(w), false)
  const ways = [abs.replace('/Movies/', '/movies/'), abs.replace('my vid', 'MY VID'), `file://${abs}`, PART, `~/Movies/yt/my vid/${PART}`]
  for (const a of ways) {
    for (const v of [{ media: { a } }, { [a]: 1 }]) {
      w.put('cut-b.json', v)
      assert.equal(partOf(w), true, JSON.stringify(v))
    }
  }
  fs.rmSync(path.join(w.root, 'cut-b.json'))
  w.put('notes.json', `// not json\n{ "x": "${PART}" }`)
  assert.equal(partOf(w), true)
  fs.rmSync(path.join(w.root, 'notes.json'))
  w.fcpxml('cut-b.fcpxml', [abs])
  assert.equal(partOf(w), true)
})

test('a list that can not be read stops the plan; a Short behind a link is read', (t) => {
  const w = setup(t)
  const f = w.put('cut.json', { a: PART })
  fs.chmodSync(f, 0)
  assert.throws(() => w.plan(), /can't read/)
  fs.chmodSync(f, 0o644)
  fs.rmSync(f)
  fs.symlinkSync('/nonexistent', f)
  assert.throws(() => w.plan(), /can't read cut.json/)
  fs.rmSync(f)
  w.put('cut.json', {})
  w.home_('wt/x/cut.json', { a: PART })
  fs.mkdirSync(path.join(w.root, 'shorts'))
  fs.symlinkSync(path.join(w.home, 'wt/x'), path.join(w.root, 'shorts/x'))
  assert.equal(partOf(w), true)
})

test('a Short whose list is elsewhere is named, and keeping it refuses the clean', async (t) => {
  const w = setup(t, { archive: { keepShorts: ['x'] }, files: ['shorts/x/a.mp4', 'run/take.mp4'] })
  assert.match(planText(w.plan()), /shorts\/x has no cut.json/)
  await w.push()
  await refuses(w, /shorts\/x\/cut.json in the video folder/)
})

test('a shared folder, or another video\'s, is never an output folder', (t) => {
  const w = setup(t)
  const at = (name, more = {}) => buildPlan({ ...w.ctx, config: { ...w.config, ...more, paths: { ...w.config.paths, output: path.join(w.base, name) } } })
  for (const n of ['music', 'Memes', '_old']) {
    fs.mkdirSync(path.join(w.base, n))
    assert.throws(() => at(n), /shared one/, n)
  }
  assert.ok(at('my vid'))
  w.home_('web/other/video.json', { slug: 'other', paths: { output: w.output } })
  assert.throws(() => at('my vid'), /also the output folder of .*other/)
  w.home_('web/other/video.json', { slug: 'my vid', paths: { outputBase: w.base } })
  assert.throws(() => at('my vid'), /also the output folder of/)
  w.home_('web/other/video.json', { slug: 'my vid' })
  assert.throws(() => at('my vid'), /also the output folder of/)
  w.home_('web/other/video.json', { slug: 'my-vid', paths: { output: w.output } })
  assert.ok(at('my vid'))
})

test('what earlier pushes uploaded stays an upload', async (t) => {
  const w = setup(t)
  w.put('cut.json', { a: PART })
  await ready(w)
  w.put('cut.json', {})
  assert.equal(partOf(w), true)
})

test('a folder named Archive is scanned', (t) => {
  const w = setup(t, { files: ['Archive/rec.mp4'] })
  assert.ok(w.plan().entries.some((e) => e.rel === 'Archive/rec.mp4' && e.upload))
})

test('restore of many files that are all different is quick', async (t) => {
  const w = setup(t)
  const files = Object.fromEntries(Array.from({ length: 20000 }, (_, i) => [w.key(`f/${i}.png`), { size: 1, md5: '0'.repeat(32), pushedAt: 'x' }]))
  w.out('archive/manifest.json', JSON.stringify({ version: 1, files, pushes: [] }))
  fs.mkdirSync(path.join(w.output, 'f'))
  for (let i = 0; i < 20000; i++) fs.writeFileSync(path.join(w.output, 'f', `${i}.png`), '')
  const t0 = Date.now()
  assert.equal((await w.restore()).different.length, 20000)
  assert.ok(Date.now() - t0 < 20000)
})

test('finals only: the exports, packaging and records stay and go to the bucket, the rest is deleted with no upload', async (t) => {
  const finals = ['export/ep 2026-12-05 00.27.mp4', 'packaging/thumb.png', 'measure/48h.json', 'shorts/one/export/one 21.07.mp4', 'shorts/one/reels/cover.png', 'shorts/one/packaging/t.png']
  const w = setup(t, { archive: { finalsOnly: true }, files: [...finals, 'shorts/one/clips/a.mp4', 'clips-1203/b.mov', '.build/cache.json', 'shorts/one/.hyperframes/s.json', 'export/.DS_Store'] })
  const p = w.plan()
  assert.match(planText(p), /, finals only/)
  assert.deepEqual(p.extras, [])
  await w.push()
  assert.deepEqual([...w.bucket.objects.keys()].filter((k) => !k.includes('/archive/')).sort(), [...finals, 'export/x-final.mp4'].map(w.key).sort())
  await w.clean()
  assert.deepEqual(w.all(), ['.env', ...finals, 'export/x-final.mp4'].sort())
  assert.ok(fs.existsSync(path.join(w.home, 'Music/song.wav')))
})

test('a locked file is never removed, and the plan says so', { skip: process.platform !== 'darwin' }, async (t) => {
  const w = setup(t, { archive: { finalsOnly: true }, files: ['voice/takes/t1.wav'] })
  const take = path.join(w.output, 'voice/takes/t1.wav')
  fs.chmodSync(take, 0o644)
  const { spawnSync } = await import('node:child_process')
  spawnSync('chflags', ['uchg', take])
  try {
    const p = w.plan()
    assert.equal(p.entries.find((e) => e.rel === 'voice/takes/t1.wav').why, 'locked (uchg), ask the owner')
    assert.match(planText(p), /LOCKED \(uchg\), never removed: 1 files/)
    await w.push()
    await w.clean()
    assert.ok(w.has('voice/takes/t1.wav') && !w.has('OBS 1.mp4'))
  } finally { spawnSync('chflags', ['nouchg', take]) }
})
