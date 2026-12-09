// The stand-in tile for a new shot not drawn yet, and a beat whose source is a picture. The fixture beats and the scenario
// lines come from a real animated story (what-if-boss-ai, night of 2026-12-08), where new shots showed old frames.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { loadConfig } from '../../core/lib/project.mjs'
import { extractFrames, planFrames } from '../lib/frames.mjs'
import { draftPictures } from '../lib/draft.mjs'
import { findPlate, isNewShot, noteParts, shotOfLabel, standinInfo, tileLines, withStandinTiles } from '../lib/standin-tile.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0
const skip = !hasFfmpeg && 'no ffmpeg'
const { config: base } = loadConfig(null)

function world() {
  const dir = mkdtempSync(join(tmpdir(), 'yt-standin-'))
  const plates = join(dir, 'plates')
  const shots = join(dir, 'shots')
  mkdirSync(plates, { recursive: true })
  mkdirSync(shots, { recursive: true })
  const scenario = readFileSync(join(here, 'fixtures', 'standin-scenario.md'), 'utf8').replaceAll('{{PLATES}}', plates)
  writeFileSync(join(dir, 'scenario.md'), scenario)
  const cut = JSON.parse(readFileSync(join(here, 'fixtures', 'standin-cut.json'), 'utf8').replaceAll('{{SHOTS}}', shots))
  if (hasFfmpeg) {
    for (const name of ['office@4x.png', 'P3-office-row.png']) spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x360', '-frames:v', '1', join(plates, name)])
    for (const id of ['S01-02', 'S01-03', 'S02-01']) spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30:duration=6', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', join(shots, `${id}.mp4`)])
  }
  const config = { ...base, slug: 'v', paths: { ...base.paths, output: join(dir, 'out') } }
  return { dir, plates, shots, scenario, cut, config }
}

test('a new shot is a standin that starts with "new"; a planned change on a built clip is not', () => {
  assert.equal(isNewShot({ standin: 'new shot not built yet' }), true)
  assert.equal(isNewShot({ standin: 'built clip shown, planned change not built yet' }), false)
  assert.equal(isNewShot({}), false)
})

test('the label gives the shot id and the framing', () => {
  assert.deepEqual(shotOfLabel('S02-01 F-DESK'), { shot: 'S02-01', framing: 'F-DESK' })
  assert.deepEqual(shotOfLabel('Opening card'), { shot: 'Opening card', framing: '' })
})

test('the note gives the plate, the purpose and the words on screen', () => {
  const { cut } = world()
  const p = noteParts(cut.beats[2].note)
  assert.equal(p.plate, 'office@4x.png')
  assert.equal(p.purpose, 'setup of Monday, the topic named (source: Greenhouse 2026, Irish Times 2026-10-18)')
  assert.deepEqual(p.words, [{ kind: 'BOSS', text: 'Interview time!' }])
  assert.deepEqual(noteParts(cut.beats[3].note).words, [], 'Text: none has no words')
  assert.deepEqual(noteParts('Purpose: a gag. Text: still up: SIGN "5 DAYS" (from S01-01). Sound: none.').words, [{ kind: 'SIGN', text: '5 DAYS' }])
})

test('the plate is found by the file name the note gives, through the scenario, else by the framing', () => {
  const w = world()
  // the note names only a file name; the scenario has its full path
  assert.equal(findPlate({ named: 'office@4x.png', framing: 'F-DESK', scenario: w.scenario, root: w.dir }), join(w.plates, 'office@4x.png'))
  // no plate in the note: the scenario line that lists the framing
  assert.equal(findPlate({ named: null, framing: 'R-WIDE', scenario: w.scenario, root: w.dir }), join(w.plates, 'P3-office-row.png'))
  assert.equal(findPlate({ named: 'nowhere.png', framing: 'NO-SUCH', scenario: w.scenario, root: w.dir }), null)
})

test('the tile lines: the purpose wrapped, then the words with their kind', () => {
  const w = world()
  const info = standinInfo(w.cut.beats[2], { scenario: w.scenario, root: w.dir })
  assert.equal(info.bar, 'NEW SHOT, NOT DRAWN YET   S02-01  F-DESK')
  const lines = tileLines(info)
  assert.ok(lines.purpose.length >= 2 && lines.purpose.every((l) => l.length <= 44))
  assert.deepEqual(lines.words, ['BOSS: "Interview time!"'])
})

test('new shots get a drawn tile over their plate; kept and edited beats keep their frame', { skip }, () => {
  const w = world()
  const plan = withStandinTiles(planFrames(w.cut, { config: w.config }), { cut: w.cut, root: w.dir, config: w.config, dir: join(w.dir, 'out', 'standins') })
  assert.deepEqual(plan.map((p) => p.kind), ['footage', 'footage', 'standin-tile', 'standin-tile'])
  assert.equal(plan[2].status, 'standin')
  assert.match(plan[2].note, /over office@4x\.png/)
  assert.match(plan[3].note, /over P3-office-row\.png/)
  // S02-02's shot file does not exist: without the tile it would be a blank "missing" card
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', plan[2].file], { encoding: 'utf8' })
  assert.equal(r.stdout.trim(), '1280,720')
  // drawn once: the same beat gives the same cached file
  const again = withStandinTiles(planFrames(w.cut, { config: w.config }), { cut: w.cut, root: w.dir, config: w.config, dir: join(w.dir, 'out', 'standins') })
  assert.equal(again[2].file, plan[2].file)
  // the storyboard draft plays the tile for that beat
  assert.deepEqual(draftPictures(plan)(2), { file: plan[2].file })
  // the frames step uses the tile as it is
  const tiles = extractFrames(plan, { dir: join(w.dir, 'out', 'frames'), width: 320 })
  assert.equal(tiles[2].image, plan[2].file)
})

test('a stand-in with no plate anywhere still gets a tile, on a plain ground', { skip }, () => {
  const w = world()
  const cut = { ...w.cut, beats: [{ ...w.cut.beats[3], note: 'Purpose: a reveal. Text: none.', label: 'S09-01 X-NONE' }], media: { S0202: join(w.shots, 'gone.mp4') } }
  const plan = withStandinTiles(planFrames(cut, { config: w.config }), { cut, root: w.dir, config: w.config, dir: join(w.dir, 'out', 'standins') })
  assert.equal(plan[0].kind, 'standin-tile')
  assert.match(plan[0].note, /no plate named/)
  assert.ok(existsSync(plan[0].file))
})

test('a beat whose source is a picture shows that picture, not a blank tile', { skip }, () => {
  const w = world()
  const cut = { name: 'c', fps: 30, media: { P: join(w.plates, 'P3-office-row.png') }, beats: [{ label: 'S04-01 H-NOOK', src: 'P', in: 1.5, dur: 3, evidence: 'render' }] }
  const plan = planFrames(cut, { config: w.config })
  assert.equal(plan[0].kind, 'footage')
  const tiles = extractFrames(plan, { dir: join(w.dir, 'out', 'frames'), width: 320 })
  assert.ok(tiles[0].image && existsSync(tiles[0].image), 'a frame was taken from the PNG')
  assert.equal(tiles[0].note, undefined, 'no "past the end of its source" note for a picture')
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width', '-of', 'csv=p=0', tiles[0].image], { encoding: 'utf8' })
  assert.equal(r.stdout.trim(), '320')
})
