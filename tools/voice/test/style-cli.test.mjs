// yt voice style list, show, pick, new and check, in process with a temp foundation root and a temp video folder.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { runtimeName } from '../../core/lib/foundation.mjs'
import { main, PENDING, STUB } from '../style.mjs'

const STYLE = (id, more = {}) => ({ id, title: `T ${id}`, about: 'a kind of video', wpm: { min: 150, max: 170, why: 'owner' }, source: { made: '2026-12-09', videos: 20, channels: 8 }, ...more })

function setup({ styles = { games: STYLE('games') }, own = {}, files = {} } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-style-cli-')))
  const fr = path.join(dir, 'foundation')
  for (const [id, s] of Object.entries(styles)) {
    fs.mkdirSync(path.join(fr, 'voice-styles', id), { recursive: true })
    fs.writeFileSync(path.join(fr, 'voice-styles', id, 'style.json'), JSON.stringify(s))
    for (const f of ['rules.md', 'moves.md']) fs.writeFileSync(path.join(fr, 'voice-styles', id, f), `# ${f}\n\nPlain words.\n`)
  }
  const root = path.join(dir, 'video')
  fs.mkdirSync(root)
  const out = path.join(dir, 'Movies')
  fs.writeFileSync(path.join(root, 'video.json'), `${JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { outputBase: out }, voice: { mode: 'lines' }, ...own }, null, 2)}\n`)
  for (const [f, x] of Object.entries(files)) fs.writeFileSync(path.join(root, f), JSON.stringify(x))
  const run = (...argv) => {
    const lines = { out: [], err: [] }
    let code
    try {
      code = main(argv, { cwd: root, env: { YT_PROJECT: '' }, foundationRoot: fr, now: Date.parse('2026-12-09T10:00:00Z'), out: (l) => lines.out.push(l), err: (l) => lines.err.push(l) })
    } catch (e) {
      lines.err.push(e.message)
      code = e.exit ?? 1
    }
    return { code, out: lines.out.join('\n'), err: lines.err.join('\n') }
  }
  const bank = (id, list) => {
    fs.mkdirSync(path.join(out, 'voice-styles', id), { recursive: true })
    fs.writeFileSync(path.join(out, 'voice-styles', id, 'bank.json'), JSON.stringify(list))
  }
  const video = () => JSON.parse(fs.readFileSync(path.join(root, 'video.json'), 'utf8'))
  return { dir, fr, root, out, run, bank, video }
}

test('list: id, title, speed, bank size and source, the video\'s own style marked', () => {
  const s = setup({ styles: { games: STYLE('games'), old: STYLE('old', { wpm: { max: 138, why: 'old' } }) }, own: { voice: { mode: 'lines', style: 'games' } } })
  s.bank('games', [{ quote: 'q one', situation: 'verdict' }, { quote: 'q two', situation: 'it_broke' }])
  const r = s.run('list')
  assert.equal(r.code, 0, r.err)
  assert.match(r.out, /^\* games {2}T games {2}150-170 wpm {2}bank 2 {2}20 videos, 8 channels, 2026-12-09$/m)
  assert.match(r.out, /^ {2}old {2}T old {2}up to 138 wpm {2}no bank yet {2}20 videos, 8 channels, 2026-12-09$/m)
  const j = JSON.parse(s.run('list', '--json').out)
  assert.deepEqual(j.map((x) => [x.id, x.bank, x.current]), [['games', 2, true], ['old', null, false]])
})

test('show: every file with its full path, and how the video\'s style was found', () => {
  const s = setup({ files: { 'voice-draft.json': { beats: [] } }, styles: { 'agent-devlog': STYLE('agent-devlog'), games: STYLE('games') } })
  const r = s.run('show')
  assert.equal(r.code, 0, r.err)
  assert.match(r.out, /no voice style picked: using agent-devlog/)
  assert.match(r.out, new RegExp(`rules +${path.join(s.fr, 'voice-styles', 'agent-devlog', 'rules.md').replace(/[/.]/g, '\\$&')}$`, 'm'))
  assert.match(r.out, /patterns +.*patterns\.md \(missing\)/)
  assert.match(r.out, /bank +.*voice-styles\/agent-devlog\/bank\.json \(missing\)/)
  assert.match(r.out, /150 to 170 words a minute/)
  assert.equal(JSON.parse(s.run('show', 'games', '--json').out).files.rules, path.join(s.fr, 'voice-styles', 'games', 'rules.md'))
  assert.match(s.run('show', 'nope').err, /no voice style "nope"/)
})

test('show with no id in a new video asks for the pick', () => {
  const r = setup().run('show')
  assert.equal(r.code, 1)
  assert.match(r.err, /pick a voice style first/)
})

test('pick writes voice.style and the owner\'s words, and needs both', () => {
  const s = setup()
  assert.match(s.run('pick', 'games').err, /--words/)
  assert.match(s.run('pick', 'nope', '--words', 'yes').err, /no voice style "nope"/)
  const r = s.run('pick', 'games', '--words', 'take games')
  assert.equal(r.code, 0, r.err)
  assert.match(r.out, /voice\.style is games/)
  const v = s.video()
  assert.equal(v.voice.style, 'games')
  assert.equal(v.voice.styleWhy, 'owner, 2026-12-09: "take games"')
  assert.equal(v.voice.mode, 'lines')
  assert.equal(fs.readFileSync(path.join(s.root, 'video.json'), 'utf8').endsWith('}\n'), true)
})

