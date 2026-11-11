import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadConfig } from '../../core/lib/project.mjs'
import { analyzeStory, formatReport } from '../lib/story.mjs'
import { lint } from '../lib/lint.mjs'
import { readCut } from '../lib/cut.mjs'
import { timelineStarts } from '../lib/timeline.mjs'

const { config } = loadConfig(null)
const yt = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'yt', 'yt.mjs')
const story = { artifact: 'a timer', use: 'it counts down', claim: 'it rings on time' }
const good = {
  name: 'Sample', media: { A: '/m/a.mp4' }, story,
  beats: [
    { label: 'Hook', src: 'A', in: 0, dur: 6, shows: 'artifact', built: true, goal: true, peak: 'reveal' },
    { label: 'Build', src: 'A', in: 10, dur: 6, shows: 'process', peak: 'fail' },
    { label: 'Ring', src: 'A', in: 20, dur: 6, shows: 'artifact', peak: 'reveal' },
  ],
}

test('story thresholds come from config, and the cut can still override them', () => {
  assert.equal(config.story.thresholds.goalBy, 30)
  const late = { ...good, beats: [{ label: 'Pad', placeholder: 25, shows: 'process' }, ...good.beats] }
  const rules = cfg => analyzeStory(late, cfg).findings.map(f => f.rule)
  assert.ok(!rules({ thresholds: config.story.thresholds }).includes('goal-early'))
  assert.ok(rules({ thresholds: { ...config.story.thresholds, goalBy: 10 } }).includes('goal-early'))
  const own = { ...late, story: { ...story, thresholds: { goalBy: 10 } } }
  assert.ok(analyzeStory(own, { thresholds: config.story.thresholds }).findings.some(f => f.rule === 'goal-early'))
})

test('connective words come from config', () => {
  const voiced = { ...good, beats: good.beats.map(b => ({ ...b, voice: 'It rang. Moreover it rang twice.' })) }
  const rate = words => analyzeStory(voiced, { thresholds: config.story.thresholds, connectives: words }).stats.connectivesPer1000
  assert.equal(rate(['because']), 0)
  assert.ok(rate(['moreover']) > 0)
  assert.ok(config.story.connectives.includes('because'))
})

test('story uses frame-accurate timeline starts when given them', () => {
  const beats = Array.from({ length: 30 }, (_, i) => ({ label: `b${i}`, src: 'A', in: 0, dur: 0.01, shows: 'process' }))
  const cut = { ...good, beats: [...beats, { label: 'Goal', src: 'A', in: 0, dur: 6, shows: 'artifact', goal: true }] }
  const starts = timelineStarts(readCut(cut))
  assert.equal(analyzeStory(cut, { thresholds: config.story.thresholds, starts }).stats.goalSec, 0.5)
})

test('the story report prints timeline times as m:ss.s', () => {
  const r = analyzeStory({ ...good, beats: [{ label: 'Pad', placeholder: 31.25, shows: 'process' }, ...good.beats] }, { thresholds: config.story.thresholds })
  const text = formatReport(r)
  assert.match(text, /0:31\.3/)
  assert.match(text, /summary: 0:49\.3/)
})

test('lint places schema and reader problems on the timeline', () => {
  const bad = { ...good, beats: [good.beats[0], { label: 'Typo', src: 'A', in: '1:75', dur: 2 }] }
  const { problems } = lint(bad, { config })
  assert.ok(problems.some(p => /^beat 2 "Typo" at 0:06\.0: /.test(p) && /in/.test(p)), problems.join('\n'))
})

test('lint rejects label chips with the reason', () => {
  const chips = { ...good, beats: [{ ...good.beats[0], fx: { chips: [['REAL', 'note']] } }] }
  const { problems } = lint(chips, { config })
  assert.ok(problems.some(p => /^beat 1 "Hook" at 0:00\.0: fx\.chips/.test(p) && /no on-screen label chips/.test(p)), problems.join('\n'))
})

