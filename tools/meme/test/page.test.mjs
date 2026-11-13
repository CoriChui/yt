import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'
import { loadConfig } from '../../core/lib/project.mjs'
import { findBannedWord, findEmDashes } from '../../core/lib/text-rules.mjs'
import { PREVIEW_CLOCK, cutStampOf, writeStamp } from '../../roughcut/lib/stamp.mjs'
import { applyEdit } from '../lib/proposal.mjs'
import { EDIT_TEXT_SRC, clipWindow, cutClips, pageHtml, previewClock, previewProblem, youtubeId } from '../lib/page.mjs'

const { config } = loadConfig(null)
const cand = (i, url = `https://www.youtube.com/watch?v=abcdefghij${i}`) => ({ title: `Cand <${i}>`, url, durSec: 3, source: 'youtube' })
const meme = (over) => ({
  n: 1, kind: 'clip', name: 'Galaxy Brain', id: 'galaxy-brain', after: 2, at: null, why: 'brain "grows" & glows', pick: 0,
  candidates: [cand(0), cand(1), cand(2)], file: 'x.mp4', raw: null, section: null, durSec: 3, struck: false, vaultId: 'g', ...over,
})
const sound = (over) => meme({ n: 3, kind: 'sound', name: 'Vine Boom', id: 'vine-boom', after: 1, candidates: [{ title: 'boom', url: 'https://sounds.example/boom.mp3', durSec: 1, source: 'x' }, { title: 'boom 2', url: 'https://sounds.example/boom2.mp3', durSec: 1, source: 'x' }], ...over })
const beats = [{ n: 1, label: 'One' }, { n: 2, label: 'Two <b>' }]
const proposal = { memes: [meme({}), meme({ n: 2, name: 'Struck One', id: 's', struck: true }), sound({}), meme({ n: 4, name: 'Lost <img>', id: 'l', dropped: { why: 'too loud & rough' }, file: null })] }
const map = { 1: 4, 3: 83.5 }
const clips = { 1: 'page/01.mp4', 3: 'page/03.mp4' }

test('page lists each meme with its meme-cut time and leaves out struck ones', () => {
  const html = pageHtml(proposal, map, { clips, beats })
  assert.match(html, /data-n="1"/)
  assert.match(html, /data-n="3"/)
  assert.doesNotMatch(html, /Struck One/)
  assert.match(html, /0:04\.0/)
  assert.match(html, /1:23\.5/)
  assert.match(html, /after beat 2 "Two &lt;b&gt;"/)
  assert.match(html, /<video controls[^>]*src="page\/01\.mp4"/)
  assert.match(html, /i\.ytimg\.com\/vi\/abcdefghij1\/hqdefault\.jpg/)
  assert.match(html, /<audio controls[^>]*src="https:\/\/sounds\.example\/boom2\.mp3"/)
  assert.match(html, /class="strike"/)
  assert.match(html, /<select class="swap" data-n="1" data-pick="0">/)
  // dropped: in its own list, no controls, everything escaped
  assert.match(html, /Lost &lt;img&gt;, too loud &amp; rough/)
  assert.doesNotMatch(html, /data-n="4"/)
  assert.doesNotMatch(html, /<img>|Cand <1>/)
  assert.match(html, /brain &quot;grows&quot; &amp; glows/)
})

