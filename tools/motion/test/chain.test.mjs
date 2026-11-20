// yt motion render --chain: picking the shots of a part, the join warnings, the ffmpeg join and sheet, and the quick profile.
// The ffmpeg tests make tiny clips with lavfi; they skip when ffmpeg is missing.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'

import { PROFILES, pickRender, profileFile, renderKey } from '../lib/cache.mjs'
import { JUMP, backdropSig, concatArgs, concatLine, cutOrder, joinClips, joinWarnings, knownParts, meanColour, partProblems, selectShots } from '../lib/chain.mjs'
import { MotionError } from '../lib/errors.mjs'

const made = []
const tmp = () => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-chain-test-'))); made.push(d); return d }
after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }) })

const shot = (name, extra = {}) => ({ name, composition: 'Card', props: { seconds: 1 }, ...extra })
const SHOTS = [shot('outro', { part: 'outro', beat: 5 }), shot('hook', { part: 'intro', beat: 2 }), shot('title', { part: 'intro', beat: 1 }), shot('loose', { part: 'intro' }), shot('mid', { beat: 3 })]
const beatOf = s => (typeof s.beat === 'number' ? s.beat - 1 : -1)

// ---------- picking ----------

test('--part picks the part\'s shots in cut order, shots with no beat last in list order', () => {
  assert.deepEqual(selectShots(SHOTS, { part: 'intro', beatOf }).map(s => s.name), ['title', 'hook', 'loose'])
})

test('an unknown part lists the known parts, in list order', () => {
  assert.throws(() => selectShots(SHOTS, { part: 'middle', beatOf }), e => e instanceof MotionError && /no shot has part "middle"; known parts: outro, intro/.test(e.message))
  assert.throws(() => selectShots([shot('a')], { part: 'intro' }), /no shot in this list has a part yet/)
  assert.deepEqual(knownParts(SHOTS), ['outro', 'intro'])
})

test('--only picks the named shots in cut order, and an unknown name stops the chain', () => {
  assert.deepEqual(selectShots(SHOTS, { only: ['outro', 'mid', 'title'], beatOf }).map(s => s.name), ['title', 'mid', 'outro'])
  assert.throws(() => selectShots(SHOTS, { only: ['title', 'nope'], beatOf }), /no shot named nope/)
})

test('--part with --only keeps the part\'s shots that are named', () => {
  assert.deepEqual(selectShots(SHOTS, { part: 'intro', only: ['hook'], beatOf }).map(s => s.name), ['hook'])
})

test('cutOrder is stable when two shots draw the same beat', () => {
  assert.deepEqual(cutOrder([shot('b', { beat: 1 }), shot('a', { beat: 1 })], beatOf).map(s => s.name), ['b', 'a'])
})

test('a part that is not a word is a problem', () => {
  assert.deepEqual(partProblems([shot('a', { part: 'intro' }), shot('b')]), [])
  assert.match(partProblems([shot('a', { part: '' }), shot('b', { part: 3 })]).join('\n'), /a: part must be[\s\S]*b: part must be/)
})

// ---------- join warnings ----------

const item = (name, over = {}) => ({ name, backdrop: backdropSig({ theme: { stage: '#101010' } }), transition: undefined, first: [16, 16, 16], last: [16, 16, 16], ...over })

test('a clean chain has no warnings', () => {
  assert.deepEqual(joinWarnings([item('a'), item('b'), item('c')]), [])
})

test('a join where the backdrop changes is flagged', () => {
  const w = joinWarnings([item('a'), item('b', { backdrop: backdropSig({ theme: { stage: '#ffffff' } }) })])
  assert.equal(w.length, 1)
  assert.equal(w[0].kind, 'backdrop')
  assert.match(w[0].text, /a -> b: the backdrop changes/)
})