test('lint names an unknown field and keeps going', () => {
  const typo = { ...good, beats: [{ ...good.beats[0], durr: 3 }, { ...good.beats[1], src: 'Q' }] }
  const all = lint(typo, { config }).problems.join('\n')
  assert.match(all, /beat 1 "Hook".*durr/)
  assert.match(all, /beat 2 "Build".*src "Q"/)
})

test('a clean cut lints clean', () => {
  assert.deepEqual(lint(good, { config }).problems, [])
})

function video(cut) {
  const dir = mkdtempSync(join(tmpdir(), 'yt-cut-'))
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p' } }))
  writeFileSync(join(dir, 'cut.json'), JSON.stringify(cut))
  return dir
}
const run = (dir, ...args) => spawnSync(process.execPath, [yt, 'cut', ...args], { cwd: dir, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })

test('yt cut lint and story run on the video folder cut list', () => {
  const dir = video(good)
  assert.equal(run(dir, 'lint').status, 0)
  const s = run(dir, 'story')
  assert.equal(s.status, 0, s.stdout + s.stderr)
  assert.match(s.stdout, /summary: 0:18\.0/)
})

test('yt cut lint exits 1 and prints placed problems', () => {
  const r = run(video({ ...good, beats: [{ ...good.beats[0], src: 'Q' }] }), 'lint')
  assert.equal(r.status, 1)
  assert.match(r.stdout + r.stderr, /beat 1 "Hook" at 0:00\.0/)
})

test('yt cut story exits 1 on an error finding', () => {
  const r = run(video({ ...good, beats: good.beats.map(b => ({ ...b, goal: undefined })) }), 'story')
  assert.equal(r.status, 1)
})

test('yt cut outside a video folder exits 1 and says so', () => {
  const r = run(mkdtempSync(join(tmpdir(), 'yt-none-')), 'lint')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /video folder/)
})

test('a clip beat with no in or no length says what is missing, not "undefined"', () => {
  const noIn = { ...good, beats: [{ label: 'Hook', src: 'A', dur: 6 }] }
  assert.throws(() => readCut(noIn, { config }), e => /beat 1 "Hook".*in is missing/.test(e.message) && !/undefined/.test(e.message))
  const noDur = { ...good, beats: [{ label: 'Hook', src: 'A', in: 0 }] }
  assert.throws(() => readCut(noDur, { config }), e => /dur or out is missing/.test(e.message) && !/undefined/.test(e.message))
})

test('yt cut lint with a corrupt safe-ranges.json names the file and the problem, no stack trace', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-cut-'))
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p' }, paths: { output: join(dir, 'out') } }))
  writeFileSync(join(dir, 'cut.json'), JSON.stringify(good))
  mkdirSync(join(dir, 'out', 'verify'), { recursive: true })
  writeFileSync(join(dir, 'out', 'verify', 'safe-ranges.json'), '{"A": {"file": ')
  const r = run(dir, 'lint')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /safe-ranges\.json/)
  assert.match(r.stderr, /yt cut verify --sweep/)
  assert.doesNotMatch(r.stderr, /    at /)
})

test('lint accepts a pop card that rises in and fades out, and rejects an unknown motion', () => {
  const pop = { image: '/x/card.png', at: 0.5, hold: 1, x: 0.5, y: 0.5, h: 0.4, tilt: 0 }
  const withPop = extra => ({ ...good, beats: [{ ...good.beats[0], fx: { pop: { ...pop, ...extra } } }] })
  assert.deepEqual(lint(withPop({ enter: 'rise', exit: 'fade' }), { config }).problems.filter(p => /pop/.test(p)), [])
  assert.deepEqual(lint(withPop({ exit: 'slide-right' }), { config }).problems.filter(p => /pop/.test(p)), [])
  assert.ok(lint(withPop({ enter: 'spin' }), { config }).problems.some(p => /pop/.test(p) && /enter/.test(p)))
})
