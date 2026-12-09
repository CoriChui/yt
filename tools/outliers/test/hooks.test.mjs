// yt outliers hooks: the opening words of the top picks in one file. The caption fixture is the first 12 s of a real
// video's auto captions (one of the picks of the 2026-12-08 similar-videos read), in YouTube's rolling format.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { pickVideos, subArgs, videoSection, vttLines } from '../lib/hooks.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const vtt = fs.readFileSync(path.join(here, 'fixtures', 'auto-captions.en.vtt'), 'utf8')
const cli = path.join(here, '..', 'outliers.mjs')

test('rolling auto captions become each spoken line once, with its time', () => {
  const lines = vttLines(vtt)
  assert.deepEqual(lines.slice(0, 3), [
    { at: 0.3, text: 'November 2026.' },
    { at: 2.9, text: 'A college student sits down for a job' },
    { at: 4.8, text: "interview. He's shirtless." },
  ])
  assert.equal(new Set(lines.map((l) => l.text)).size, lines.length, 'no line twice')
  assert.ok(vttLines(vtt, { untilSec: 5 }).every((l) => l.at < 5), 'only the first seconds asked for')
})

test('the picks: the top by rank, or the ids given in their order', () => {
  const list = [{ id: 'b', rank: 2 }, { id: 'a', rank: 1 }, { id: 'c', rank: 3 }]
  assert.deepEqual(pickVideos(list, { top: 2 }).map((v) => v.id), ['a', 'b'])
  assert.deepEqual(pickVideos(list, { ids: ['c', 'a'] }).map((v) => v.id), ['c', 'a'])
  assert.throws(() => pickVideos(list, { ids: ['z'] }), /not in the outliers list: z/)
})

test('subtitles only: yt-dlp downloads no video', () => {
  const a = subArgs('/s')
  assert.ok(a.includes('--skip-download') && a.includes('--write-auto-subs'))
  assert.equal(a[a.indexOf('--sub-format') + 1], 'vtt')
})

test('a section names the video, its numbers and the words, or why there are none', () => {
  const v = { id: 'x1', title: 'A title', channel: 'Chan', followers: 7000, view_count: 762000, score: 257.4, duration: 249, upload_date: '20261110' }
  const s = videoSection(v, 0, { lines: [{ at: 0.3, text: 'Hello.' }] })
  assert.match(s, /^## 1\. A title\n\nhttps:\/\/www\.youtube\.com\/watch\?v=x1\n\nChan \(7k subs\), 762k views, 257x its channel's median, 4:09, 2026-11-10/)
  assert.match(s, /```\n0:00 Hello\.\n```/)
  assert.match(videoSection(v, 0, { lines: null, why: 'yt-dlp was refused (bot check or 429); try again later' }), /\(no words: yt-dlp was refused/)
})

test('the command fetches subtitles once per video and writes one file next to the list', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-hooks-'))
  fs.writeFileSync(path.join(dir, 'outliers.json'), JSON.stringify([
    { id: 'vid1', title: 'One', rank: 1, score: 51, view_count: 99000 },
    { id: 'vid2', title: 'Two', rank: 2, score: 20, view_count: 5000 },
  ]))
  const fixture = path.join(here, 'fixtures', 'auto-captions.en.vtt')
  const log = path.join(dir, 'calls.txt')
  const fake = path.join(dir, 'yt-dlp')
  // vid1 has captions; vid2 is refused with a 429, as Tyler vs AI was
  fs.writeFileSync(fake, `#!/bin/sh\necho "$@" >> "${log}"\nfor a in "$@"; do last="$a"; done\nout=""; prev=""\nfor a in "$@"; do [ "$prev" = "-o" ] && out="$a"; prev="$a"; done\ncase "$last" in *vid1) cp "${fixture}" "$(dirname "$out")/vid1.en.vtt";; *) echo "ERROR: HTTP Error 429: Too Many Requests" >&2; exit 1;; esac\n`)
  fs.chmodSync(fake, 0o755)
  const run = () => spawnSync(process.execPath, [cli, 'hooks', dir, '--top', '2'], { encoding: 'utf8', env: { ...process.env, YT_DLP: fake } })
  const r = run()
  assert.equal(r.status, 0, r.stderr)
  const md = fs.readFileSync(path.join(dir, 'hooks.md'), 'utf8')
  assert.match(md, /## 1\. One[\s\S]*0:02 A college student sits down for a job/)
  assert.match(md, /## 2\. Two[\s\S]*\(no words: yt-dlp was refused \(bot check or 429\)/)
  // a second run reads vid1's kept file and asks yt-dlp only for vid2 (twice: the call and its one retry)
  const before = fs.readFileSync(log, 'utf8').trim().split('\n').length
  assert.equal(run().status, 0)
  const calls = fs.readFileSync(log, 'utf8').trim().split('\n').slice(before)
  assert.ok(calls.length >= 1 && calls.every((c) => c.endsWith('vid2')))
})
