import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const yt = fileURLToPath(new URL('../../yt/yt.mjs', import.meta.url))
const OFF = 'capture is off for this video (capture: final)\n'

function video(capture) {
  const dir = mkdtempSync(join(tmpdir(), 'yt-capture-final-'))
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, paths: { output: join(dir, 'out') }, capture }))
  const env = { ...process.env, YT_PROJECT: dir }
  return { dir, run: (...args) => spawnSync(process.execPath, [yt, ...args], { cwd: dir, encoding: 'utf8', env, timeout: 20000 }) }
}

// Only calls that stop at a usage error when the gate is missing, so a broken gate can never reach OBS or the
// machine's transcripts: the off line on them shows the gate runs before the arguments are even read.
const CALLS = [['rec'], ['rec', 'nope'], ['marker'], ['cast'], ['cast', 'nope'], ['moments', '--nope']]

test('in a final video yt rec, marker, cast and moments print the off line and exit 0 before anything else', () => {
  const v = video('final')
  for (const args of CALLS) {
    const r = v.run(...args)
    assert.equal(r.status, 0, `${args.join(' ')}: ${r.stderr}`)
    assert.equal(r.stdout, OFF, args.join(' '))
    assert.equal(r.stderr, '', args.join(' '))
  }
  assert.deepEqual(readdirSync(v.dir), ['video.json'])
  assert.equal(existsSync(join(v.dir, 'out')), false)
})

test('the object form { mode: "final" } is off too, and a build video is not stopped by the gate', () => {
  assert.equal(video({ mode: 'final' }).run('marker').stdout, OFF)
  const build = video('build')
  for (const args of CALLS) {
    const r = build.run(...args)
    assert.equal(r.status, 2, `${args.join(' ')}: the usage error, so the gate let it through`)
    assert.doesNotMatch(r.stdout, /capture is off/)
  }
})
