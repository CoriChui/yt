// yt voice edit set, replace, clear and show in a throwaway video folder (they never touch the recording, so no audio chain loads).
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const EDIT = pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'edit.mjs')).href
const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-line-edit-cli-')))
fs.writeFileSync(path.join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { outputBase: path.join(dir, 'Movies') } }))
const yt = (...args) => spawnSync(process.execPath, ['--input-type=module', '-e', `import { runEdit } from ${JSON.stringify(EDIT)}; await runEdit(${JSON.stringify(args)})`], { cwd: dir, encoding: 'utf8', env: { ...process.env, HOME: dir } })
const edits = () => JSON.parse(fs.readFileSync(path.join(dir, 'voice-edits.json'), 'utf8'))

test('set adds start, end and drops to a beat and keeps the owner words', () => {
  let r = yt('set', '6', '--start', "Since I've got", '--said', 'start with since')
  assert.equal(r.status, 0, r.stderr)
  r = yt('set', '6', '--drop', 'and look', '--drop', 'the crowd#2')
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(edits().lines['6'], { start: "Since I've got", said: 'start with since', drop: ['and look', 'the crowd#2'] })
  assert.match(yt('show').stdout, /beat 6: .*"start":"Since I've got"/)
})

test('replace stands alone, clear removes, bad input says what is wrong', () => {
  const take = path.join(dir, 'new.mp3')
  fs.writeFileSync(take, 'x')
  assert.equal(yt('replace', '21', take, '--text', 'Triple hit points.').status, 0)
  assert.deepEqual(edits().lines['21'], { replace: { file: take, text: 'Triple hit points.' } })
  assert.equal(yt('clear', '21').status, 0)
  assert.equal(edits().lines['21'], undefined)
  assert.match(yt('clear', '21').stderr, /beat 21 has no edit/)
  assert.match(yt('set', '0', '--start', 'x').stderr, /the beat must be a number/)
  assert.match(yt('set', '4').stderr, /say what to do/)
  assert.match(yt('replace', '4', path.join(dir, 'nope.mp3')).stderr, /no take at/)
  assert.match(yt('bogus').stderr, /usage: yt voice edit/)
})
