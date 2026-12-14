// yt motion merge: a designer's side file into motion.json and cut.json.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { planMerge, resolveBeat } from '../merge.mjs'

const MOTION = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'motion.mjs')
const made = []
after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }) })
const write = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(v, null, 2)) }

const beats = [
  { label: 'Hook', src: 'HOOK' },
  { label: 'Rule: engineers', src: 'RULE_ENG', standin: 'new' },
  { label: 'Rule: engineers (2)', src: 'RULE_ENG2' },
  { label: 'Same sheet', src: 'SHEET' },
  { label: 'Same sheet again', src: 'SHEET' },
]
const cut = { name: 'c', beats, media: { RULE_ENG: '/o/motion/old-standin.draft.mp4', SHEET: '/o/s.mp4' } }
const motion = { cut: 'cut.json', shots: [{ name: 'old-standin', composition: 'StandIn', beat: 2, props: { seconds: 2 } }, { name: 'keep', composition: 'Card', beat: 1, props: { seconds: 1 } }] }
const shot = (name, beat) => ({ name, composition: 'Card', beat, props: { seconds: 2 } })

test('resolveBeat: card key, label, label start, number; ambiguity and misses are errors', () => {
  assert.equal(resolveBeat('HOOK', beats).index, 0)
  assert.equal(resolveBeat('Rule: engineers', beats).index, 1, 'a whole label wins over a longer label that starts with it')
  assert.equal(resolveBeat('Rule: engineers (2', beats).index, 2)
  assert.equal(resolveBeat(4, beats).index, 3)
  assert.match(resolveBeat('SHEET', beats).error, /ambiguous.*beats 4, 5/)
  assert.match(resolveBeat('Same', beats).error, /ambiguous/)
  assert.match(resolveBeat('nope', beats).error, /no beat/)
  assert.match(resolveBeat(9, beats).error, /not in the cut/)
  assert.match(resolveBeat(undefined, beats).error, /names no beat/)
})

test('planMerge adds a shot, swaps the stand-in, points the card key at the render', () => {
  const r = planMerge({ side: { shots: [shot('rule-eng', 'RULE_ENG'), shot('new-one', 'Rule: engineers (2)')] }, motion, cut, outDir: '/o/motion' })
  assert.deepEqual(r.motion.shots.map(s => s.name), ['keep', 'rule-eng', 'new-one'])
  assert.equal(r.motion.shots[1].beat, 'RULE_ENG', 'the shot stores the card key, not a beat number')
  assert.equal(r.cut.media.RULE_ENG, '/o/motion/rule-eng.draft.mp4')
  assert.equal(r.cut.media.RULE_ENG2, '/o/motion/new-one.draft.mp4')
  assert.equal(r.cut.beats[1].standin, undefined)
  assert.ok(r.changes.some(c => /removed stand-in old-standin/.test(c)))
  assert.equal(cut.beats[1].standin, 'new', 'the input is not changed')
})

test('planMerge replaces a shot of the same name and refuses clashes and bad beats without a partial result', () => {
  const again = planMerge({ side: { shots: [shot('keep', 'Hook')] }, motion, cut, outDir: '/o' })
  assert.equal(again.motion.shots.filter(s => s.name === 'keep').length, 1)
  assert.match(again.changes[0], /replaced shot keep/)
  const bad = planMerge({ side: { shots: [shot('a', 'HOOK'), shot('b', 'SHEET'), shot('c', 'zzz'), shot('d', 'HOOK')] }, motion, cut, outDir: '/o' })
  assert.equal(bad.motion, undefined)
  assert.equal(bad.problems.length, 4, bad.problems.join('\n'))
  assert.match(bad.problems.join('\n'), /already drawn by keep/)
})

test('the command: --dry-run writes nothing, a real run backs up and writes both files, a bad beat exits 1', () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-merge-')))
  made.push(dir)
  write(path.join(dir, 'video.json'), { slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, paths: { output: path.join(dir, 'out') } })
  write(path.join(dir, 'cut.json'), cut)
  write(path.join(dir, 'motion.json'), motion)
  write(path.join(dir, 'side.json'), { shots: [shot('rule-eng', 'RULE_ENG')] })
  const run = (...a) => spawnSync(process.execPath, [MOTION, 'merge', ...a], { cwd: dir, encoding: 'utf8', env: { ...process.env, YT_PROJECT: dir } })
  const before = fs.readFileSync(path.join(dir, 'motion.json'), 'utf8')
  const dry = run(path.join(dir, 'side.json'), '--dry-run', '--list', path.join(dir, 'motion.json'))
  assert.equal(dry.status, 0, dry.stderr)
  assert.match(dry.stdout, /dry run/)
  assert.equal(fs.readFileSync(path.join(dir, 'motion.json'), 'utf8'), before)
  const real = run(path.join(dir, 'side.json'), '--list', path.join(dir, 'motion.json'))
  assert.equal(real.status, 0, real.stderr)
  const files = fs.readdirSync(dir)
  assert.equal(files.filter(f => /^(motion|cut)\.before-merge-/.test(f)).length, 2)
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'motion.json'), 'utf8')).shots.map(s => s.name), ['keep', 'rule-eng'])
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'cut.json'), 'utf8')).media.RULE_ENG, '/o/motion/rule-eng.draft.mp4')
  write(path.join(dir, 'side2.json'), { shots: [shot('x', 'SHEET')] })
  const bad = run(path.join(dir, 'side2.json'), '--list', path.join(dir, 'motion.json'))
  assert.equal(bad.status, 1)
  assert.match(bad.stderr, /ambiguous/)
})

test('planMerge refuses a beat number in the side file', () => {
  const r = planMerge({ side: { shots: [shot('n', 2)] }, motion, cut, outDir: '/o' })
  assert.match(r.problems.join('\n'), /n: .*card key or a beat label, never a beat number/)
})

test('planMerge never repoints a card key several beats play: the beat gets its own key', () => {
  const r = planMerge({ side: { shots: [shot('sheet-two', 'Same sheet again')] }, motion, cut, outDir: '/o/motion' })
  assert.equal(r.problems, undefined)
  assert.equal(r.cut.media.SHEET, '/o/s.mp4', 'the shared key still plays what it did')
  assert.equal(r.cut.beats[3].src, 'SHEET')
  assert.equal(r.cut.beats[4].src, 'sheet-two')
  assert.equal(r.cut.media['sheet-two'], '/o/motion/sheet-two.draft.mp4')
  assert.equal(r.motion.shots.at(-1).beat, 'sheet-two')
  // a second merge of the same shot finds its beat by that key and replaces it
  const again = planMerge({ side: { shots: [shot('sheet-two', 'sheet-two')] }, motion: r.motion, cut: r.cut, outDir: '/o/motion' })
  assert.equal(again.problems, undefined)
  assert.equal(again.motion.shots.filter(x => x.name === 'sheet-two').length, 1)
  assert.equal(again.cut.media.SHEET, '/o/s.mp4')
})