test('a brightness jump over the limit is flagged, a smaller one is not', () => {
  const over = joinWarnings([item('a', { last: [10, 10, 10] }), item('b', { first: [10 + JUMP.luma + 5, 10 + JUMP.luma + 5, 10 + JUMP.luma + 5] })])
  assert.equal(over[0].kind, 'brightness')
  assert.deepEqual(joinWarnings([item('a', { last: [10, 10, 10] }), item('b', { first: [10 + JUMP.luma - 5, 10 + JUMP.luma - 5, 10 + JUMP.luma - 5] })]), [])
})

test('a colour jump with the same brightness is flagged as a colour jump', () => {
  // red and a grey of the same luma: the channels differ by far more than the limit
  const w = joinWarnings([item('a', { last: [200, 0, 0] }), item('b', { first: [43, 43, 43] })])
  assert.equal(w.length, 1)
  assert.equal(w[0].kind, 'colour')
})

test('unknown frame stats are skipped, not flagged', () => {
  assert.deepEqual(joinWarnings([item('a', { last: null }), item('b', { first: null })]), [])
})

test('more transitions than the budget is flagged, and a hard cut or one inside the budget is not', () => {
  const t = (name, type) => item(name, { transition: { type, cause: 'the click' } })
  assert.deepEqual(joinWarnings([t('a', 'iris'), t('b', 'cut'), t('c', 'push')], { budget: 2 }), [])
  const w = joinWarnings([t('a', 'iris'), t('b', 'push'), t('c', 'carry')], { budget: 2 })
  assert.equal(w.length, 1)
  assert.equal(w[0].kind, 'transitions')
  assert.match(w[0].text, /3 transitions, over the budget of 2/)
})

test('warnings are warnings: joinWarnings never throws on a messy chain', () => {
  assert.doesNotThrow(() => joinWarnings([item('a', { backdrop: 'x', last: [0, 0, 0] }), item('b', { first: [255, 255, 255] })]))
  assert.deepEqual(joinWarnings([]), [])
  assert.deepEqual(joinWarnings([item('solo')]), [])
})

// ---------- ffmpeg calls (faked) ----------

test('concat arguments copy the picture, drop sound and cap the threads at 8', () => {
  const a = concatArgs('/x/chain.txt', '/x/out.mp4')
  assert.ok(a.includes('-an') && a.includes('copy'))
  assert.equal(a[a.indexOf('-threads') + 1], '8')
  assert.equal(a.at(-1), '/x/out.mp4')
  assert.equal(concatLine("/a b/it's.mp4"), "file '/a b/it'\\''s.mp4'")
})

test('joinClips with a fake ffmpeg asks for the join, then both ends of every shot, then one sheet', () => {
  const dir = tmp()
  const calls = []
  const run = (cmd, args) => {
    calls.push(args)
    // make the outputs the code then renames or copies
    const outFile = args.at(-1)
    if (cmd === 'ffmpeg' && outFile !== '-') fs.writeFileSync(outFile, 'x')
    return { status: 0, stdout: Buffer.from([1, 2, 3]), stderr: '' }
  }
  const files = ['a', 'b', 'c'].map(n => path.join(dir, `${n}.mp4`))
  const r = joinClips(files, { out: path.join(dir, 'out', 'c.mp4'), sheet: path.join(dir, 'out', 'c.png'), dir: path.join(dir, 'joins'), run })
  assert.equal(r.sheet, path.join(dir, 'out', 'c.png'))
  assert.equal(r.stats.length, 3)
  assert.deepEqual(r.stats[0].first, [1, 2, 3])
  assert.ok(calls[0].includes('concat'))
  assert.ok(calls.some(a => a.includes('tile=2x2')), 'a row per join: two joins')
  assert.ok(fs.existsSync(path.join(dir, 'out', 'c.mp4')))
})

test('a failing ffmpeg step is a MotionError that names the step', () => {
  const dir = tmp()
  const run = () => ({ status: 1, stdout: Buffer.alloc(0), stderr: 'boom' })
  assert.throws(() => joinClips([path.join(dir, 'a.mp4')], { out: path.join(dir, 'o.mp4'), sheet: path.join(dir, 's.png'), dir, run }), e => e instanceof MotionError && /the join failed: boom/.test(e.message))
})

