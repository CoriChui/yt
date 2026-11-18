import { test } from 'node:test'
import assert from 'node:assert/strict'

import { videoDetail } from '../lib/detail.mjs'

test('the per-video detail keeps likes and comments, so the idea score can read both', () => {
  const d = videoDetail({ upload_date: '20260901', like_count: 120, comment_count: 14, chapters: [{}, {}], description: 'x'.repeat(400) })
  assert.equal(d.like_count, 120)
  assert.equal(d.comment_count, 14)
  assert.equal(d.upload_date, '20260901')
  assert.equal('chapters' in d, false, 'nothing reads chapters, so they are not kept')
  assert.equal(d.description.length, 300)
})

test('a missing yt-dlp answer gives no detail', () => {
  assert.equal(videoDetail(null), null)
})
