// A story channel video end to end, in a hermetic home: yt init --channel story, the instructions file, the build checks that need
// no media on a story-shaped cut, yt channel path, and yt measure writing only into the story channel's ranks file.
// Temp folders and a fake scout only. Nothing reads the real ~/Movies/yt or scout/data.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { before, test } from 'node:test'

import { FOUNDATION_ROOT, rtPaths } from '../../core/lib/foundation.mjs'

const YT = join(FOUNDATION_ROOT, 'tools', 'yt', 'yt.mjs')
const PITCH = join(FOUNDATION_ROOT, 'tools', 'init', 'test', 'fixtures', 'pitch.json')

// Narration over designed shots: a person, an explanation, a process. No artifact beat anywhere, no build on screen.
const CUT = {
  name: 'Story',
  media: {},
  beats: [
    { scene: 'S01', label: 'Opening', placeholder: 6, shows: 'person', goal: true, peak: 'reveal', voice: 'A man walks into a town that has no name.' },
    { scene: 'S01', label: 'Setup', placeholder: 8, shows: 'card', voice: 'Nobody there had ever left.' },
    { scene: 'S02', label: 'Turn', placeholder: 8, shows: 'process', peak: 'twist', voice: 'Then the bridge was gone.' },
    { scene: 'S02', label: 'End', placeholder: 5, shows: 'card', voice: 'He stayed.' },
  ],
}

const DETAIL = {
  videoId: 'abcdefghijk', title: 'Story', publishedAt: '2026-11-08T10:00:00Z', durationSec: 27, fetchedAt: '2026-11-10T10:00:00Z',
  views: 420, averageViewDuration: 12, averageViewPercentage: 45,
  retention: Array.from({ length: 100 }, (_, k) => ({ ratio: (k + 1) / 100, watchRatio: +(0.8 - (k + 1) / 1000).toFixed(4), relative: 0.5 })),
  traffic: [{ source: 'YT_SEARCH', views: 300, minutes: 9 }], reach: { impressions: 4000, ctr: 0.035, days: 1, lastDay: '20261108' },
}

let home
let dir
let out
let init

const run = (args, cwd = dir) => spawnSync(process.execPath, [YT, ...args], { cwd, encoding: 'utf8', env: { ...process.env, HOME: home, YT_PROJECT: '' } })

before(() => {
  home = mkdtempSync(join(tmpdir(), 'yt-story-home-'))
  dir = join(home, 'work', 'story-video')
  out = join(home, 'Movies', 'yt')
  mkdirSync(dir, { recursive: true })
  init = spawnSync(process.execPath, [join(FOUNDATION_ROOT, 'tools', 'init', 'init.mjs'), '--pitch', '5a3c9e21', '--fixture', PITCH, '--no-git', '--dir', dir, '--output-base', out, '--channel', 'story'], { encoding: 'utf8', env: { ...process.env, HOME: home } })
})

test('yt init --channel story scaffolds a folder whose video.json names the story channel', () => {
  assert.equal(init.status, 0, init.stderr)
  assert.equal(JSON.parse(readFileSync(join(dir, 'video.json'), 'utf8')).channel, 'story')
})

test('its instructions file imports the foundation rules, the story rules, then the local rules, and no build rules', () => {
  const text = readFileSync(join(dir, rtPaths().instructionsFileName), 'utf8')
  assert.equal(text, `@${FOUNDATION_ROOT}/AGENTS.md\n@${FOUNDATION_ROOT}/channels/story/rules.md\n@AGENTS.md\n`)
  assert.ok(existsSync(join(FOUNDATION_ROOT, 'channels', 'story', 'rules.md')))
  assert.doesNotMatch(text, /agent-devlog/)
})

test('the build checks that need no media give no build-only findings on a story-shaped cut', () => {
  writeFileSync(join(dir, 'cut.json'), JSON.stringify(CUT))
  const story = run(['cut', 'story', '--json'])
  assert.equal(story.status, 0, story.stdout + story.stderr)
  const { findings } = JSON.parse(story.stdout)
  const buildOnly = ['artifact-share', 'artifact-first', 'promise-first', 'built-first', 'artifact-last', 'ends-on-artifact']
  assert.deepEqual(findings.filter((f) => buildOnly.includes(f.rule)), [])
  assert.deepEqual(findings.filter((f) => f.level === 'error'), [])
  const lint = run(['cut', 'lint'])
  assert.equal(lint.status, 0, lint.stdout + lint.stderr)
})

test('yt channel path ideas points under channels/story in the hermetic home', () => {
  const r = run(['channel', 'path', 'ideas'])
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.stdout.trim(), join(home, 'Movies', 'yt', 'channels', 'story', 'ideas'))
  assert.equal(run(['channel']).stdout.trim().split(/\s+/)[0], 'story')
})

test('yt measure writes its row into the story ranks file only', () => {
  // a fake scout that prints the video detail, and the video's own pointer to it
  const scout = join(home, 'fake-scout')
  mkdirSync(join(scout, 'bin'), { recursive: true })
  writeFileSync(join(scout, 'detail.json'), JSON.stringify(DETAIL))
  writeFileSync(join(scout, 'bin', 'scout'), '#!/bin/sh\nhere=$(dirname "$0")/..\n[ "$1" = "--channel" ] && shift 2\ncase "$1" in\n  video-detail) cat "$here/detail.json" ;;\n  *) echo "no such recipe" >&2; exit 2 ;;\nesac\n')
  chmodSync(join(scout, 'bin', 'scout'), 0o755)
  const vj = JSON.parse(readFileSync(join(dir, 'video.json'), 'utf8'))
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ ...vj, scout: { root: scout } }))
  mkdirSync(join(dir, 'measure'), { recursive: true })
  writeFileSync(join(dir, 'measure', 'shipped.json'), JSON.stringify({ videoId: DETAIL.videoId, at: DETAIL.publishedAt }))

  const r = run(['measure', '--label', '48h'])
  assert.equal(r.status, 0, r.stdout + r.stderr)
  const yt = join(home, 'Movies', 'yt')
  const ranks = join(yt, 'channels', 'story', 'measure-ranks.jsonl')
  const rows = readFileSync(ranks, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
  assert.deepEqual(rows.map((x) => [x.videoId, x.label]), [[DETAIL.videoId, '48h']])
  // nothing landed in the old shared file or in agent-devlog's
  assert.equal(existsSync(join(yt, 'measure-ranks.jsonl')), false)
  assert.equal(existsSync(join(yt, 'channels', 'agent-devlog')), false)
  assert.deepEqual(readdirSync(join(yt, 'channels')), ['story'])
})
