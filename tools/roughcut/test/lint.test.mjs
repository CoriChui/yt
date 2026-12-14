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

test('lint reads the motion shots: a standin flag that is not true or false is a problem', () => {
  assert.deepEqual(lint(good, { config, motion: [{ name: 'a', standin: true }, { name: 'b', standin: false }, { name: 'c' }] }).problems.filter(p => /standin/.test(p)), [])
  for (const v of ['true', 1]) {
    const p = lint(good, { config, motion: [{ name: 'a', standin: v }] }).problems.filter(x => /standin/.test(x))
    assert.equal(p.length, 1)
    assert.match(p[0], /standin must be true or false/)
  }
})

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

test('lint: a meme beat or cue not in the vault is a problem naming the beat and its time; no vault read without memes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-lint-meme-'))
  const file = join(dir, 'wow.mp4')
  writeFileSync(file, 'x')
  const mk = extra => ({ name: 'M', media: { A: '/m/a.mp4', M: file }, beats: [
    { label: 'One', src: 'A', in: 0, dur: 4, evidence: 'footage' },
    { label: 'Joke', src: 'M', in: 0, dur: 2, meme: 'wow', evidence: 'illustration' },
  ], ...extra })
  const cfg = { ...config, paths: { ...config.paths, output: dir }, memes: { ...config.memes, vault: join(dir, 'no-vault') } }
  const bad = lint(mk(), { config: cfg, vault: new Set() }).problems
  assert.ok(bad.some(p => /beat 2 "Joke" at 0:04\.0.*meme "wow" is not in the vault/.test(p)), bad.join('\n'))
  assert.deepEqual(lint(mk(), { config: cfg, vault: new Set(['wow']) }).problems.filter(p => /meme/.test(p)), [])
  // without an injected vault the configured folder is read: an empty one holds nothing
  withEnv(undefined, () => assert.ok(lint(mk(), { config: cfg }).problems.some(p => /not in the vault/.test(p))))
  // no meme in the cut: the vault is never read (a throwing Set proves it)
  const none = { name: 'N', media: { A: '/m/a.mp4' }, beats: [{ label: 'One', src: 'A', in: 0, dur: 4, evidence: 'footage' }] }
  assert.deepEqual(lint(none, { config: { ...cfg, memes: { ...cfg.memes, vault: '/definitely/not/here' } } }).problems.filter(p => /meme|vault/.test(p)), [])
  const cue = lint(mk({ sfx: [{ at: '0:01', file: 'x.mp3', meme: 'boom' }] }), { config: cfg, vault: new Set(['wow']) }).problems
  assert.ok(cue.some(p => /sfx cue 1 at 0:01: meme "boom" is not in the vault/.test(p)), cue.join('\n'))
})

test('missing meme file is a lint problem, for a beat and a cue', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-lint-meme-'))
  mkdirSync(join(dir, 'memes'))
  writeFileSync(join(dir, 'memes', 'here.mp3'), 'x')
  const raw = { name: 'M', media: { A: '/m/a.mp4', M: join(dir, 'gone.mp4') }, beats: [
    { label: 'One', src: 'A', in: 0, dur: 4, evidence: 'footage' },
    { label: 'Joke', src: 'M', in: 0, dur: 2, meme: 'wow', evidence: 'illustration' },
  ], sfx: [{ at: '0:01', file: 'here.mp3', meme: 'wow' }, { at: '0:02', file: 'gone.mp3', meme: 'wow' }] }
  const cfg = { ...config, paths: { ...config.paths, output: dir } }
  const p = lint(raw, { config: cfg, vault: new Set(['wow']) }).problems
  assert.ok(p.some(x => /beat 2 "Joke" at 0:04\.0.*file is missing/.test(x)), p.join('\n'))
  assert.ok(p.some(x => /sfx cue 2: meme file "gone\.mp3" at 0:02 is not in the meme folder/.test(x)), p.join('\n'))
  assert.ok(!p.some(x => /sfx cue 1/.test(x)), p.join('\n'))
})

