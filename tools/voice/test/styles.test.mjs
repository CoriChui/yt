// Voice styles: the loader, the file paths and which style a video uses.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { validate } from '../../core/lib/validate.mjs'
import { listStyles, pastScript, readStyle, styleFiles, videoStyle } from '../lib/styles.mjs'

const STYLE = (id, more = {}) => ({ id, title: id, about: 'a kind of video', wpm: { min: 150, max: 170, why: 'owner' }, source: { made: '2026-12-09' }, ...more })

function foundation(styles) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-styles-')))
  for (const [id, s] of Object.entries(styles)) {
    fs.mkdirSync(path.join(dir, 'voice-styles', id), { recursive: true })
    fs.writeFileSync(path.join(dir, 'voice-styles', id, 'style.json'), typeof s === 'string' ? s : JSON.stringify(s))
  }
  return dir
}

function video(dir, own = {}, files = {}) {
  const root = path.join(dir, 'video')
  fs.mkdirSync(root, { recursive: true })
  fs.writeFileSync(path.join(root, 'video.json'), JSON.stringify({ slug: 'v', ...own }))
  for (const [f, x] of Object.entries(files)) fs.writeFileSync(path.join(root, f), JSON.stringify(x))
  return root
}

const config = (own = {}) => ({ channel: { id: 'agent-devlog' }, paths: { outputBase: '/out', output: '/out/v' }, voice: { mode: 'lines' }, ...own })

test('picture targets are optional style data and invalid rates or thresholds fail validation', () => {
  const picture = { onScreen: 2.4, reaction: 1.9, technical: 0.56 }
  assert.deepEqual(validate('voice-style', STYLE('a', { picture })), [])
  assert.deepEqual(readStyle('agent-devlog').picture, picture)
  for (const bad of [{ reaction: -1 }, { technical: '0.56' }, { low: 0 }, { low: 2 }, { high: 0.5 }, { minWords: 0 }, { minWords: 1.5 }, { other: 1 }]) {
    assert.ok(validate('voice-style', STYLE('a', { picture: bad })).length, JSON.stringify(bad))
  }
})

test('the list reads every style, sorted, and names a broken one', () => {
  const root = foundation({ zeta: STYLE('zeta'), alpha: STYLE('alpha'), bad: '{nope', wrong: STYLE('other') })
  const list = listStyles({ foundationRoot: root })
  assert.deepEqual(list.map((s) => s.id), ['alpha', 'bad', 'wrong', 'zeta'])
  assert.equal(list[0].style.title, 'alpha')
  assert.match(list[1].problems[0], /not valid JSON/)
  assert.match(list[2].problems[0], /id "other" is not its folder "wrong"/)
  assert.deepEqual(listStyles({ foundationRoot: path.join(root, 'none') }), [])
})

test('a style that fails the schema is refused with the schema line', () => {
  const root = foundation({ thin: { id: 'thin', title: 't' } })
  assert.throws(() => readStyle('thin', { foundationRoot: root }), /voice-style.*about|required property/)
  assert.throws(() => readStyle('gone', { foundationRoot: root }), /no voice style "gone"/)
})

test('files default to the style folder and the data folder; overrides point elsewhere', () => {
  const root = foundation({ a: STYLE('a'), b: STYLE('b', { files: { rules: 'channels/x/voice.md' }, bank: 'channels/x/voice/bank.json' }) })
  const a = styleFiles(readStyle('a', { foundationRoot: root }), { foundationRoot: root, outputBase: '/out' })
  assert.equal(a.rules, path.join(root, 'voice-styles', 'a', 'rules.md'))
  assert.equal(a.moves, path.join(root, 'voice-styles', 'a', 'moves.md'))
  assert.equal(a.lexicon, path.join(root, 'voice-styles', 'a', 'lexicon.json'))
  assert.equal(a.bank, '/out/voice-styles/a/bank.json')
  assert.equal(a.research, '/out/voice-styles/a/research')
  const b = styleFiles(readStyle('b', { foundationRoot: root }), { foundationRoot: root, outputBase: '/out' })
  assert.equal(b.rules, path.join(root, 'channels', 'x', 'voice.md'))
  assert.equal(b.patterns, path.join(root, 'voice-styles', 'b', 'patterns.md'))
  assert.equal(b.bank, '/out/channels/x/voice/bank.json')
})

test('a path that leaves its root is refused', () => {
  const root = foundation({ c: STYLE('c', { files: { rules: '../../etc/passwd' } }), d: STYLE('d', { bank: '../x.json' }) })
  assert.throws(() => styleFiles(readStyle('c', { foundationRoot: root }), { foundationRoot: root, outputBase: '/out' }), /leaves/)
  assert.throws(() => styleFiles(readStyle('d', { foundationRoot: root }), { foundationRoot: root, outputBase: '/out' }), /leaves/)
})

