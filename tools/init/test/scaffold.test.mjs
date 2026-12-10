import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { slugify, planScaffold, conflicts, excludeWith } from '../lib/scaffold.mjs'
import { FOUNDATION_ROOT, rtPaths } from '../../core/lib/foundation.mjs'
import { validate } from '../../core/lib/validate.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const fixture = join(here, 'fixtures', 'pitch.json')
const initCli = join(here, '..', 'init.mjs')
const pitch = { id: '5a3c9e21-7b4d', title: 'Agent builds a timer', build: 'A timer.', whyNow: 'Sample.', packaging: { title: 'One Page, One Timer', query: 'ai agent cli' } }
const base = { dir: '/v/timer', slug: 'timer', pitch, foundationRoot: '/f', instructionsFileName: 'RT.md', outputBase: '/m/yt' }

test('slugify makes a lowercase dash slug', () => {
  assert.equal(slugify('Agent Builds a CLI, Fast!'), 'agent-builds-a-cli-fast')
})

test('slugify keeps slugs to 48 characters at a word break', () => {
  const s = slugify('An agent builds a tiny command-line timer from a one-page spec')
  assert.equal(s, 'an-agent-builds-a-tiny-command-line-timer-from-a')
  assert.ok(s.length <= 48)
})

test('plan writes video.json that validates', () => {
  const vj = planScaffold(base).files.find(f => f.path === '/v/timer/video.json')
  const obj = JSON.parse(vj.content)
  assert.deepEqual(validate('video', obj), [])
  assert.equal(obj.pitch.id, pitch.id)
  assert.equal(obj.title, pitch.title)
  // the channel adds no AI-use disclosure, so a new video.json has none
  assert.equal(obj.disclosure, undefined)
})

test('an older video.json with a disclosure block still validates', () => {
  const obj = JSON.parse(planScaffold(base).files.find(f => f.path === '/v/timer/video.json').content)
  assert.deepEqual(validate('video', { ...obj, disclosure: { spoken: 'AI agents did the building.', description: 'Made with AI agents.' } }), [])
})

test('instructions file imports foundation AGENTS.md, the channel rules, then the local one', () => {
  const f = planScaffold(base).files.find(f => f.path === '/v/timer/RT.md')
  assert.equal(f.content, '@/f/AGENTS.md\n@/f/channels/agent-devlog/rules.md\n@AGENTS.md\n')
})

test('a story init writes the channel into video.json and imports the story rules; the default channel writes no channel field', () => {
  const story = planScaffold({ ...base, channel: 'story' })
  const vj = JSON.parse(story.files.find(f => f.path === '/v/timer/video.json').content)
  assert.equal(vj.channel, 'story')
  assert.deepEqual(validate('video', vj), [])
  assert.equal(story.files.find(f => f.path === '/v/timer/RT.md').content, '@/f/AGENTS.md\n@/f/channels/story/rules.md\n@AGENTS.md\n')
  assert.equal(JSON.parse(planScaffold(base).files.find(f => f.path === '/v/timer/video.json').content).channel, undefined)
})

test('init --channel story writes the field; an unknown channel writes nothing and names the id', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-init-'))
  const r = runInit(dir, ['--channel', 'story'])
  assert.equal(r.status, 0, r.stderr)
  assert.equal(JSON.parse(readFileSync(join(dir, 'video.json'), 'utf8')).channel, 'story')
  assert.match(readFileSync(join(dir, rtPaths().instructionsFileName), 'utf8'), /channels\/story\/rules\.md\n@AGENTS\.md\n$/)
  const bad = mkdtempSync(join(tmpdir(), 'yt-init-'))
  const b = runInit(bad, ['--channel', 'nope'])
  assert.equal(b.status, 1)
  assert.match(b.stderr, /nope/)
  assert.equal(existsSync(join(bad, 'video.json')), false)
})

test('plan creates the stage folders and the output state folder', () => {
  const { dirs } = planScaffold(base)
  for (const d of ['hook', 'moments', 'packaging', 'measure']) assert.ok(dirs.includes(`/v/timer/${d}`), d)
  assert.ok(dirs.includes('/m/yt/timer/state'))
})

test('AGENTS.md carries the pitch', () => {
  const a = planScaffold(base).files.find(f => f.path === '/v/timer/AGENTS.md').content
  assert.match(a, /5a3c9e21-7b4d/)
  assert.match(a, /One Page, One Timer/)
})

test('conflicts lists every existing file', () => {
  const plan = planScaffold(base)
  const taken = new Set(['/v/timer/video.json', '/v/timer/cut.json'])
  assert.deepEqual(conflicts(plan, p => taken.has(p)).sort(), ['/v/timer/cut.json', '/v/timer/video.json'])
})

function runInit(dir, extra = []) {
  const out = mkdtempSync(join(tmpdir(), 'yt-out-'))
  const r = spawnSync(process.execPath, [initCli, '--pitch', '5a3c9e21', '--fixture', fixture, '--no-git', '--dir', dir, '--output-base', out, ...extra], { encoding: 'utf8' })
  return { ...r, out }
}

