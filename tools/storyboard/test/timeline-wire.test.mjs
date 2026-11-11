import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { loadConfig } from '../../core/lib/project.mjs'
import { timelinePage } from '../lib/timeline-page.mjs'
import { loadFixtureCut } from './helpers.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const yt = join(here, '..', '..', 'yt', 'yt.mjs')
const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0
const skip = !hasFfmpeg && 'no ffmpeg'

function video(cut, side = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'yt-tlwire-'))
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p' }, paths: { output: join(dir, 'out'), outputBase: join(dir, 'base') } }))
  writeFileSync(join(dir, 'cut.json'), JSON.stringify(cut))
  for (const [name, text] of Object.entries(side)) writeFileSync(join(dir, name), text)
  const run = (...a) => spawnSync(process.execPath, [yt, 'storyboard', ...a], { cwd: dir, encoding: 'utf8', env: { ...process.env, YT_PROJECT: dir } })
  const page = () => readFileSync(join(dir, 'out', 'storyboard', 'cut-storyboard.html'), 'utf8')
  return { dir, run, page }
}
const plain = (n, extra = {}) => ({ name: 'c', fps: 30, media: {}, beats: Array.from({ length: n }, (_, i) => ({ label: `B${i + 1}`, placeholder: 2, ...extra })) })
const cfgFor = () => {
  const { config } = loadConfig(null)
  return { ...config, paths: { ...config.paths, output: mkdtempSync(join(tmpdir(), 'yt-tlout-')) } }
}

test('yt storyboard writes the timeline into the page, lanes before the cards', { skip }, () => {
  const v = video(loadFixtureCut())
  const r = v.run()
  assert.equal(r.status, 0, r.stderr)
  const html = v.page()
  assert.match(html, /id="tl-data"/)
  assert.ok(html.indexOf('class="tl') < html.indexOf('<main>'))
})

test('a cut with no voice, no scenes, no motion list and no scratchpad still gets a page', { skip }, () => {
  const v = video(plain(3))
  const r = v.run()
  assert.equal(r.status, 0, r.stderr)
  assert.match(v.page(), /id="tl-data"/)
})

test('a broken motion list falls back with a line and never crashes the command', { skip }, () => {
  const v = video(plain(3), { 'motion.json': '{ nope' })
  const r = v.run()
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stderr, /motion\.json/)
  assert.match(v.page(), /id="tl-data"/)
})

test('a malformed report.json is named on stderr and the page is still written', { skip }, () => {
  const v = video(plain(2))
  // verifyDir is <output>/verify/<cut name>/report.json
  const vd = join(v.dir, 'out', 'verify', 'cut')
  mkdirSync(vd, { recursive: true })
  writeFileSync(join(vd, 'report.json'), '{ broken')
  const r = v.run()
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stderr, /report\.json/)
  assert.match(v.page(), /<main>/)
})

test('a cut the reader rejects stops with one line that points at yt cut lint', { skip }, () => {
  const cut = plain(2)
  cut.beats[0].voice = 'Hi.'
  cut.beats[0].voiceAt = -1
  const r = video(cut).run()
  assert.notEqual(r.status, 0)
  assert.match(r.stderr, /yt cut lint/)
})

test('a throw inside the timeline is one warning and no parts, so the caller keeps its cards', () => {
  const lines = []
  const out = timelinePage(plain(2), { config: cfgFor(), file: '/x/cut.json', root: '/x' }, { build: () => { throw new Error('boom') }, warn: (m) => lines.push(m) })
  assert.equal(out, null)
  assert.equal(lines.length, 1)
  assert.match(lines[0], /boom/)
  assert.match(lines[0], /yt cut lint/)
})

test('a cut readCut rejects gives null and one line that points at yt cut lint', () => {
  const cut = plain(1)
  cut.beats[0].voice = 'Hi.'
  cut.beats[0].voiceAt = -1
  const lines = []
  const out = timelinePage(cut, { config: cfgFor(), file: '/x/cut.json', root: '/x' }, { warn: (m) => lines.push(m) })
  assert.equal(out, null)
  assert.equal(lines.length, 1)
  assert.match(lines[0], /yt cut lint/)
})

test('the parts come back whole on a good cut', () => {
  const out = timelinePage(loadFixtureCut(), { config: cfgFor(), file: '/x/cut.json', root: '/x', htmlDir: '/o' }, { warn: () => {} })
  assert.equal(typeof out.css, 'string')
  assert.equal(typeof out.body, 'string')
  assert.match(out.script, /^<script/)
})

const PADFILE = '# Scratchpad\n## Decisions\n- D1 (a): first thing\n- D2 (b): second thing\n'

test('decisions and approval reach the page from the files in the video folder', { skip }, () => {
  const v = video(plain(2, { decisions: ['D1'] }), { 'scratchpad.md': PADFILE })
  const r = v.run()
  assert.equal(r.status, 0, r.stderr)
  const html = v.page()
  assert.match(html, /data-lane="decisions"/)
  assert.match(html, /second thing/)
  assert.match(html, /not approved yet/)
})

test('a scratchpad with no Decisions list gives one line, no lane, and the page', { skip }, () => {
  const v = video(plain(2), { 'scratchpad.md': '# Scratchpad\n\n## Gaps\n- nothing\n' })
  const r = v.run()
  assert.equal(r.status, 0, r.stderr)
  assert.equal((r.stderr.match(/scratchpad\.md/g) ?? []).length, 1)
  assert.doesNotMatch(v.page(), /data-lane="decisions"/)
  assert.match(v.page(), /<main>/)
})

test('no scratchpad at all is quiet', { skip }, () => {
  const v = video(plain(2))
  const r = v.run()
  assert.equal(r.status, 0, r.stderr)
  assert.doesNotMatch(r.stderr, /scratchpad/)
})

test('an approval file that cannot be read gives one line and the page', { skip }, () => {
  const v = video(plain(2))
  // a directory where the file should be: readFileSync throws EISDIR
  mkdirSync(join(v.dir, 'storyboard', 'approvals.jsonl'), { recursive: true })
  const r = v.run()
  assert.equal(r.status, 0, r.stderr)
  assert.equal((r.stderr.match(/approvals\.jsonl/g) ?? []).length, 1)
  assert.match(v.page(), /approval could not be read/)
  assert.match(v.page(), /<main>/)
})

test('verify statuses from report.json reach the side panel data', { skip }, () => {
  const v = video(plain(2))
  const vd = join(v.dir, 'out', 'verify', 'cut')
  mkdirSync(vd, { recursive: true })
  writeFileSync(join(vd, 'report.json'), JSON.stringify([{ beat: 1, label: 'B1', src: null, status: 'checked-ok' }]))
  const r = v.run()
  assert.equal(r.status, 0, r.stderr)
  assert.match(v.page(), /checked-ok/)
})
