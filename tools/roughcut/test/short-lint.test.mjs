import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { loadConfig } from '../../core/lib/project.mjs'
import { listConfig } from '../../core/lib/short.mjs'
import { lint } from '../lib/lint.mjs'
import { cutStampOf } from '../lib/stamp.mjs'
import { plainStyle } from '../../motion/test/helpers/styles.mjs'
import { NO_STYLE } from '../../motion/lib/short-style.mjs'

const base = loadConfig(null).config
const lc = { ...base, paths: { ...base.paths, output: '/m' }, shorts: { ...base.shorts, style: plainStyle() } }
const longRaw = { name: 'Tiny cut', fps: 30, width: 320, height: 180, media: { A: '/m/a.mp4' }, beats: [
  { label: 'Hook', src: 'A', in: 10, dur: 6 },
  { label: 'Fail', src: 'A', in: 30, dur: 8, pad: 1 },
  { label: 'Win', src: 'A', in: 50, dur: 10, speed: 2 },
  { label: 'Card', placeholder: 3 },
] }

// a fresh video folder with the long cut and the Short's folder; returns what each test needs
function setup() {
  const root = mkdtempSync(join(tmpdir(), 'yt-short-lint-'))
  writeFileSync(join(root, 'cut.json'), JSON.stringify(longRaw))
  mkdirSync(join(root, 'shorts', 'fast-fail'), { recursive: true })
  const file = join(root, 'shorts', 'fast-fail', 'cut.json')
  const sc = listConfig(lc, { root, file, exists: () => false })
  const stamp = cutStampOf({ raw: longRaw, file: join(root, 'cut.json'), root })
  return { root, file, sc, stamp }
}

const good = (stamp) => ({
  name: 'Fast fail', fps: 30, width: 1080, height: 1920, media: { A: '/m/a.mp4' },
  short: { from: '../../cut.json', fromStamp: stamp },
  beats: [
    { label: 'Hook', src: 'A', in: 11, dur: 4, hookEnd: true, voice: 'It failed in nine seconds flat.', from: { beat: 1, label: 'Hook' } },
    { label: 'Fail', src: 'A', in: 29, out: 37, from: { beat: 2, label: 'Fail' } },
    { label: 'Win', src: 'A', in: 52, dur: 6, from: { beat: 3, label: 'Win' } },
  ],
})
const problemsOf = (raw, s) => lint(raw, { config: s.sc, root: s.root, file: s.file }).problems.join('\n')

test('a Short with no frame on its footage beats: one needs-frame problem per footage beat', () => {
  const s = setup()
  const r = lint(good(s.stamp), { config: s.sc, root: s.root, file: s.file })
  const need = r.problems.filter(w => /needs frame/.test(w))
  assert.equal(need.length, 3)
  assert.match(need[0], /^beat 1 "Hook" at 0:00\.0.*: a footage beat in a portrait cut needs frame \(follow, crop, fit or stack\), or its 16:9 picture shows with bars$/)
  assert.deepEqual(r.problems.filter(w => !/needs frame/.test(w)), [])
})