// runs fn with MEME_VAULT set to value (or removed when undefined), then puts it back
function withEnv(value, fn) {
  const old = process.env.MEME_VAULT
  if (value === undefined) delete process.env.MEME_VAULT
  else process.env.MEME_VAULT = value
  try { return fn() } finally { if (old === undefined) delete process.env.MEME_VAULT; else process.env.MEME_VAULT = old }
}

test('lint: with no injected vault, MEME_VAULT in the environment is the vault that is read', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-lint-env-'))
  const vault = join(dir, 'vault')
  mkdirSync(vault)
  writeFileSync(join(vault, 'vault.jsonl'), '{"id":"wow"}\n')
  const file = join(dir, 'wow.mp4')
  writeFileSync(file, 'x')
  const raw = { name: 'M', media: { A: '/m/a.mp4', M: file }, beats: [
    { label: 'One', src: 'A', in: 0, dur: 4, evidence: 'footage' },
    { label: 'Joke', src: 'M', in: 0, dur: 2, meme: 'wow', evidence: 'illustration' },
  ] }
  const cfg = { ...config, paths: { ...config.paths, output: dir }, memes: { ...config.memes, vault: join(dir, 'other') } }
  withEnv(vault, () => assert.deepEqual(lint(raw, { config: cfg }).problems.filter(p => /meme|vault/.test(p)), []))
})

// music under the voice without underVoice: true
const withMusic = (cue, voices = [undefined, 'Some words here.', undefined]) => ({
  ...good,
  media: { ...good.media, M: '/m/music.wav' },
  beats: good.beats.map((b, i) => (voices[i] ? { ...b, voice: voices[i] } : b)),
  music: [{ src: 'M', from: 2, to: 2, ...cue }],
})
const overlapWarnings = (raw, speech) => lint(raw, { config, speech }).warnings.filter(w => /music cue/.test(w))

test('lint: a music cue over a voiced beat warns before the voice is timed, with the cue, beats, time and length', () => {
  const w = overlapWarnings(withMusic({}), null)
  assert.equal(w.length, 1)
  assert.match(w[0], /^music cue 1 \(beat 2\) plays under the voice from 0:06\.0 for 6\.0 s without underVoice: true\. It is held silent there\. AGENTS\.md: music under the voice only when the owner asks\.$/)
  assert.deepEqual(lint(withMusic({}), { config }).problems.filter(p => /music cue/.test(p)), [])
})

test('lint: a cue over a beat with no voice line does not warn', () => {
  assert.deepEqual(overlapWarnings(withMusic({}, [undefined, undefined, 'Words.']), null), [])
})

test('lint: with timed speech only an overlap of overlapWarnSec or more warns', () => {
  const raw = withMusic({})
  assert.deepEqual(overlapWarnings(raw, [{ start: 5.5, end: 6.5 }]), [], '0.5 s inside the cue')
  const w = overlapWarnings(raw, [{ start: 8, end: 11 }])
  assert.equal(w.length, 1)
  assert.match(w[0], /from 0:08\.0 for 3\.0 s/)
  assert.deepEqual(overlapWarnings(raw, []), [])
})

test('lint: underVoice true never warns', () => {
  assert.deepEqual(overlapWarnings(withMusic({ underVoice: true }), [{ start: 6, end: 12 }]), [])
  assert.deepEqual(overlapWarnings(withMusic({ underVoice: true }), null), [])
})

// a music cue whose track is shorter than its span
test('lint: a cue whose track stops before the cue ends warns with the time it stops and what to do', () => {
  const warn = (raw, len) => lint(raw, { config, musicFileSec: () => len }).warnings.filter(w => /the track stops/.test(w))
  // beat 2 runs 0:06 to 0:12; a 4 s track from 0 stops at 0:10
  const w = warn(withMusic({}), 4)
  assert.equal(w.length, 1)
  assert.equal(w[0], 'music cue 1 (beat 2): the track stops at 0:10.0; extend it (yt audio music extend) or shorten the cue')
  // the in-point counts: 8 s long, in 3, stops at 0:11
  assert.match(warn(withMusic({ in: 3 }), 8)[0], /stops at 0:11\.0/)
  // long enough, a sting (no "to"), an unreadable file: no warning
  assert.deepEqual(warn(withMusic({}), 6), [])
  assert.deepEqual(warn(withMusic({ to: undefined }), 1), [])
  assert.deepEqual(warn(withMusic({}), null), [])
  // a continued cue starts where the cue before it stopped
  const cont = { ...withMusic({ from: 1, to: 1 }), music: [{ src: 'M', from: 1, to: 1 }, { src: 'M', from: 3, to: 3, in: 'continue' }] }
  assert.match(warn(cont, 8)[0], /^music cue 2 \(beat 3\): the track stops at 0:14\.0/)
})

