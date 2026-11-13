// yt packaging check: one test per rule the owner holds before an upload, plus a clean set that passes.
// Every failure names where it is: the title, a line of the description, the thumbnail, the pinned
// question, a chapter, or a beat at its timeline time.
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { makerName, runtimeName } from '../../core/lib/foundation.mjs'
import { loadConfig } from '../../core/lib/project.mjs'
import { checkPackaging, musicCheck, privacyWords, vendorWords } from '../lib/check.mjs'

const { config: defaults } = loadConfig(null)
const SPOKEN = 'AI agents did the building. The calls and the voice are mine.'
const DESC_LINE = 'Made with AI agents. The voice and the decisions are mine.'
const config = { ...defaults, disclosure: { spoken: SPOKEN, description: DESC_LINE } }

const beat = (scene, label, dur, voice) => ({ scene, label, placeholder: dur, ...(voice ? { voice } : {}) })
// 60 s: the disclosure at 0:30, then a closing line at 0:40, then 15 s of the timer running
const CUT = {
  name: 'Pk', fps: 30, media: {},
  beats: [
    beat('S01 Hook', 'Open', 12, 'It counts down.'),
    beat('S02 Build', 'Spec', 18, 'The spec was one page.'),
    beat('S03 End', 'Disclose', 10, SPOKEN),
    beat('S03 End', 'Close', 5, 'Now it rings.'),
    beat('S03 End', 'Runs', 15),
  ],
}
const UPLOAD = {
  title: 'I gave an agent a one-page spec for a timer',
  description: 'description.md',
  thumbnail: 'thumbnail.png',
  thumbnailText: 'ONE PAGE',
  chapters: ['0:00 Hook', '0:12 Build', '0:30 End'],
  pinned: 'Which key would you add to the timer?',
  synthetic: { answer: 'no', why: 'Everything shown is real footage of the build.' },
}
const DESCRIPTION = `A timer from a one-page spec, built live.\n\n${DESC_LINE}\n\n0:00 Hook\n0:12 Build\n0:30 End\n`
const clone = (x) => JSON.parse(JSON.stringify(x))

function run({ upload = UPLOAD, description = DESCRIPTION, cut = CUT, privacy = [], cfg = config, thumb = { width: 1280, height: 720 }, thumbnailOcr, voice, footageDates } = {}) {
  return checkPackaging({ upload: clone(upload), description, cut: clone(cut), config: cfg, thumbnail: thumb, privacy, thumbnailOcr, voice, footageDates })
}
const where = (problems) => problems.map((p) => `${p.where}: ${p.message}`).join('\n')

test('a clean set passes', () => {
  assert.deepEqual(run(), [])
})

test('a model or vendor name in the title, the description or the thumbnail text fails, naming where', () => {
  assert.match(where(run({ upload: { ...UPLOAD, title: 'ChatGPT built my timer' } })), /^title: names an AI model or vendor \(ChatGPT\)/m)
  assert.match(where(run({ upload: { ...UPLOAD, thumbnailText: 'OPUS 5.5 DID IT' } })), /^thumbnail text: names an AI model or vendor \(Opus 5\.5\)/m)
  const desc = `A timer.\n${DESC_LINE}\nBuilt with ${runtimeName()} help.\n`
  assert.match(where(run({ description: desc })), /^description line 3: names an AI model or vendor/m)
})

test('the vendor list holds the runtime name, the blur words and the config list, with no literal name in the config', () => {
  const words = vendorWords(config)
  assert.ok(words.includes(runtimeName()))
  for (const w of config.privacy.blurWords) assert.ok(words.includes(w))
  for (const w of config.packaging.vendorNames) assert.ok(words.includes(w))
  assert.ok(!config.packaging.vendorNames.some((w) => w.toLowerCase().includes(runtimeName())))
})

test('the disclosure missing from the description fails', () => {
  assert.match(where(run({ description: 'A timer from a one-page spec.\n' })), /^description: the disclosure from video\.json is not in it/m)
  assert.match(where(run({ cfg: { ...config, disclosure: {} } })), /video\.json: no disclosure\.description/)
})