test('a span past its long beat needs reach; pad and out are read the same way readCut does', () => {
  const s = setup()
  const b = good(s.stamp)
  b.beats[1].in = 28.9 // the long beat starts at 29 (in 30 minus pad 1)
  assert.match(problemsOf(b, s), /beat 2 "Fail" at .*: this beat runs 28\.9 to 37 s of \/m\/a\.mp4, past long beat 2's 29 to 38 s; say which moment it shows in reach: \{ "moment": "\.\.\." \}/)
  b.beats[1].reach = { moment: 'the crash, same take' }
  assert.doesNotMatch(problemsOf(b, s), /reach/)
  const w = good(s.stamp)
  w.beats[2].dur = 10.5
  assert.match(problemsOf(w, s), /beat 3 "Win" at .*past long beat 3's/)
  const inside = good(s.stamp)
  assert.doesNotMatch(problemsOf(inside, s), /reach/)
})

test('another real recording of the same moment needs reach too', () => {
  const s = setup()
  const other = good(s.stamp)
  other.media.B = '/m/yt/tiny/b.mp4'
  other.beats[2].src = 'B'
  assert.match(problemsOf(other, s), /beat 3 "Win" at .*: this beat plays \/m\/yt\/tiny\/b\.mp4, not long beat 3's \/m\/a\.mp4; say which moment it shows in reach: \{ "moment": "\.\.\." \}/)
  other.beats[2].reach = { moment: 'the win, seen from the log' }
  assert.doesNotMatch(problemsOf(other, s), /reach|not long beat/)
})

test('reach needs a moment in words', () => {
  const s = setup()
  const b = good(s.stamp)
  b.beats[1].in = 20
  b.beats[1].reach = { moment: '  ' }
  assert.match(problemsOf(b, s), /beat 2 "Fail" at .*past long beat 2's/)
})

test('a Short keeps real order: from never goes back', () => {
  const s = setup()
  const back = good(s.stamp)
  back.beats[2].from = { beat: 1, label: 'Hook' }
  back.beats[2].in = 11
  back.beats[2].dur = 4
  assert.match(problemsOf(back, s), /beat 3 "Win" at .*: from goes back to long beat 1 after long beat 2; a Short keeps real order/)
  const same = good(s.stamp)
  same.beats[2] = { label: 'Fail 2', src: 'A', in: 31, dur: 3, from: { beat: 2, label: 'Fail' } }
  assert.doesNotMatch(problemsOf(same, s), /real order/)
})

test('a Short may go back in the long order only with the owner\'s words in from.waive.order', () => {
  const s = setup()
  const lint2 = (raw) => lint(raw, { config: s.sc, root: s.root, file: s.file })
  const flash = (waive) => {
    const b = good(s.stamp)
    b.beats[2].from = { beat: 1, label: 'Hook', ...(waive === undefined ? {} : { waive }) }
    b.beats[2].in = 11
    b.beats[2].dur = 4
    return b
  }
  const ok = lint2(flash({ order: 'go back to the first run here, it is a flashback' }))
  assert.doesNotMatch(ok.problems.join('\n'), /real order/)
  assert.match(ok.warnings.join('\n'), /beat 3 "Win" at .*: goes back to long beat 1 after long beat 2 on the owner's waiver \("go back to the first run here, it is a flashback"\)/)
  for (const bad of [undefined, { order: '' }, { order: '   ' }, { order: 5 }]) {
    const r = lint2(flash(bad))
    assert.match(r.problems.join('\n'), /from goes back to long beat 1 after long beat 2; a Short keeps real order/)
    assert.doesNotMatch(r.warnings.join('\n'), /on the owner's waiver/)
  }
  // a waived beat does not pull the order down: the next beat is compared with the highest long beat seen (2)
  const later = flash({ order: 'flashback, owner said so' })
  later.beats.push({ label: 'Back', src: 'A', in: 40, dur: 3, from: { beat: 1, label: 'Hook' } })
  const r = lint2(later)
  assert.equal((r.problems.join('\n').match(/real order/g) ?? []).length, 1)
  assert.match(r.problems.join('\n'), /beat 4 "Back" at .*: from goes back to long beat 1 after long beat 2/)
})

test('a Short plays only original recordings and renders from real code', () => {
  const s = setup()
  const b = good(s.stamp)
  b.media.D = '/Users/someone/Downloads/clip.mp4'
  b.beats[2].src = 'D'
  b.beats[2].reach = { moment: 'the win' }
  assert.match(problemsOf(b, s), /media "D" is \/Users\/someone\/Downloads\/clip\.mp4, outside .*the output folder; a Short uses only the original recordings and renders from real code/)
})

test('from must name the long beat as it is now, with footage, from the same file', () => {
  const s = setup()
  const renamed = good(s.stamp)
  renamed.beats[1].from.label = 'Crash'
  assert.match(problemsOf(renamed, s), /beat 2 "Fail" at .*: from names long beat 2 "Crash", but long beat 2 is now "Fail"/)
  const card = good(s.stamp)
  card.beats[2].from = { beat: 4, label: 'Card' }
  assert.match(problemsOf(card, s), /beat 3 "Win" at .*: from names long beat 4, which is a placeholder with no footage/)
  const past = good(s.stamp)
  past.beats[2].from = { beat: 9, label: 'Win' }
  assert.match(problemsOf(past, s), /beat 3 "Win" at .*: from names long beat 9 "Win", but the long cut has only 4 beats/)
  const other = good(s.stamp)
  other.media.B = '/m/b.mp4'
  other.beats[2].src = 'B'
  assert.match(problemsOf(other, s), /beat 3 "Win" at .*: this beat plays \/m\/b\.mp4, not long beat 3's \/m\/a\.mp4/)
  const none = good(s.stamp)
  delete none.beats[2].from
  assert.match(problemsOf(none, s), /beat 3 "Win" at .*: every footage beat of a Short needs from: \{ "beat": <long beat number>, "label": "<its label>" \}/)
})

test('the hook is the first beat, with hookEnd and a voice line', () => {
  const s = setup()
  const noEnd = good(s.stamp)
  delete noEnd.beats[0].hookEnd
  assert.match(problemsOf(noEnd, s), /beat 1 "Hook" at .*: the first beat is the hook: it alone has hookEnd: true/)
  const second = good(s.stamp)
  second.beats[1].hookEnd = true
  assert.match(problemsOf(second, s), /beat 2 "Fail" at .*: the first beat is the hook: it alone has hookEnd: true/)
  const silent = good(s.stamp)
  delete silent.beats[0].voice
  assert.match(problemsOf(silent, s), /beat 1 "Hook" at .*: the hook beat needs its hook line as voice/)
})

// 2026-11-25, owner: "Yes, everywhere": a Short may be read by the owner's clone, marked synthetic like the long cut.
test('synthetic on a Short beat is valid with the long cut\'s values; a non-string mark is the schema\'s problem', () => {
  const s = setup()
  const syn = good(s.stamp)
  syn.beats[0].synthetic = "a line in the owner's cloned voice"
  assert.doesNotMatch(problemsOf(syn, s), /synthetic/)
  syn.beats[2].synthetic = true
  assert.doesNotMatch(problemsOf(syn, s), /a Short has no synthetic media/)
  assert.match(problemsOf(syn, s), /synthetic/)
})

test('a Short read by the clone: a voiced beat with no synthetic mark is a lint problem, as on the long cut', () => {
  const s = setup()
  const dir = join(s.root, 'shorts', 'fast-fail')
  writeFileSync(join(dir, 'voice.wav'), '')
  writeFileSync(join(dir, 'voice.json'), JSON.stringify({ clone: true, mode: 'read', lines: [{ n: 1, beat: 1, label: 'Hook', line: 'It failed in nine seconds flat.' }] }))
  const sc = listConfig(lc, { root: s.root, file: s.file })
  assert.equal(sc.voice.file, 'shorts/fast-fail/voice.wav')
  const raw = good(s.stamp)
  const p = lint(raw, { config: sc, root: s.root, file: s.file }).problems.join('\n')
  assert.match(p, /beat 1 "Hook" at .*: the line is in the owner's cloned voice and has no synthetic mark; run yt voice clone mark --write \(this cannot be waived\)/)
  raw.beats[0].synthetic = "a line in the owner's cloned voice"
  assert.doesNotMatch(lint(raw, { config: sc, root: s.root, file: s.file }).problems.join('\n'), /cloned voice|synthetic/)
  rmSync(s.root, { recursive: true, force: true })
})

test('story.thresholds, a landscape size or a missing short object are refused in a Short', () => {
  const s = setup()
  const th = { ...good(s.stamp), story: { thresholds: { minPeaks: 0 } } }
  assert.match(problemsOf(th, s), /a Short takes its story thresholds from config shorts\.story; remove story\.thresholds/)
  const wide = { ...good(s.stamp), width: 1920, height: 1080, fps: 60 }
  assert.match(problemsOf(wide, s), /a Short is 1080x1920 at 30 fps \(config shorts\); this list is 1920x1080 at 60/)
  const bare = good(s.stamp)
  delete bare.short
  assert.match(problemsOf(bare, s), /a Short needs a top-level short object: \{ "from": "\.\.\/\.\.\/cut\.json", "fromStamp": "<the long cut's stamp>" \}/)
})

test('a short object outside shorts/<name>/ is refused', () => {
  const s = setup()
  const p = lint(good(s.stamp), { config: lc, root: s.root, file: join(s.root, 'cut.json') }).problems.join('\n')
  assert.match(p, /a list with a short object must sit at shorts\/<name>\/cut\.json/)
})

test('a moved long cut stamp is a warning, not a problem', () => {
  const s = setup()
  const r = lint(good('0'.repeat(64)), { config: s.sc, root: s.root, file: s.file })
  assert.deepEqual(r.problems.filter(p => !/needs frame/.test(p)), [])
  assert.match(r.warnings.join('\n'), /the long cut changed since this Short was planned \(stamp 00000000 then, [0-9a-f]{8} now\); check every from/)
})

test('a missing or broken long cut is one plain problem, no stack trace', () => {
  const s = setup()
  rmSync(join(s.root, 'cut.json'))
  const p = lint(good(s.stamp), { config: s.sc, root: s.root, file: s.file }).problems
  assert.equal(p.filter(x => /short\.from must be the long cut \.\.\/\.\.\/cut\.json/.test(x)).length, 1)
  writeFileSync(join(s.root, 'cut.json'), '{ not json')
  assert.match(problemsOf(good(s.stamp), s), /short\.from must be the long cut/)
  assert.doesNotMatch(problemsOf(good(s.stamp), s), /at .*\.mjs:\d+/)
})

test('a long cut that does not read is named once, and from is not checked', () => {
  const s = setup()
  writeFileSync(join(s.root, 'cut.json'), JSON.stringify({ ...longRaw, beats: [{ label: 'Hook', src: 'Z', in: 0, dur: 1 }] }))
  const p = problemsOf(good(s.stamp), s)
  assert.match(p, /the long cut \.\.\/\.\.\/cut\.json has problems, so the beats' from cannot be checked; run yt cut lint on it first/)
  assert.doesNotMatch(p, /from names long beat/)
})

test('short.from must point at the long cut', () => {
  const s = setup()
  const b = good(s.stamp)
  b.short.from = '../other.json'
  assert.match(problemsOf(b, s), /short\.from must be the long cut \.\.\/\.\.\/cut\.json \(/)
})

test('a portrait cut that is not a Short still needs a frame on its footage', () => {
  const s = setup()
  const raw = { name: 'Tall', fps: 30, width: 1080, height: 1920, media: { A: '/m/a.mp4' }, beats: [{ label: 'One', src: 'A', in: 0, dur: 2 }] }
  const r = lint(raw, { config: lc, root: s.root, file: join(s.root, 'tall.json') })
  assert.match(r.problems.join('\n'), /beat 1 "One" at .*: a footage beat in a portrait cut needs frame/)
})

test('a long-video cut list lints exactly as before', () => {
  const s = setup()
  assert.deepEqual(lint(longRaw, { config: lc, root: s.root, file: join(s.root, 'cut.json') }), lint(longRaw, { config: lc, root: s.root }))
})

test('the long cut is read with the video config: a meme cue in it does not fail every Short', () => {
  const root = mkdtempSync(join(tmpdir(), 'yt-short-lint-meme-'))
  const out = join(root, 'out')
  mkdirSync(join(out, 'memes'), { recursive: true })
  writeFileSync(join(out, 'memes', 'yes.wav'), '')
  const video = { ...lc, paths: { ...lc.paths, output: out } }
  const withMeme = { ...longRaw, sfx: [{ at: 1, file: 'yes.wav', meme: 'yes-meme' }] }
  writeFileSync(join(root, 'cut.json'), JSON.stringify(withMeme))
  mkdirSync(join(root, 'shorts', 'fast-fail'), { recursive: true })
  const file = join(root, 'shorts', 'fast-fail', 'cut.json')
  const sc = listConfig(video, { root, file, exists: () => false })
  const stamp = cutStampOf({ raw: withMeme, file: join(root, 'cut.json'), root })
  const p = lint(good(stamp), { config: sc, root, file }).problems
  assert.doesNotMatch(p.join('\n'), /long cut .* has problems/)
})

test('a long cut that does not read says why', () => {
  const s = setup()
  writeFileSync(join(s.root, 'cut.json'), JSON.stringify({ ...longRaw, beats: [{ label: 'Hook', src: 'Z', in: 0, dur: 1 }] }))
  assert.match(problemsOf(good(s.stamp), s), /run yt cut lint on it first \(.*Z.*\)/)
})

test('a Short with no shorts.style is refused at lint with how to get one; a portrait list outside shorts/ is not', () => {
  const s = setup()
  const bare = { ...base, paths: { ...base.paths, output: '/m' } }
  const sc = listConfig(bare, { root: s.root, file: s.file, exists: () => false })
  const p = lint(good(s.stamp), { config: sc, root: s.root, file: s.file }).problems
  assert.ok(p.includes(NO_STYLE), p.join('\n'))
  const loose = join(s.root, 'portrait.json')
  const raw = { ...good(s.stamp) }
  delete raw.short
  raw.beats = raw.beats.map(({ from, hookEnd, ...b }) => b)
  assert.ok(!lint(raw, { config: bare, root: s.root, file: loose }).problems.includes(NO_STYLE))
})

test('a Short with a broken style names the style problem', () => {
  const s = setup()
  const bad = plainStyle()
  bad.palette.ink = 'red'
  const sc = listConfig({ ...lc, shorts: { ...lc.shorts, style: bad } }, { root: s.root, file: s.file, exists: () => false })
  assert.match(lint(good(s.stamp), { config: sc, root: s.root, file: s.file }).problems.join('\n'), /\/shorts\/style\/palette\/ink must match pattern/)
})

test('a stack panel label: a bad position or empty text is a problem on its beat', () => {
  const s = setup()
  const stack = (top, bottom) => ({ mode: 'stack', top: { crop: [0, 0, 1920, 1058], ...top }, bottom: { src: 'A', in: 29, crop: [0, 0, 1920, 1058], ...bottom } })
  const b = good(s.stamp)
  b.beats[1].frame = stack({ label: { text: 'REAL', pos: 'top-left' } }, { label: { text: 'OURS', pos: 'bottom-right' } })
  assert.doesNotMatch(problemsOf(b, s), /top label|bottom label/)
  b.beats[1].frame = stack({ label: { text: 'REAL', pos: 'middle' } }, { label: { text: '' } })
  assert.match(problemsOf(b, s), /beat 2 "Fail" at .*: top label: pos is one of top-left, top-right, bottom-left, bottom-right/)
  assert.match(problemsOf(b, s), /bottom label: text is 1 to 24 characters/)
})