test('init with --fixture works with no scout database', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-init-'))
  const r = runInit(dir)
  assert.equal(r.status, 0, r.stderr)
  const vj = JSON.parse(readFileSync(join(dir, 'video.json'), 'utf8'))
  assert.equal(vj.slug, 'an-agent-builds-a-tiny-command-line-timer-from-a')
  for (const f of ['AGENTS.md', 'scratchpad.md', 'brief.md', 'editor-notes.md', 'cut.json', 'motion.json', '.gitignore']) assert.ok(existsSync(join(dir, f)), f)
  assert.match(readFileSync(join(dir, 'brief.md'), 'utf8'), /^## Who it is for$/m)
})

test('init creates the output folder with state/', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-init-'))
  const r = runInit(dir, ['--slug', 'timer'])
  assert.equal(r.status, 0, r.stderr)
  assert.ok(existsSync(join(r.out, 'timer', 'state')))
})

test('init exits 1 and writes nothing when video.json exists', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-init-'))
  writeFileSync(join(dir, 'video.json'), '{}')
  const r = runInit(dir)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /video\.json/)
  assert.equal(existsSync(join(dir, 'AGENTS.md')), false)
})

test('excludeWith adds the instructions file to .git/info/exclude once', () => {
  const name = rtPaths().instructionsFileName
  assert.equal(excludeWith('', name), `${name}\n`)
  assert.equal(excludeWith('# git ls-files --others --exclude-from=.git/info/exclude\n', name), `# git ls-files --others --exclude-from=.git/info/exclude\n${name}\n`)
  assert.equal(excludeWith(`x\n${name}\n`, name), `x\n${name}\n`)
  assert.equal(excludeWith('x', name), `x\n${name}\n`)
})

test('init with git lists the instructions file in .git/info/exclude', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-init-'))
  const out = mkdtempSync(join(tmpdir(), 'yt-out-'))
  const r = spawnSync(process.execPath, [initCli, '--pitch', '5a3c9e21', '--fixture', fixture, '--dir', dir, '--output-base', out], { encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  const name = rtPaths().instructionsFileName
  assert.ok(readFileSync(join(dir, '.git', 'info', 'exclude'), 'utf8').split('\n').includes(name))
  const status = spawnSync('git', ['status', '--porcelain'], { cwd: dir, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null' } }).stdout
  assert.ok(!status.includes(name), status)
})

test('the project template and the sample ignore outlier caches, thumbnails and the contact sheet', () => {
  for (const file of [join(here, '..', '..', '..', 'templates', 'project', 'gitignore'), join(here, '..', '..', '..', 'sample', '.gitignore')]) {
    const lines = readFileSync(file, 'utf8').split('\n')
    for (const p of ['hook/outliers/cache/', 'hook/outliers/thumbs/', 'hook/outliers/sheet.png']) assert.ok(lines.includes(p), `${file}: ${p}`)
  }
})

test('plan writes the packaging answers template, with no synthetic answer until the owner gives one', () => {
  const f = planScaffold(base).files.find(f => f.path === '/v/timer/packaging/upload.json')
  assert.ok(f, 'no packaging/upload.json planned')
  const u = JSON.parse(f.content)
  assert.equal(u.description, 'description.md')
  assert.deepEqual(u.synthetic, { answer: null, why: '' })
})

test('video.json links the idea report when the pitch has one, and has no idea key otherwise', () => {
  const vj = p => JSON.parse(p.files.find(f => f.path === '/v/timer/video.json').content)
  assert.deepEqual(vj(planScaffold({ ...base, ideaReport: '/x/report.html' })).idea, { report: '/x/report.html' })
  assert.equal('idea' in vj(planScaffold(base)), false)
})

test('a new video.json requires candidates', () => {
  const vj = JSON.parse(planScaffold(base).files.find(f => f.path === '/v/timer/video.json').content)
  assert.equal(vj.candidatesRequired, true)
  assert.deepEqual(vj.flow, { drive: true })
  assert.deepEqual(validate('video', vj), [])
})

test('a channel with a voice.md gets its import after the rules; one without gets none', () => {
  const real = planScaffold({ ...base, foundationRoot: FOUNDATION_ROOT }).files.find(f => f.path === '/v/timer/RT.md').content
  assert.equal(real, `@${FOUNDATION_ROOT}/AGENTS.md\n@${FOUNDATION_ROOT}/channels/agent-devlog/rules.md\n@${FOUNDATION_ROOT}/channels/agent-devlog/voice.md\n@AGENTS.md\n`)
  const story = planScaffold({ ...base, foundationRoot: FOUNDATION_ROOT, channel: 'story' }).files.find(f => f.path === '/v/timer/RT.md').content
  assert.equal(story.includes('voice.md'), false)
})