test('lint holds the effects budget: story moments only, about 4 a minute (audio.sfx.budget)', () => {
  const long = { ...good, beats: [{ label: 'Long', src: 'A', in: 0, dur: 120, shows: 'process' }] }
  const cues = Array.from({ length: 9 }, (_, i) => ({ at: 1 + i * 2, file: `soft-${i}.wav`, moment: `moment ${i + 1}` }))
  const { problems } = lint({ ...long, sfx: cues }, { config })
  assert.ok(problems.some(p => /^sfx cue 7 at 0:13\.0: 9 cues in the first 60 s \(at most 6\)/.test(p)), problems.join('\n'))
  assert.ok(problems.some(p => /^sfx cue 9 at 0:17\.0: 9 cues within 60 s from 0:01\.0 \(at most 8 in any 60 s\)/.test(p)), problems.join('\n'))
  const bare = lint({ ...long, sfx: [{ at: 3, file: 'keyboard typing.wav' }] }, { config }).problems
  assert.ok(bare.some(p => /^sfx cue 1 at 0:03\.0: says no moment/.test(p)), bare.join('\n'))
  assert.ok(bare.some(p => /^sfx cue 1 at 0:03\.0: the file name has "keyboard"/.test(p)), bare.join('\n'))
})

test('lint: a cue waiver needs a why, a role outside the house kinds warns, and the fields pass the schema', () => {
  const long = { ...good, beats: [{ label: 'Long', src: 'A', in: 0, dur: 120, shows: 'process' }] }
  const r = lint({ ...long, sfx: [{ at: 3, file: 'a.wav', moment: 'the ring', role: 'reveal', qa: { allow: ['sound-budget'] } }, { at: 9, file: 'b.wav', moment: 'the fall', role: 'bonk' }] }, { config })
  assert.ok(r.problems.some(p => /^sfx cue 1 at 0:03\.0: waives "sound-budget" with no "why"/.test(p)), r.problems.join('\n'))
  assert.ok(!r.problems.some(p => /moment|role|qa/.test(p) && /must|additional/.test(p)), r.problems.join('\n'))
  assert.ok(r.warnings.some(w => /sfx cue 2 at 9: role "bonk" is not one of the house kinds/.test(w)), r.warnings.join('\n'))
  const extra = lint({ ...long, sfx: [{ at: 3, file: 'a.wav', moment: 'x', reason: 'old field' }] }, { config }).problems
  assert.ok(extra.some(p => /additional|reason/.test(p)), extra.join('\n'))
})

test('lint rejects fx.drift on a footage beat and allows it on a designed hold', () => {
  const at = (extra) => ({ ...good, beats: [{ ...good.beats[0], fx: { drift: 0.06 }, ...extra }, ...good.beats.slice(1)] })
  const bad = lint(at({}), { config }).problems.filter(p => /drift/.test(p))
  assert.equal(bad.length, 1)
  assert.match(bad[0], /^beat 1 "Hook" at 0:00\.0.*: fx\.drift is a push on footage/)
  assert.match(bad[0], /use fx \{\}/)
  assert.deepEqual(lint(at({ type: 'graphic' }), { config }).problems.filter(p => /drift/.test(p)), [])
  assert.deepEqual(lint(at({ fx: { zoom: false } }), { config }).problems.filter(p => /drift/.test(p)), [])
  assert.deepEqual(lint(at({ fx: { drift: 0 } }), { config }).problems.filter(p => /drift/.test(p)), [])
})
