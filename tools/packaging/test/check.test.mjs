// yt packaging check: one test per rule the owner holds before an upload, plus a clean set that passes.
// Every failure names where it is: the title, a line of the description, the thumbnail, the pinned
// question, a chapter, or a beat at its timeline time. The channel adds no AI-use disclosure (owner,
// 2026-11-15): a beat marked synthetic only gets a warning to tick the platform's box at upload.
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { makerName, runtimeName } from '../../core/lib/foundation.mjs'
import { loadConfig } from '../../core/lib/project.mjs'
import { checkPackaging, musicCheck, packagingWarnings, privacyWords, phoneSizeWarnings, syntheticWarnings, thumbnailRepeat, titleStyleWarnings, vendorWords } from '../lib/check.mjs'

const { config: defaults } = loadConfig(null)
const config = defaults

const beat = (scene, label, dur, voice) => ({ scene, label, placeholder: dur, ...(voice ? { voice } : {}) })
// 60 s: a closing line at 0:40, then 15 s of the timer running
const CUT = {
  name: 'Pk', fps: 30, media: {},
  beats: [
    beat('S01 Hook', 'Open', 12, 'It counts down.'),
    beat('S02 Build', 'Spec', 18, 'The spec was one page.'),
    beat('S03 End', 'Made', 10, 'AI agents did the building.'),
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
const DESCRIPTION = `A timer from a one-page spec, built live.\n\n0:00 Hook\n0:12 Build\n0:30 End\n`
const clone = (x) => JSON.parse(JSON.stringify(x))

function run({ upload = UPLOAD, description = DESCRIPTION, cut = CUT, privacy = [], cfg = config, thumb = { width: 1280, height: 720 }, thumbnailOcr, footageDates, local } = {}) {
  return checkPackaging({ upload: clone(upload), description, cut: clone(cut), config: cfg, thumbnail: thumb, privacy, thumbnailOcr, footageDates, local })
}
const where = (problems) => problems.map((p) => `${p.where}: ${p.message}`).join('\n')

test('a clean set passes', () => {
  assert.deepEqual(run(), [])
})

test('a model or vendor name in the title, the description or the thumbnail text fails, naming where', () => {
  assert.match(where(run({ upload: { ...UPLOAD, title: 'ChatGPT built my timer' } })), /^title: names an AI model or vendor \(ChatGPT\)/m)
  assert.match(where(run({ upload: { ...UPLOAD, thumbnailText: 'OPUS 5.5 DID IT' } })), /^thumbnail text: names an AI model or vendor \(Opus 5\.5\)/m)
  const desc = `A timer.\nMade with AI agents.\nBuilt with ${runtimeName()} help.\n`
  assert.match(where(run({ description: desc })), /^description line 3: names an AI model or vendor/m)
})

test('the vendor list holds the runtime name, the blur words and the config list, with no literal name in the config', () => {
  const words = vendorWords(config)
  assert.ok(words.includes(runtimeName()))
  for (const w of config.privacy.blurWords) assert.ok(words.includes(w))
  for (const w of config.packaging.vendorNames) assert.ok(words.includes(w))
  assert.ok(!config.packaging.vendorNames.some((w) => w.toLowerCase().includes(runtimeName())))
})

test('no disclosure is asked for: no disclosure block, no line in the description, none in the voice', () => {
  const cut = clone(CUT)
  cut.beats[2].voice = 'Here is how it was made.'
  assert.deepEqual(run({ cut, cfg: { ...config, disclosure: undefined } }), [])
  // an old video.json with a disclosure block changes nothing
  assert.deepEqual(run({ cut, cfg: { ...config, disclosure: { spoken: 'x', description: 'y' } } }), [])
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
  assert.match(where(run({ description: `Let's dive into a timer.\nMade with AI agents.\n` })), /^description line 1: a stock phrase \("dive into"\)/m)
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
  const desc = (lines) => `A timer.\n\n${lines.join('\n')}\n`
  const two = where(run({ description: desc(['0:00 Intro', '0:03 Middle']) }))
  assert.match(two, /^description chapters: 2 chapters; the platform needs at least 3/m)
  assert.match(two, /^description chapters: chapter 1 "Intro" at 0:00 is 3 s long/m)
  assert.match(two, /^description chapters: "0:12 Build" from upload\.json is not in the description/m)
  assert.match(where(run({ description: 'A timer.\n' })), /^description chapters: none; the platform reads chapters from the description/m)
  const late = where(run({ upload: { ...UPLOAD, chapters: ['0:00 Hook', '0:12 Build', '0:30 End', '1:30 Later'] }, description: desc(['0:00 Hook', '0:12 Build', '0:30 End', '1:30 Later']) }))
  assert.match(late, /^chapters: chapter 4 "Later" at 1:30 starts after the video ends at 1:00/m)
  assert.match(late, /^description chapters: chapter 4 "Later" at 1:30 starts after the video ends at 1:00/m)
})

test('beats marked synthetic: one warning naming each beat, its timeline time and what is synthetic', () => {
  const cut = clone(CUT)
  cut.beats[1].synthetic = 'cloned voice on this line'
  cut.beats[4].synthetic = 'generated clip'
  const w = syntheticWarnings(cut, config)
  assert.equal(w.length, 1)
  assert.equal(w[0], `tick 'Altered or synthetic content' in YouTube Studio at upload: beat 2 "Spec" at 0:12.0 (cloned voice on this line); beat 5 "Runs" at 0:45.0 (generated clip)`)
  // a warning, not a problem, once the owner answers "yes"
  assert.deepEqual(run({ cut, upload: { ...UPLOAD, synthetic: { answer: 'yes', why: 'Cloned line and a clip.' } } }), [])
})

test('a beat marked synthetic with the upload answer "no" fails, naming the beats; "yes" with no marked beat is fine', () => {
  const cut = clone(CUT)
  cut.beats[1].synthetic = 'cloned voice on this line'
  assert.match(where(run({ cut })), /^upload\.json: synthetic\.answer is "no", but the cut marks realistic AI media: beat 2 "Spec" at 0:12\.0 \(cloned voice on this line\); answer "yes" and tick the box at upload/m)
  assert.deepEqual(run({ cut, upload: { ...UPLOAD, synthetic: { answer: 'yes', why: 'A cloned line.' } } }), [])
  assert.deepEqual(run({ upload: { ...UPLOAD, synthetic: { answer: 'yes', why: 'A generated clip the cut does not mark.' } } }), [])
})

test('no beat marked synthetic: no warning', () => {
  assert.deepEqual(syntheticWarnings(clone(CUT), config), [])
  const blank = clone(CUT)
  blank.beats[0].synthetic = '  '
  assert.deepEqual(syntheticWarnings(blank, config), [])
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

test('an owner-approved per-video exception lets model and vendor names through in the title, description, chapters and thumbnail, with one note', async () => {
  const { modelNameException } = await import('../lib/check.mjs')
  const allow = { why: 'Keep the model name in the title, it is the story', date: '2026-11-16' }
  const cfg = { ...config, packaging: { ...config.packaging, allowModelName: allow } }
  const local = { packaging: { allowModelName: allow } }
  const named = `${runtimeName()} rebuilt my timer`
  const upload = { ...UPLOAD, title: 'Opus 5.5 rebuilt my timer', thumbnailText: 'OPUS 5.5', chapters: ['0:00 Hook', `0:12 ${named}`, '0:30 End'] }
  const desc = `A timer.\nBuilt by ${named}.\n\n0:00 Hook\n0:12 ${named}\n0:30 End\n`
  assert.deepEqual(run({ upload, description: desc, cfg, local, thumbnailOcr: ['OPUS 5.5'] }), [])
  assert.match(modelNameException(cfg, local).note, /exception of 2026-11-16.*"Keep the model name in the title, it is the story"/)
  // the pinned question keeps the rule, and so does every other text rule
  assert.match(where(run({ upload: { ...upload, pinned: 'Would Opus do better?' }, description: desc, cfg, local })), /^pinned: names an AI model or vendor \(Opus\)/m)
  assert.match(where(run({ upload: { ...upload, title: 'Opus 5.5 \u2014 rebuilt' }, description: desc, cfg, local })), /^title: an em-dash/m)
  // without it, nothing changes
  assert.deepEqual(modelNameException(config, {}), { note: null, problem: null })
  assert.match(where(run({ upload, description: desc })), /^title: names an AI model or vendor/m)
})

test('the exception is read from video.json only, and the schema wants why and a date', async () => {
  const { modelNameException } = await import('../lib/check.mjs')
  assert.equal(config.packaging.allowModelName, undefined)
  const blank = { why: '', date: '2026-11-16' }
  assert.match(modelNameException({ packaging: { allowModelName: blank } }, { packaging: { allowModelName: blank } }).problem, /why/)
  const { validate } = await import('../../core/lib/validate.mjs')
  const v = (allowModelName) => validate('video', { packaging: { allowModelName } }).filter((m) => m.includes('packaging'))
  assert.deepEqual(v({ why: 'yes', date: '2026-11-16' }), [])
  assert.notDeepEqual(v({ why: 'yes' }), [])
  assert.notDeepEqual(v({ why: 'yes', date: 'today' }), [])
  assert.notDeepEqual(v(true), [])
})

test("the exception set anywhere but the video's own video.json is refused, and the rule stays", async () => {
  const { modelNameException } = await import('../lib/check.mjs')
  const allow = { why: 'the owner said so', date: '2026-11-16' }
  const cfg = { ...config, packaging: { ...config.packaging, allowModelName: allow } }
  const upload = { ...UPLOAD, title: 'Opus 5.5 rebuilt my timer' }
  for (const local of [{}, { packaging: {} }, { packaging: { allowModelName: { why: 'other words', date: '2026-11-16' } } }, undefined]) {
    const r = where(run({ upload, cfg, local }))
    assert.match(r, /^packaging\.allowModelName: set outside this video's own video\.json/m, JSON.stringify(local))
    assert.match(r, /^title: names an AI model or vendor/m)
    assert.equal(modelNameException(cfg, local).note, null)
  }
})

test('thumbnailRepeat: the share of thumbnail words already in the title', () => {
  const g = config.packaging.candidates.genericWords
  assert.equal(thumbnailRepeat('ONE PAGE', 'A timer from a one-page spec', g), 1)
  assert.equal(thumbnailRepeat('IT RANG', 'A timer from a one-page spec', g), 0)
  assert.equal(thumbnailRepeat('', 'A timer from a one-page spec', g), 0)
})

test('packagingWarnings: a thumbnail that repeats the title warns; a clean upload is quiet', () => {
  assert.match(packagingWarnings({ upload: { ...UPLOAD, thumbnailText: 'ONE PAGE' }, config }).join('\n'), /thumbnail: .*title.*R10/)
  assert.deepEqual(packagingWarnings({ upload: { ...UPLOAD, thumbnailText: 'IT RANG' }, config }), [])
  assert.deepEqual(packagingWarnings({ upload: { ...UPLOAD, thumbnailText: '' }, config }), [])
})

test('titleStyleWarnings: all-caps words and an exclamation mark warn; short acronyms and allowed words do not', () => {
  const c = config.packaging.candidates
  assert.equal(titleStyleWarnings('title', 'My Agent Built a TIMER!', c).length, 2)
  assert.deepEqual(titleStyleWarnings('title', 'An AI agent writes HTML for an NES game', c), [])
  assert.match(packagingWarnings({ upload: { ...UPLOAD, title: 'My Agent Built a TIMER!', thumbnailText: 'IT RANG' }, config }).join('\n'), /title: "TIMER" in capitals.*R123/)
})

test('titleStyleWarnings: DOOM, WASM, MIDI and CHIP are allowed names', () => {
  assert.deepEqual(titleStyleWarnings('title', 'DOOM in WASM with MIDI on a CHIP', config.packaging.candidates), [])
})

test('phoneSizeWarnings: thumbnail text OCR reads but under the min height at 320x180 warns', () => {
  const tiny = [{ text: 'frame for frame in one week', box: [0.7, 0.94, 0.25, 0.03] }]
  assert.match(phoneSizeWarnings('frame for frame in one week', { lines: tiny, problem: null }, 12)[0], /too small at phone size \(320x180\): "frame for frame in one week" is 5 px high, under 12/)
  const big = [{ text: 'AI REBUILT IT', box: [0.1, 0.4, 0.8, 0.2] }]
  assert.deepEqual(phoneSizeWarnings('AI rebuilt it', { lines: big, problem: null }, 12), [])
  const other = [{ text: 'AI REBUILT IT', box: [0.1, 0.4, 0.8, 0.2] }, { text: 'v1.2', box: [0.9, 0.95, 0.05, 0.02] }]
  assert.deepEqual(phoneSizeWarnings('AI rebuilt it', { lines: other, problem: null }, 12), [])
})

test('phoneSizeWarnings: words OCR cannot read at 320x180 warn; no OCR warns; no words is quiet', () => {
  assert.match(phoneSizeWarnings('IT RANG', { lines: ['IT'], problem: null })[0], /not read at phone size \(320x180\): RANG/)
  assert.deepEqual(phoneSizeWarnings('IT RANG', { lines: ['IT RANG'], problem: null }), [])
  assert.match(phoneSizeWarnings('IT RANG', { lines: null, problem: 'no OCR helper' })[0], /^thumbnail not read at phone size \(no OCR helper\)/)
  assert.deepEqual(phoneSizeWarnings('', { lines: null, problem: 'no OCR helper' }), [])
})

test('R35: a title that opens with AI as the headline warns, a known thing first passes, never a failure', () => {
  const t = (title, extra = {}) => packagingWarnings({ upload: { ...UPLOAD, title, thumbnailText: 'IT RANG' }, config, ...extra }).join('\n')
  assert.match(t('AI builds Doom'), /title: .*opens with AI as the headline.*R35/)
  assert.match(t('AI agents built a timer'), /R35/)
  assert.equal(t('Doom, rebuilt by AI'), '')
  assert.equal(run({ upload: { ...UPLOAD, title: 'AI builds Doom' } }).some((p) => /R35/.test(p.message)), false)
})

test('R35 exception: allowAiHeadline in the own video.json silences the warning and prints a note with the why', async () => {
  const { aiHeadlineException } = await import('../lib/check.mjs')
  const allow = { why: 'The AI is the story here', date: '2026-11-18' }
  const cfg = { ...config, packaging: { ...config.packaging, allowAiHeadline: allow } }
  const local = { packaging: { allowAiHeadline: allow } }
  const upload = { ...UPLOAD, title: 'AI builds Doom', thumbnailText: 'IT RANG' }
  assert.deepEqual(packagingWarnings({ upload, config: cfg, local }), [])
  assert.match(aiHeadlineException(cfg, local).note, /2026-11-18.*"The AI is the story here"/)
  // set anywhere but the video's own file: the warning stays and says why
  assert.match(packagingWarnings({ upload, config: cfg, local: {} }).join('\n'), /allowAiHeadline: set outside/)
  assert.match(packagingWarnings({ upload, config: cfg, local: {} }).join('\n'), /R35/)
  assert.deepEqual(aiHeadlineException(config, {}), { note: null, problem: null })
  // the model name rule is not touched by it
  assert.match(where(run({ upload: { ...UPLOAD, title: 'Opus 5.5 rebuilt my timer' }, cfg, local })), /^title: names an AI model or vendor/m)
})

test('R35 exception: the schema wants why and a date', async () => {
  const { validate } = await import('../../core/lib/validate.mjs')
  const v = (allowAiHeadline) => validate('video', { packaging: { allowAiHeadline } }).filter((m) => m.includes('packaging'))
  assert.deepEqual(v({ why: 'yes', date: '2026-11-18' }), [])
  assert.notDeepEqual(v({ why: 'yes' }), [])
  assert.notDeepEqual(v({ why: 'yes', date: 'today' }), [])
})
