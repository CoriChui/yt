// The speech listener and the guide voice: logic that runs anywhere, and real runs that skip when the Mac lacks swiftc or the
// guide environment (the way tools/audio/test/tts.test.mjs skips).
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { buildListener, listenState, micStatus } from '../lib/listener.mjs'

test('listenState says missing, stale or fresh from the file times', () => {
  const stat = (m) => (f) => (f in m ? { mtimeMs: m[f] } : null)
  assert.equal(listenState('/bin', '/src', stat({ '/src': 5 })), 'missing')
  assert.equal(listenState('/bin', '/src', stat({ '/src': 5, '/bin': 4 })), 'stale')
  assert.equal(listenState('/bin', '/src', stat({ '/src': 5, '/bin': 6 })), 'fresh')
})

test('a failed build reports why, and swiftc missing is named', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-listen-'))
  const bin = path.join(dir, 'listen')
  assert.deepEqual(buildListener(bin, { run: () => ({ status: 1, stderr: 'boom' }) }), { ok: false, error: 'boom' })
  assert.match(buildListener(bin, { run: () => ({ error: new Error('ENOENT') }) }).error, /swiftc not found/)
  assert.equal(micStatus(bin, () => ({ status: 0, stdout: 'denied\n' })), 'denied')
  assert.equal(micStatus(bin, () => ({ status: 1, stdout: '' })), null)
  fs.rmSync(dir, { recursive: true })
})

const swiftSkip = (process.platform !== 'darwin' || spawnSync('swiftc', ['--version']).status !== 0) && 'no swiftc'
test('the listener compiles once and reports the microphone permission without asking', { skip: swiftSkip, timeout: 180000 }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-listen-'))
  const bin = path.join(dir, 'listen')
  assert.equal(listenState(bin), 'missing')
  assert.deepEqual(buildListener(bin), { ok: true })
  assert.equal(listenState(bin), 'fresh')
  assert.match(micStatus(bin), /^(authorized|notDetermined|denied|restricted|unknown)$/)
  fs.rmSync(dir, { recursive: true })
})

const guidePython = path.join(os.homedir(), 'Library', 'Caches', 'yt', 'voice', 'tts', 'bin', 'python')
const kokoroSkip = (!fs.existsSync(guidePython) || spawnSync(guidePython, ['-I', '-c', 'import mlx_audio'], { stdio: 'ignore' }).status !== 0) && 'the guide voice (mlx-audio) is not installed'
test('guide.py reads a line into a draft-guide file with an index keyed by the slug', { skip: kokoroSkip, timeout: 300000 }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-guide-'))
  const list = path.join(dir, 'lines.json')
  fs.writeFileSync(list, JSON.stringify({ lines: [{ n: 1, slug: 'hook-1', text: 'Hello there.', slotStart: 0, slotEnd: 3 }] }))
  const py = new URL('../py/guide.py', import.meta.url).pathname
  const r = spawnSync(guidePython, ['-I', py, list, dir], { encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  const idx = JSON.parse(fs.readFileSync(path.join(dir, 'guides.json'), 'utf8'))
  assert.equal(idx['hook-1'].file, 'draft-guide-hook-1.wav')
  assert.ok(fs.existsSync(path.join(dir, 'draft-guide-hook-1.wav')))
  fs.rmSync(dir, { recursive: true })
})