test('the disclosure not spoken, spoken in the close, or spoken as the last words fails with its timeline time', () => {
  const none = clone(CUT)
  none.beats[2].voice = 'Here is how it was made.'
  assert.match(where(run({ cut: none })), /^voice: the spoken disclosure from video\.json is in no beat's voice line/m)

  // moved into the last 20 s: the beat at 0:45
  const late = clone(CUT)
  late.beats[2].voice = 'It was built in a day.'
  late.beats[4].voice = `${SPOKEN} Thanks.`
  assert.match(where(run({ cut: late })), /^voice: beat 5 "Runs" at 0:45\.0: the disclosure is spoken in the last 20 s; move it before 0:40\.0/m)

  const last = clone(CUT)
  last.beats[3].voice = ''
  const r = where(run({ cut: last }))
  assert.match(r, /^voice: beat 3 "Disclose" at 0:30\.0: the disclosure is the last thing said; end on the artifact instead/m)
})

test('a privacy word from the owner list fails wherever it is, and the list must be outside the repo', () => {
  const r = where(run({ privacy: ['wonderland'], upload: { ...UPLOAD, pinned: 'Seen it in Wonderland?' } }))
  assert.match(r, /^pinned: a private word \(wonderland\)/m)
  const dir = mkdtempSync(join(tmpdir(), 'yt-priv-'))
  const f = join(dir, 'words.txt')
  writeFileSync(f, '# mine\nwonderland\n')
  assert.deepEqual(privacyWords({ ...config, packaging: { ...config.packaging, privacyWordsFile: f } }, { root: '/repo/video', foundation: '/repo' }), { words: ['wonderland'], problem: null })
  assert.match(privacyWords({ ...config, packaging: { ...config.packaging, privacyWordsFile: '/repo/video/words.txt' } }, { root: '/repo/video', foundation: '/repo' }).problem, /inside the repo/)
  assert.match(privacyWords(config, { root: '/repo/video', foundation: '/repo' }).problem, /packaging\.privacyWordsFile is not set/)
})

test('an em-dash or a stock phrase fails, naming the field and line', () => {
  assert.match(where(run({ upload: { ...UPLOAD, title: 'A timer \u2014 from a spec' } })), /^title: an em-dash/m)
  assert.match(where(run({ description: `Let's dive into a timer.\n${DESC_LINE}\n` })), /^description line 1: a stock phrase \("dive into"\)/m)
  assert.match(where(run({ upload: { ...UPLOAD, chapters: ['0:00 Hook', '0:12 Build', '0:30 The end \u2014 rings'] } })), /^chapter 3: an em-dash/m)
})

test('a title over the limit fails with its length', () => {
  const title = 'I gave an agent a one-page spec and it built a whole timer app'
  assert.match(where(run({ upload: { ...UPLOAD, title } })), new RegExp(`^title: ${title.length} characters; the limit is 60`, 'm'))
  assert.match(where(run({ upload: { ...UPLOAD, title: '' } })), /^title: empty/m)
})

test('chapters that break the platform rules fail', () => {
  assert.match(where(run({ upload: { ...UPLOAD, chapters: ['0:05 Hook', '0:20 Build', '0:40 End'] } })), /^chapters: the first chapter must start at 0:00/m)
  assert.match(where(run({ upload: { ...UPLOAD, chapters: ['0:00 Hook', '0:30 End'] } })), /^chapters: 2 chapters; the platform needs at least 3/m)
})

test('no answer to the synthetic content question fails', () => {
  assert.match(where(run({ upload: { ...UPLOAD, synthetic: undefined } })), /^upload\.json: no answer to the synthetic or altered content question/m)
  assert.match(where(run({ upload: { ...UPLOAD, synthetic: { answer: 'maybe', why: 'x' } } })), /synthetic\.answer must be "yes" or "no"/)
  assert.match(where(run({ upload: { ...UPLOAD, synthetic: { answer: 'yes', why: '' } } })), /synthetic\.why: say why/)
})

test('the thumbnail must be 1280x720', () => {
  assert.match(where(run({ thumb: { width: 1920, height: 1080 } })), /^thumbnail: 1920x1080; the platform wants 1280x720/m)
  assert.match(where(run({ thumb: null })), /^thumbnail: no thumbnail\.png/m)
  assert.match(where(run({ upload: { ...UPLOAD, thumbnailText: undefined } })), /^upload\.json: no thumbnailText/m)
})

test('family names without a version, versions glued on, and the built names glued to a word all fail', () => {
  assert.match(where(run({ upload: { ...UPLOAD, title: 'Opus built my timer' } })), /^title: names an AI model or vendor \(Opus\)/m)
  assert.match(where(run({ upload: { ...UPLOAD, title: 'Sonnet 4 built my timer' } })), /^title: names an AI model or vendor \(Sonnet\)/m)
  assert.match(where(run({ upload: { ...UPLOAD, title: 'GPT4o built my timer' } })), /^title: names an AI model or vendor \(GPT\)/m)
  const glued = `${runtimeName()[0].toUpperCase()}${runtimeName().slice(1)}Code built my timer`
  assert.match(where(run({ upload: { ...UPLOAD, title: glued } })), /^title: names an AI model or vendor/m)
  assert.match(where(run({ upload: { ...UPLOAD, pinned: `Seen ${makerName()}AI do this?` } })), /^pinned: names an AI model or vendor/m)
  assert.match(where(run({ upload: { ...UPLOAD, thumbnailText: 'MIDJOURNEY ART' } })), /^thumbnail text: names an AI model or vendor \(Midjourney\)/m)
  // a plain word that only starts like a name is fine
  assert.deepEqual(run({ upload: { ...UPLOAD, title: 'A timer from a one-page spec, Opusculum' } }), [])
})

test('the text read off the thumbnail image gets the same rules, and words not in thumbnailText fail', () => {
  assert.deepEqual(run({ thumbnailOcr: ['ONE PAGE'] }), [])
  const r = where(run({ thumbnailOcr: ['ONE PAGE', 'opus'] }))
  assert.match(r, /^thumbnail image: names an AI model or vendor \(Opus\)/m)
  assert.match(r, /^thumbnail image: words on the image that thumbnailText does not list \(opus\)/m)
})

test('chapters are checked where the platform reads them: the description', () => {
  const desc = (lines) => `A timer.\n\n${DESC_LINE}\n\n${lines.join('\n')}\n`
  const two = where(run({ description: desc(['0:00 Intro', '0:03 Middle']) }))
  assert.match(two, /^description chapters: 2 chapters; the platform needs at least 3/m)
  assert.match(two, /^description chapters: chapter 1 "Intro" at 0:00 is 3 s long/m)
  assert.match(two, /^description chapters: "0:12 Build" from upload\.json is not in the description/m)
  assert.match(where(run({ description: `A timer.\n\n${DESC_LINE}\n` })), /^description chapters: none; the platform reads chapters from the description/m)
  const late = where(run({ upload: { ...UPLOAD, chapters: ['0:00 Hook', '0:12 Build', '0:30 End', '1:30 Later'] }, description: desc(['0:00 Hook', '0:12 Build', '0:30 End', '1:30 Later']) }))
  assert.match(late, /^chapters: chapter 4 "Later" at 1:30 starts after the video ends at 1:00/m)
  assert.match(late, /^description chapters: chapter 4 "Later" at 1:30 starts after the video ends at 1:00/m)
})

test('the disclosure in the description must stand as written, not inside a sentence that changes it', () => {
  assert.match(where(run({ description: `A timer.\n${DESC_LINE} Not.\n\n0:00 Hook\n0:12 Build\n0:30 End\n` })), /^description: the disclosure from video\.json/m)
  assert.match(where(run({ description: `A timer. It is a lie that ${DESC_LINE}\n\n0:00 Hook\n0:12 Build\n0:30 End\n` })), /^description: the disclosure from video\.json/m)
  // across a line break and with curly quotes it still counts
  assert.deepEqual(run({ description: `A timer.\n\nMade with AI agents.\nThe voice and the decisions are mine.\n\n0:00 Hook\n0:12 Build\n0:30 End\n` }), [])
})

test('with the voice timed, the disclosure is placed where its words are said, not where its beat starts', () => {
  const cut = clone(CUT)
  cut.beats[2].voice = `Here is one more thing. ${SPOKEN}`
  const cfg = { ...config, packaging: { ...config.packaging, closeSec: 25 } }
  // untimed: the beat starts at 0:30, before the close at 0:35
  assert.deepEqual(run({ cut, cfg }), [])
  const w = (word, start) => ({ word, start, end: start + 0.4 })
  const words = [
    ...'Here is one more thing.'.split(' ').map((x, k) => w(x, 20 + k * 1.2)),
    ...SPOKEN.split(' ').map((x, k) => w(x, 26 + k * 0.25)),
  ]
  const spans = [
    { beat: 1, voice: 'It counts down.', from: 1, to: 2 },
    { beat: 2, voice: 'The spec was one page.', from: 5, to: 7 },
    { beat: 3, voice: cut.beats[2].voice, from: 20, to: words.at(-1).end },
    { beat: 4, voice: 'Now it rings.', from: 40, to: 41 },
  ]
  const r = where(run({ cut, cfg, voice: { spans, words, lead: 0.25, tail: 0.3 } }))
  assert.match(r, /^voice: beat 3 "Disclose" at 0:30\.0: the disclosure is said at 0:36\.\d, in the last 25 s; move it before 0:35\.0/m)
})

test('footage dates: a recording from another day is an error unless the voice or the description says so', () => {
  const cut = { ...CUT, media: { A: '/x/a.mp4' }, beats: [{ scene: 'S01 Hook', label: 'Run', src: 'A', in: 0, dur: 10, evidence: 'footage' }, ...CUT.beats.slice(1)] }
  const dates = { A: { date: '2026-11-08', via: 'file name' } }
  const cfg = { ...config, story: { ...config.story, dates: ['2026-11-09'] } }
  assert.match(where(run({ cut, cfg, footageDates: dates })), /^footage dates: beat 1 "Run" at 0:00\.0 .*recorded 2026-11-08 \(file name\), story 2026-11-09/m)
  assert.deepEqual(run({ cut, cfg, footageDates: dates, description: `${DESCRIPTION}\nThe first run was on 8 November.\n` }), [])
  assert.deepEqual(run({ cut: { ...cut, beats: cut.beats.map((b, i) => (i ? b : { ...b, evidence: 'demo-later' })) }, cfg, footageDates: dates }), [])
})

// subscription music: a note that does not block, and a problem only after audio.music.subscriptionUntil
const TRACK = '6f1c0a52-1b2c-4d3e-8f90-0a1b2c3d4e5f'
const ENTRY = { id: 'e1', ready: 'ready/quiet-hours-6f1c0a52.wav', title: 'Quiet Hours', epidemicId: TRACK, licence: 'Epidemic Sound subscription' }
const withMusic = { ...CUT, media: { 'music-quiet-hours': `/lib/music/${ENTRY.ready}` }, music: [{ src: 'music-quiet-hours', from: 1, to: 2 }] }
const until = (date) => ({ ...config, audio: { ...config.audio, music: { ...config.audio.music, subscriptionUntil: date } } })

test('subscription music is a note naming the track, its id and the condition, not a problem', () => {
  const r = musicCheck({ cut: clone(withMusic), config, entries: [ENTRY], today: '2026-11-13' })
  assert.deepEqual(r.problems, [])
  assert.match(r.notes.join('\n'), /Quiet Hours \(epidemic id 6f1c0a52-1b2c-4d3e-8f90-0a1b2c3d4e5f\)/)
  assert.match(r.notes.join('\n'), /while the subscription is active and the channel is safelisted/)
  // the rest of the check still passes: music never blocks on its own
  assert.deepEqual(run({ cut: withMusic }), [])
})

test('subscription music is a problem when audio.music.subscriptionUntil was yesterday', () => {
  const r = musicCheck({ cut: clone(withMusic), config: until('2026-11-12'), entries: [ENTRY], today: '2026-11-13' })
  assert.equal(r.problems.length, 1)
  assert.equal(r.problems[0].where, 'music')
  assert.match(r.problems[0].message, /2026-11-12/)
  assert.deepEqual(musicCheck({ cut: clone(withMusic), config: until('2026-11-13'), entries: [ENTRY], today: '2026-11-13' }).problems, [])
})

test('no music: no note and no problem, even after the subscription date', () => {
  assert.deepEqual(musicCheck({ cut: clone(CUT), config: until('2026-11-12'), entries: [ENTRY], today: '2026-11-13' }), { notes: [], problems: [] })
})

test('a music cue the index does not name, from the music library or the Epidemic inbox, is a subscription note', () => {
  const libs = { ...config, audio: { ...config.audio, music: { ...config.audio.music, library: '/lib/music' }, sfx: { ...config.audio.sfx, library: '/lib/sfx' } } }
  for (const file of ['/lib/music/ready/old-take-0a1b2c3d.wav', '/lib/sfx/inbox/epidemic/ES_Night Drive.wav']) {
    const r = musicCheck({ cut: clone({ ...withMusic, media: { 'music-quiet-hours': file } }), config: libs, entries: [ENTRY], today: '2026-11-13' })
    assert.deepEqual(r.problems, [])
    assert.match(r.notes.join('\n'), /not in the music index/)
    assert.match(r.notes.join('\n'), /while the subscription is active/)
  }
  const own = musicCheck({ cut: clone({ ...withMusic, media: { 'music-quiet-hours': '/elsewhere/own-bed.wav' } }), config: libs, entries: [ENTRY], today: '2026-11-13' })
  assert.deepEqual(own, { notes: [], problems: [] })
})

test('music with no readable music index is a note saying subscription music was not checked', () => {
  const r = musicCheck({ cut: clone(withMusic), config, entries: null, today: '2026-11-13' })
  assert.deepEqual(r.problems, [])
  assert.equal(r.notes.length, 1)
  assert.match(r.notes[0], /subscription/)
  assert.match(r.notes[0], /run yt audio music index/)
  // no music: nothing to check, so no note
  assert.deepEqual(musicCheck({ cut: clone(CUT), config, entries: null, today: '2026-11-13' }), { notes: [], problems: [] })
})