test('pick warns on an unjudged list and refuses a style the judge dropped', () => {
  const s = setup({ styles: { games: STYLE('games'), talk: STYLE('talk') } })
  const w = s.run('pick', 'games', '--words', 'take games')
  assert.equal(w.code, 0, w.err)
  assert.match(w.out, /warning: the pick stands on options that are not judged/)
  fs.mkdirSync(path.join(s.root, 'judge'), { recursive: true })
  const opt = (id, dropped) => ({ id, score: dropped ? 1 : 7, verdict: dropped ? 'dropped' : 'keep', fails: dropped ? [{ id: 'VS1', why: 'w' }] : [], notes: [], why: 'w' })
  fs.writeFileSync(path.join(s.root, 'judge', 'style.json'), JSON.stringify({ step: 'style', judge: { model: 'm', at: '2026-12-09T10:00:00Z' }, options: [opt('games', true), opt('talk', false)] }))
  assert.match(s.run('pick', 'games', '--words', 'take games').err, /games was dropped by the judge \(VS1\)/)
})

test('pick over a draft says the draft was written with the old style', () => {
  const s = setup({ styles: { 'agent-devlog': STYLE('agent-devlog'), games: STYLE('games') }, files: { 'voice-draft.json': { beats: [] } } })
  const r = s.run('pick', 'games', '--words', 'switch')
  assert.equal(r.code, 0, r.err)
  assert.match(r.out, /voice-draft\.json was written with agent-devlog/)
})

test('pick refuses a video with no voice', () => {
  const s = setup({ own: { voice: { mode: 'none' } } })
  assert.match(s.run('pick', 'games', '--words', 'w').err, /voice\.mode is none/)
})

test('new makes the style folder with stubs and the data folder, and refuses one that exists', () => {
  const s = setup()
  const r = s.run('new', 'cooking-shows', '--title', 'Cooking shows', '--category', 'home cooking')
  assert.equal(r.code, 0, r.err)
  const dir = path.join(s.fr, 'voice-styles', 'cooking-shows')
  const st = JSON.parse(fs.readFileSync(path.join(dir, 'style.json'), 'utf8'))
  assert.deepEqual([st.id, st.title, st.source.category, st.wpm.why], ['cooking-shows', 'Cooking shows', 'home cooking', PENDING])
  for (const f of ['rules.md', 'moves.md', 'patterns.md']) assert.match(fs.readFileSync(path.join(dir, f), 'utf8'), new RegExp(STUB))
  assert.ok(fs.statSync(path.join(s.out, 'voice-styles', 'cooking-shows', 'research', 'caps')).isDirectory())
  assert.match(s.run('new', 'cooking-shows', '--title', 'x').err, /already/)
  assert.match(s.run('new', 'Bad Id', '--title', 'x').err, /not a style id/)
  assert.match(s.run('new', 'x-y').err, /--title/)
})

test('check: a fresh style fails on its stubs and the unconfirmed speed', () => {
  const s = setup()
  s.run('new', 'cooking-shows', '--title', 'Cooking shows')
  const r = s.run('check', 'cooking-shows')
  assert.equal(r.code, 1)
  assert.match(r.out, /rules\.md is still the stub/)
  assert.match(r.out, /wpm is not confirmed by the owner yet/)
  assert.match(r.out, /warning: no bank yet/)
})

test('check: a finished style passes; vendor names, em-dashes, a bad range, a bad lexicon and a broken bank fail', () => {
  const s = setup()
  const dir = path.join(s.fr, 'voice-styles', 'games')
  s.bank('games', [{ quote: 'q', situation: 'verdict' }])
  fs.writeFileSync(path.join(dir, 'lexicon.json'), JSON.stringify({ field: { channels: 8, videos: 20, words: 100000 }, markers: { person: { i: 32.5 } } }))
  const ok = s.run('check', 'games')
  assert.equal(ok.code, 0, ok.out)
  assert.match(ok.out, /games: ok, bank 1/)
  fs.writeFileSync(path.join(dir, 'moves.md'), `Say it like ${runtimeName()} would — plainly.\n`)
  fs.writeFileSync(path.join(dir, 'lexicon.json'), JSON.stringify({ markers: { person: { i: 'lots' } } }))
  fs.writeFileSync(path.join(dir, 'style.json'), JSON.stringify(STYLE('games', { wpm: { min: 180, max: 170, why: 'x' } })))
  s.bank('games', [{ situation: 'verdict' }])
  const bad = s.run('check', 'games')
  assert.equal(bad.code, 1)
  assert.match(bad.out, /moves\.md names the runtime's vendor/)
  assert.match(bad.out, /moves\.md has an em-dash/)
  assert.match(bad.out, /wpm\.min 180 is over wpm\.max 170/)
  assert.match(bad.out, /lexicon\.json: field/)
  assert.match(bad.out, /lexicon\.json: markers\.person\.i is not a number/)
  assert.match(bad.out, /entry 1 has no quote/)
})

test('check with no id checks every style', () => {
  const s = setup({ styles: { games: STYLE('games'), more: STYLE('more') } })
  const r = s.run('check')
  assert.match(r.out, /games: ok/)
  assert.match(r.out, /more: ok/)
})

test('usage on a wrong word', () => {
  const r = setup().run('nope')
  assert.equal(r.code, 2)
  assert.match(r.err, /usage: yt voice style list/)
})

test('check names bank situations outside the style\'s list, and empty ones', () => {
  const s = setup({ styles: { games: STYLE('games', { situations: ['verdict', 'day_marker'] }) } })
  s.bank('games', [{ quote: 'q', situation: 'verdict' }, { quote: 'r', situation: 'roast_ai' }])
  const r = s.run('check', 'games')
  assert.match(r.out, /warning: bank situations not in the style's list: roast_ai/)
  assert.match(r.out, /warning: situations with no bank entries yet: day_marker/)
})