test('video.json takes voice.style and the owner\'s words, and refuses a bad id', () => {
  const base = { slug: 'v', title: 'V', pitch: { id: 'p1' } }
  assert.deepEqual(validate('video', { ...base, voice: { style: 'building-games', styleWhy: 'owner, 2026-12-09: "this one"' } }), [])
  assert.match(validate('video', { ...base, voice: { style: 'Not An Id' } }).join('\n'), /\/voice\/style must match pattern/)
})

test('past the script: a draft, a voice line after the first beat, a voice file', () => {
  const dir = foundation({})
  assert.equal(pastScript(video(path.join(dir, '1')), config()), null)
  assert.match(pastScript(video(path.join(dir, '2'), {}, { 'voice-draft.json': { beats: [] } }), config()), /voice-draft\.json/)
  const cut = { beats: [{ label: 'a', voice: 'the planned first line' }, { label: 'b' }] }
  assert.equal(pastScript(video(path.join(dir, '3'), {}, { 'cut.json': cut }), config()), null)
  cut.beats[1].voice = 'a second line'
  assert.match(pastScript(video(path.join(dir, '4'), {}, { 'cut.json': cut }), config()), /voice lines/)
  assert.match(pastScript(video(path.join(dir, '5')), config({ voice: { file: 'voice.wav' } })), /voice\.file/)
})

test('which style: the pick, the channel\'s from before styles, none, an unknown id', () => {
  const dir = foundation({ 'agent-devlog': STYLE('agent-devlog'), games: STYLE('games') })
  const opts = { foundationRoot: dir }
  const picked = videoStyle({ root: video(path.join(dir, 'p'), { voice: { style: 'games' } }), config: config(), ...opts })
  assert.deepEqual([picked.source, picked.id, picked.style.title], ['picked', 'games', 'games'])
  const old = videoStyle({ root: video(path.join(dir, 'o'), {}, { 'voice-draft.json': { beats: [] } }), config: config(), ...opts })
  assert.deepEqual([old.source, old.id], ['before', 'agent-devlog'])
  assert.match(old.note, /no voice style picked: using agent-devlog, the channel's style from before styles/)
  const story = videoStyle({ root: video(path.join(dir, 's'), {}, { 'voice-draft.json': { beats: [] } }), config: config({ channel: { id: 'story' } }), ...opts })
  assert.deepEqual([story.source, story.id, story.style], ['before', null, null])
  const none = videoStyle({ root: video(path.join(dir, 'n')), config: config(), ...opts })
  assert.deepEqual([none.source, none.id], ['none', null])
  assert.match(none.note, /pick a voice style first.*agent-devlog, games.*yt voice style pick/)
  const gone = videoStyle({ root: video(path.join(dir, 'g'), { voice: { style: 'gone' } }), config: config(), ...opts })
  assert.deepEqual([gone.source, gone.id, gone.style], ['unknown', 'gone', null])
  assert.match(gone.note, /voice\.style "gone" is not a style here/)
})

test('a channel config can\'t pick for its videos: only the video\'s own video.json counts', () => {
  const dir = foundation({ games: STYLE('games') })
  const r = videoStyle({ root: video(path.join(dir, 'c')), config: config({ voice: { mode: 'lines', style: 'games' } }), foundationRoot: dir })
  assert.equal(r.source, 'none')
})

test('no video folder: the channel\'s style when there is one, as before styles', () => {
  const dir = foundation({ 'agent-devlog': STYLE('agent-devlog') })
  const r = videoStyle({ root: null, config: config(), foundationRoot: dir })
  assert.deepEqual([r.source, r.id], ['before', 'agent-devlog'])
})

test('every style in the repo passes check: today\'s agent-devlog files, and building-games', async () => {
  const { checkStyle } = await import('../style.mjs')
  const ids = listStyles().map((s) => s.id)
  assert.ok(ids.includes('agent-devlog') && ids.includes('building-games'))
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-styles-out-'))
  for (const id of ids) assert.deepEqual(checkStyle(id, { outputBase: out }).errors, [], id)
  const ad = styleFiles(readStyle('agent-devlog'), { outputBase: '/m' })
  assert.match(ad.rules, /channels\/agent-devlog\/voice\.md$/)
  assert.equal(ad.bank, '/m/channels/agent-devlog/voice/bank.json')
  assert.equal(readStyle('agent-devlog').wpm.max, 138, 'the old 2.3 words a second')
  assert.deepEqual([readStyle('building-games').wpm.min, readStyle('building-games').wpm.max], [150, 170])
})
