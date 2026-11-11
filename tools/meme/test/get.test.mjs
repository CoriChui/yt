import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { YouTubeBlocked, getMemes } from '../lib/get.mjs'

const settings = { soundMaxSec: 2 }
const cand = (url, source = 'youtube') => ({ title: url, url, durSec: 5, source })
const clip = (over = {}) => ({ n: 1, kind: 'clip', name: 'Clip', id: 'clip-one', after: 1, pick: 0, candidates: [cand('u1'), cand('u2')], ...over })
const sound = (over = {}) => ({ n: 2, kind: 'sound', name: 'Sound', id: 'sound-one', after: 1, pick: 0, candidates: [cand('s1', 'myinstants')], ...over })

// A fake run: scripted by url. fail = urls whose fetch exits 1; blocked = urls that exit 3. process writes the dst file.
function fakeRun({ fail = [], blocked = [] } = {}) {
  const calls = []
  const run = (sub, args) => {
    calls.push([sub, ...args])
    if (sub === 'fetch') {
      const url = args[1]
      if (blocked.includes(url)) return { status: 3, stdout: '', stderr: 'YouTube blocked' }
      if (fail.includes(url)) return { status: 1, stdout: '', stderr: 'download failed' }
      return { status: 0, stdout: JSON.stringify({ file: `/raw/${url}.bin` }), stderr: '' }
    }
    writeFileSync(args[2], 'x')
    return { status: 0, stdout: '', stderr: '' }
  }
  return { run, calls }
}

const setup = () => ({ memeDir: mkdtempSync(join(tmpdir(), 'yt-get-test-')), settings, seconds: () => 3.5 })

test('get fills file and durSec for a clip and a sound', () => {
  const o = setup()
  const { run, calls } = fakeRun()
  const { proposal, dropped } = getMemes({ memes: [clip({ section: '4-9' }), sound()] }, { ...o, run })
  assert.deepEqual(dropped, [])
  const [c, s] = proposal.memes
  assert.equal(c.file, join(o.memeDir, 'clip-one.mp4'))
  assert.equal(c.raw, '/raw/u1.bin')
  assert.equal(c.section, '4-9')
  assert.equal(c.durSec, 3.5)
  assert.equal(c.fetchedUrl, 'u1')
  assert.equal(s.file, join(o.memeDir, 'sound-one.wav'))
  assert.ok(existsSync(s.file))
  assert.deepEqual(calls[0], ['fetch', 'clip', 'u1', '--section', '4-9'])
  assert.deepEqual(calls[1], ['process', 'clip', '/raw/u1.bin', c.file])
  assert.deepEqual(calls[3], ['process', 'sound', '/raw/s1.bin', s.file, '--max-sec', '2'])
})

test('a failed first candidate switches once to the next', () => {
  const o = setup()
  const { run } = fakeRun({ fail: ['u1'] })
  const { proposal, dropped } = getMemes({ memes: [clip()] }, { ...o, run })
  assert.deepEqual(dropped, [])
  assert.equal(proposal.memes[0].pick, 1)
  assert.equal(proposal.memes[0].fetchedUrl, 'u2')
  assert.ok(proposal.memes[0].file)
})

test('a second failure drops with the reason', () => {
  const o = setup()
  const { run, calls } = fakeRun({ fail: ['u1', 'u2'] })
  const { proposal, dropped } = getMemes({ memes: [clip()] }, { ...o, run })
  assert.equal(dropped.length, 1)
  assert.equal(dropped[0].n, 1)
  assert.match(dropped[0].why, /download failed/)
  assert.deepEqual(proposal.memes[0].dropped, { why: dropped[0].why })
  assert.notEqual(proposal.memes[0].struck, true)
  assert.equal(proposal.memes[0].file ?? null, null)
  assert.equal(calls.filter((c) => c[0] === 'fetch').length, 2)
})

test('exit 3 stops the run and keeps what was fetched', () => {
  const o = setup()
  const { run } = fakeRun({ blocked: ['u9'] })
  const memes = [clip(), clip({ n: 3, id: 'clip-two', candidates: [cand('u9')] }), clip({ n: 4, id: 'clip-three' })]
  assert.throws(() => getMemes({ memes }, { ...o, run }), (e) => {
    assert.ok(e instanceof YouTubeBlocked)
    assert.ok(e.proposal.memes[0].file)
    assert.equal(e.proposal.memes[2].file, undefined)
    return true
  })
})

test('unchanged memes are not fetched again, a swapped pick is', () => {
  const o = setup()
  const first = fakeRun()
  const { proposal } = getMemes({ memes: [clip(), sound()] }, { ...o, run: first.run })
  const second = fakeRun()
  getMemes(proposal, { ...o, run: second.run })
  assert.deepEqual(second.calls, [])
  const swapped = structuredClone(proposal)
  swapped.memes[0].pick = 1
  const third = fakeRun()
  const r = getMemes(swapped, { ...o, run: third.run })
  assert.equal(third.calls.length, 2)
  assert.equal(r.proposal.memes[0].fetchedUrl, 'u2')
})

test('struck memes are never fetched', () => {
  const o = setup()
  const { run, calls } = fakeRun()
  getMemes({ memes: [clip({ struck: true })] }, { ...o, run })
  assert.deepEqual(calls, [])
})

test('a rerun retries a dropped meme and clears dropped on success', () => {
  const o = setup()
  const { proposal } = getMemes({ memes: [clip()] }, { ...o, run: fakeRun({ fail: ['u1', 'u2'] }).run })
  assert.ok(proposal.memes[0].dropped)
  const again = fakeRun()
  const r = getMemes(proposal, { ...o, run: again.run })
  assert.equal(again.calls.length, 2)
  assert.equal(r.proposal.memes[0].dropped, undefined)
  assert.ok(r.proposal.memes[0].file)
})

test('a failed measurement counts as a candidate failure, not an abort', () => {
  const o = setup()
  const seconds = (f) => {
    if (f.endsWith('clip-one.mp4')) throw new Error('ffprobe failed')
    return 1
  }
  const { proposal, dropped } = getMemes({ memes: [clip(), sound()] }, { ...o, seconds, run: fakeRun().run })
  assert.match(dropped[0].why, /ffprobe failed/)
  assert.ok(proposal.memes[1].file)
})

test('the block error carries the notes of memes fetched before it', () => {
  const o = setup()
  const memes = [clip(), clip({ n: 3, id: 'clip-two', candidates: [cand('u9')] })]
  assert.throws(() => getMemes({ memes }, { ...o, run: fakeRun({ blocked: ['u9'] }).run }), (e) => e.notes.length === 1 && /fetched/.test(e.notes[0]))
})

test('the reuse path clears a stale dropped mark, so a vault-dropped meme is named no more', () => {
  const o = setup()
  const { proposal } = getMemes({ memes: [clip()] }, { ...o, run: fakeRun().run })
  const marked = structuredClone(proposal)
  marked.memes[0].dropped = { why: 'vault add failed: x' }
  const again = fakeRun()
  const r = getMemes(marked, { ...o, run: again.run })
  assert.deepEqual(again.calls, [])
  assert.equal(r.proposal.memes[0].dropped, undefined)
})
