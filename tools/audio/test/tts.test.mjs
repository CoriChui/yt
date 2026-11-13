import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { sayAvailable, tts, wavSec } from '../lib/tts.mjs'

const voice = { name: 'Samantha', wpm: 165 }
const tmp = () => mkdtempSync(join(tmpdir(), 'tts-'))

// stubs: say writes the aiff, ff writes the last argument (the wav); both count their calls
const stubs = () => {
  const calls = { say: [], ff: [] }
  return {
    calls,
    say: async (args) => { calls.say.push(args); writeFileSync(args[args.indexOf('-o') + 1], 'aiff') },
    ff: async (args) => { calls.ff.push(args); writeFileSync(args[args.length - 1], Buffer.alloc(78 + 192000)) },
  }
}

test('a line is made once and the cached file is reused', async () => {
  const dir = tmp()
  const s = stubs()
  const a = await tts('Hello there.', voice, dir, s)
  const b = await tts('Hello there.', voice, dir, s)
  assert.equal(a, b)
  assert.equal(s.calls.say.length, 1)
  assert.deepEqual(s.calls.say[0].slice(0, 4), ['-v', 'Samantha', '-r', '165'])
  assert.match(a, /tts-[0-9a-f]{12}\.wav$/)
  assert.ok(existsSync(a))
  assert.deepEqual(readdirSync(dir), [a.split('/').pop()], 'no aiff or part file is left behind')
  rmSync(dir, { recursive: true })
})

test('another line or another voice is another file', async () => {
  const dir = tmp()
  const s = stubs()
  const a = await tts('One.', voice, dir, s)
  const b = await tts('Two.', voice, dir, s)
  const c = await tts('One.', { name: 'Daniel', wpm: 165 }, dir, s)
  assert.equal(new Set([a, b, c]).size, 3)
  rmSync(dir, { recursive: true })
})

test('the ffmpeg step makes 48 kHz stereo 16-bit wav', async () => {
  const dir = tmp()
  const s = stubs()
  await tts('Hi.', voice, dir, s)
  const f = s.calls.ff[0]
  assert.ok(f.some((x) => String(x).includes('aresample=48000')))
  assert.deepEqual(f.slice(f.indexOf('-ac'), f.indexOf('-ac') + 2), ['-ac', '2'])
  assert.deepEqual(f.slice(f.indexOf('-c:a'), f.indexOf('-c:a') + 2), ['-c:a', 'pcm_s16le'])
  rmSync(dir, { recursive: true })
})

test('wavSec reads the length from the file size', () => {
  const dir = tmp()
  const f = join(dir, 'x.wav')
  writeFileSync(f, Buffer.alloc(78 + 192000 * 2))
  assert.equal(wavSec(f), 2)
  writeFileSync(f, Buffer.alloc(10))
  assert.equal(wavSec(f), 0)
  rmSync(dir, { recursive: true })
})

test('sayAvailable is false when the runner reports ENOENT, true when say runs', () => {
  assert.equal(sayAvailable({ run: () => ({ error: Object.assign(new Error('x'), { code: 'ENOENT' }), status: null }) }), false)
  assert.equal(sayAvailable({ run: () => ({ status: 0 }) }), true)
  assert.equal(sayAvailable({ run: () => ({ status: 1 }) }), false)
})

// The real say goes through the system speech service, which can hang (16 minutes on 2026-11-13). This say
// is killed after `ms` and rejects with code SAY_TIMEOUT, so the real test skips instead of blocking the suite.
const sayWithin = (ms, env = process.env) => (args) =>
  new Promise((resolve, reject) => {
    const p = spawn('say', args, { stdio: 'ignore', env })
    const timer = setTimeout(() => {
      p.kill('SIGKILL')
      reject(Object.assign(new Error(`macOS say did not finish in ${ms / 1000} s; the system speech service is stuck, not our code`), { code: 'SAY_TIMEOUT' }))
    }, ms)
    p.on('error', (e) => { clearTimeout(timer); reject(e) })
    p.on('close', (code) => { clearTimeout(timer); code === 0 ? resolve() : reject(new Error(`say failed with ${code}`)) })
  })

test('a say that hangs is killed after the time limit and rejects with SAY_TIMEOUT', async () => {
  const bin = tmp()
  writeFileSync(join(bin, 'say'), `#!${process.execPath}\nsetInterval(() => {}, 1000)\n`)
  chmodSync(join(bin, 'say'), 0o755)
  const started = Date.now()
  await assert.rejects(sayWithin(300, { ...process.env, PATH: `${bin}:${process.env.PATH}` })(['-o', join(bin, 'x.aiff'), 'hi']), { code: 'SAY_TIMEOUT' })
  assert.ok(Date.now() - started < 10000)
  rmSync(bin, { recursive: true })
})

const hasSay = !spawnSync('say', ['-v', '?'], { timeout: 10000, killSignal: 'SIGKILL' }).error // a stuck speech service skips, never hangs the suite
test('real say and ffmpeg make a short line', { skip: !hasSay && 'say is not installed' }, async (t) => {
  const dir = tmp()
  let f
  try { f = await tts('Hi.', voice, dir, { say: sayWithin(30000) }) } catch (e) {
    if (e.code !== 'SAY_TIMEOUT') throw e
    rmSync(dir, { recursive: true })
    return t.skip(e.message)
  }
  assert.ok(wavSec(f) > 0.2)
  rmSync(dir, { recursive: true })
})
