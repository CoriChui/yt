import { test } from 'node:test'
import assert from 'node:assert/strict'

import { RETRY_ARGS, isBlock, runYtdlp } from '../lib/ytdlp.mjs'

const fail = stderr => ({ status: 1, stdout: '', stderr })
const ok = { status: 0, stdout: '{}', stderr: '' }

function fake(...answers) {
  const calls = []
  const spawn = (bin, args) => { calls.push(args); return answers[calls.length - 1] }
  return { spawn, calls }
}

test('isBlock: the bot check and a 429 count, other errors do not', () => {
  assert.equal(isBlock('ERROR: [youtube] x: Sign in to confirm you’re not a bot.'), true)
  assert.equal(isBlock('ERROR: unable to download: HTTP Error 429: Too Many Requests'), true)
  assert.equal(isBlock('ERROR: [youtube] x: Video unavailable'), false)
  assert.equal(isBlock(''), false)
})

test('a bot check on the first call retries once with the android_vr client and logs one line', () => {
  const { spawn, calls } = fake(fail("Sign in to confirm you're not a bot"), ok)
  const lines = []
  const r = runYtdlp('yt-dlp', ['-J'], 'https://x/watch?v=1', { spawn, log: l => lines.push(l) })
  assert.equal(r.status, 0)
  assert.equal(calls.length, 2)
  assert.deepEqual(calls[1].slice(1, 3), RETRY_ARGS)
  assert.equal(calls[1].at(-1), 'https://x/watch?v=1')
  assert.equal(RETRY_ARGS.join(' '), '--extractor-args youtube:player_client=android_vr')
  assert.equal(lines.length, 1)
  assert.match(lines[0], /android_vr/)
  assert.ok(!calls[0].includes('--extractor-args'), 'the first call stays default')
})

test('a 429 retries too; when the retry fails as well the second failure comes back', () => {
  const { spawn, calls } = fake(fail('HTTP Error 429: Too Many Requests'), fail('HTTP Error 429: Too Many Requests'))
  const r = runYtdlp('yt-dlp', ['-J'], 't', { spawn, log: () => {} })
  assert.equal(r.status, 1)
  assert.equal(calls.length, 2, 'one retry, no more')
})

test('an error that is not a block does not retry', () => {
  const { spawn, calls } = fake(fail('ERROR: [youtube] x: Video unavailable'), ok)
  const r = runYtdlp('yt-dlp', ['-J'], 't', { spawn, log: () => assert.fail('no log') })
  assert.equal(r.status, 1)
  assert.equal(calls.length, 1)
})

test('a success on the first call does not retry', () => {
  const { spawn, calls } = fake(ok)
  assert.equal(runYtdlp('yt-dlp', ['-J'], 't', { spawn }).status, 0)
  assert.equal(calls.length, 1)
})