test('page does not load a link that is not http(s)', () => {
  const p = { memes: [meme({ candidates: [cand(0, 'javascript:alert(1)'), cand(1, 'file:///etc/passwd')] })] }
  const html = pageHtml(p, { 1: 1 }, { clips, beats })
  assert.doesNotMatch(html, /javascript:|file:\/\//)
})

test('copy text matches the applyEdit grammar', () => {
  const editText = new Function(`${EDIT_TEXT_SRC}\nreturn editText`)()
  // the page carries the same source
  const html = pageHtml(proposal, map, { clips, beats })
  assert.ok(html.includes(EDIT_TEXT_SRC))
  const big = { memes: [1, 2, 3, 5].map((n) => meme({ n, id: `m${n}` })) }
  const text = editText([5, 2], [{ n: 3, pick: 1 }, { n: 2, pick: 2 }])
  assert.equal(text, 'strike 2, 5; swap 3 to 1')
  const r = applyEdit(big, text)
  assert.deepEqual(r.problems, [])
  assert.deepEqual(r.proposal.memes.map((m) => [m.n, m.struck, m.pick]), [[1, false, 0], [2, true, 0], [3, false, 1], [5, true, 0]])
  assert.equal(editText([], []), '')
  assert.equal(editText([], [{ n: 3, pick: 2 }]), 'swap 3 to 2')
})

const RAW = {
  name: 't', fps: 30, width: 1920, height: 1080, media: { A: 'a.mp4' },
  beats: [{ label: 'One', src: 'A', in: 0, dur: 2 }, { label: 'Two', src: 'A', in: 2, dur: 4, speed: 2 }, { label: 'Three', src: 'A', in: 6, dur: 2 }],
}

test('page refuses a missing or stale meme preview', () => {
  const dir = mkdtempSync(join(tmpdir(), 'memepage-'))
  const cutFile = join(dir, 'cut.memes.json')
  const previewFile = join(dir, 'cut.memes.mp4')
  assert.match(previewProblem({ previewFile, cutFile }), /no meme cut/)
  writeFileSync(cutFile, JSON.stringify(RAW))
  assert.match(previewProblem({ previewFile, cutFile }), /no meme preview/)
  writeFileSync(previewFile, 'x')
  assert.match(previewProblem({ previewFile, cutFile }), /no cut stamp/)
  writeStamp(previewFile, 'deadbeef'.repeat(8))
  assert.match(previewProblem({ previewFile, cutFile }), /different cut list/)
  writeStamp(previewFile, cutStampOf({ raw: RAW, file: cutFile }), { clock: PREVIEW_CLOCK })
  assert.equal(previewProblem({ previewFile, cutFile }), null)
  // the cut changes after the preview was made
  writeFileSync(cutFile, JSON.stringify({ ...RAW, beats: RAW.beats.slice(1) }))
  assert.match(previewProblem({ previewFile, cutFile }), /different cut list/)
})

test('meme-cut time maps to preview time (same offset into the same beat), and the clip window pads 2 s', () => {
  const clock = previewClock(RAW, { config })
  // beat 2 is 4 s of source at speed 2: 2 s on the timeline and 2 s in the preview, so the two clocks agree
  assert.equal(clock(0), 0)
  assert.equal(clock(2.5), 2.5)
  assert.equal(clock(4.5), 4.5)
  const w = clipWindow({ durSec: 3 }, 4, clock)
  assert.deepEqual(w, { start: 2, dur: 2 + 3 + 2 })
  assert.equal(clipWindow({ durSec: 1 }, 1, clock).start, 0)
})

test('cutClips cuts into NN.mp4, and reuses a clip while the preview and the window are unchanged', () => {
  const dir = mkdtempSync(join(tmpdir(), 'memeclips-'))
  const previewFile = join(dir, 'cut.memes.mp4')
  writeFileSync(previewFile, 'x')
  const outDir = join(dir, 'page')
  const calls = []
  const ffmpeg = (args) => {
    calls.push(args)
    writeFileSync(args.at(-1), 'clip')
    return { status: 0, stderr: '' }
  }
  const items = [{ n: 1, start: 2, dur: 7 }, { n: 3, start: 80, dur: 4 }]
  const a = cutClips(items, { previewFile, outDir, ffmpeg })
  assert.deepEqual(a.clips, { 1: 'page/01.mp4', 3: 'page/03.mp4' })
  assert.equal(calls.length, 2)
  assert.ok(existsSync(join(outDir, '01.mp4')) && existsSync(join(outDir, '03.mp4')))
  assert.ok(calls[0].includes('-ss') && calls[0].includes('scale=-2:720'))
  const b = cutClips(items, { previewFile, outDir, ffmpeg })
  assert.equal(calls.length, 2)
  assert.deepEqual(b.reused, [1, 3])
  // meme 3 moves: only it is cut again
  const c = cutClips([items[0], { n: 3, start: 81, dur: 4 }], { previewFile, outDir, ffmpeg })
  assert.deepEqual([c.cut, c.reused], [[3], [1]])
  // the preview is rebuilt: both again
  const t = new Date(Date.now() + 5000)
  utimesSync(previewFile, t, t)
  assert.deepEqual(cutClips(items, { previewFile, outDir, ffmpeg }).cut, [1, 3])
  // a failing ffmpeg names the meme
  assert.throws(() => cutClips([{ n: 9, start: 0, dur: 1 }], { previewFile, outDir, ffmpeg: () => ({ status: 1, stderr: 'boom' }) }), /meme 9.*boom/)
})

test('youtubeId reads watch, short and shorts links', () => {
  assert.equal(youtubeId('https://www.youtube.com/watch?v=abcdefghijk&t=3'), 'abcdefghijk')
  assert.equal(youtubeId('https://youtu.be/abcdefghijk'), 'abcdefghijk')
  assert.equal(youtubeId('https://example.com/watch?v=abcdefghijk'), null)
})

test('page has no em-dash and no banned word', () => {
  const html = pageHtml(proposal, map, { clips, beats })
  const src = readFileSync(join(FOUNDATION_ROOT, 'tools', 'meme', 'lib', 'page.mjs'), 'utf8')
  for (const text of [html, src]) {
    assert.deepEqual(findEmDashes(text), [])
    assert.deepEqual(findBannedWord(text), [])
  }
})