// ---------- ffmpeg for real, tiny ----------

const haveFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0
const clip = (file, colour, secs = 0.5) => {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `color=c=${colour}:s=640x360:r=30:d=${secs}`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-g', '15', '-threads', '2', '-y', file])
  assert.equal(r.status, 0, String(r.stderr))
}

test('real ffmpeg: three clips join into one silent mp4 of the summed length, with a sheet, and the stats see the colours', { skip: !haveFfmpeg && 'no ffmpeg' }, () => {
  const dir = tmp()
  const files = [['a', 'black'], ['b', 'white'], ['c', 'black']].map(([n, c]) => { const f = path.join(dir, `${n}.mp4`); clip(f, c); return f })
  const r = joinClips(files, { out: path.join(dir, 'chain.mp4'), sheet: path.join(dir, 'sheet.png'), dir: path.join(dir, 'joins') })
  const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height', '-of', 'json', r.out], { encoding: 'utf8' })
  const j = JSON.parse(probe.stdout)
  assert.deepEqual(j.streams.map(s => s.codec_type), ['video'])
  assert.equal(j.streams[0].width, 640)
  assert.ok(Math.abs(Number(j.format.duration) - 1.5) < 0.15, `duration ${j.format.duration}`)
  assert.ok(fs.existsSync(r.sheet) && fs.statSync(r.sheet).size > 0)
  assert.ok(r.stats[0].last[0] < 40 && r.stats[1].first[0] > 200, JSON.stringify(r.stats))
  // black to white is a brightness jump
  const items = ['a', 'b', 'c'].map((n, i) => ({ name: n, backdrop: 'x', first: r.stats[i].first, last: r.stats[i].last }))
  assert.deepEqual(joinWarnings(items).map(w => w.kind), ['brightness', 'brightness'])
  assert.equal(meanColour(path.join(dir, 'joins', 's0-first.png'))[0] < 40, true)
})

// ---------- the quick profile never feeds a build ----------

test('the quick profile is its own name, size and rate, and has its own render key', () => {
  assert.equal(PROFILES.quick.name, 'quick')
  assert.equal(3840 * PROFILES.quick.scale, 640)
  assert.equal(2160 * PROFILES.quick.scale, 360)
  assert.equal(PROFILES.quick.fps, 30)
  const dir = tmp()
  fs.mkdirSync(path.join(dir, 'Card'))
  fs.writeFileSync(path.join(dir, 'Card', 'scene.mjs'), 'export const build = () => 1\n')
  const key = profile => renderKey({ comp: 'Card', props: { seconds: 1 }, hfDir: dir, profile, versions: { hyperframes: '1' } })
  assert.equal(new Set([key('quick'), key('draft'), key('final')]).size, 3)
})

test('a quick render is never picked for a build or a final, current key or not', () => {
  const out = tmp()
  fs.mkdirSync(path.join(out, 'quick'))
  const quick = profileFile(path.join(out, 'quick', 'title.mp4'), 'quick')
  assert.equal(path.basename(quick), 'title.quick.mp4')
  fs.writeFileSync(quick, 'x')
  fs.writeFileSync(`${quick}.key`, 'k')
  const finalFile = path.join(out, 'title.mp4')
  assert.equal(pickRender(finalFile, null), null)
  assert.equal(pickRender(finalFile, { final: 'k', draft: 'k', quick: 'k' }), null)
  // with a draft beside it, the draft wins and the quick file is not named
  const draft = profileFile(finalFile, 'draft')
  fs.writeFileSync(draft, 'x')
  fs.writeFileSync(`${draft}.key`, 'd')
  assert.equal(pickRender(finalFile, { draft: 'd' }).file, draft)
  // and the quick file is not at any path a build looks at
  assert.equal(fs.existsSync(finalFile), false)
  assert.notEqual(quick, draft)
})
