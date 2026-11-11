// The phone review page: a local server that saves timeline-time notes (tools/roughcut/review.mjs).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { readCut } from '../lib/cut.mjs';
import { readNotes } from '../lib/review-notes.mjs';
import { lanAddress, previewToTimeline, reviewBeats, reviewPage, startReview } from '../review.mjs';
import { project, skip, writePreview } from './qa-rules-helpers.mjs';

const post = (url, body) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

test('reviewBeats and previewToTimeline map a preview time to the timeline time of its beat', () => {
  const p = project();
  const ctx = p.ctx();
  const beats = reviewBeats(ctx.raw, readCut(ctx.raw, { config: ctx.config }));
  assert.equal(beats.length, 2);
  assert.deepEqual(previewToTimeline(beats, 4), { at: 4, beat: 2 });
  assert.deepEqual(previewToTimeline(beats, 1.25), { at: 1.25, beat: 1 });
  assert.deepEqual(previewToTimeline(beats, 99), { at: 6, beat: 2 }, 'past the end stops at the end of the last beat');
});

test('the page works at phone width: viewport meta, one tile per beat, 16 px inputs, no outside scripts', () => {
  const beats = [{ n: 1, label: 'One <b>', voice: 'say it', tlStart: 0, len: 3, pStart: 0, pLen: 3 }, { n: 2, label: 'Two', voice: '', tlStart: 3, len: 3, pStart: 3, pLen: 3 }];
  const html = reviewPage({ title: 'Try', beats, notes: [{ n: 1, at: 4.5, text: '<script>x</script>' }], total: 6, hasVideo: true });
  assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1/);
  assert.equal((html.match(/class="tile"/g) ?? []).length, 2);
  assert.match(html, /font:16px\/1\.4/);
  assert.ok(!/<script[^>]*src=/.test(html), 'no outside scripts');
  assert.ok(!html.includes('<b>One'), 'labels are escaped');
  assert.ok(!html.includes('<script>x'), 'notes are escaped');
  assert.match(html, /preview\.mp4/);
  assert.equal(lanAddress({ lo0: [{ family: 'IPv4', internal: true, address: '127.0.0.1' }], en0: [{ family: 'IPv4', internal: false, address: '192.168.1.5' }] }), '192.168.1.5');
});

test('the server saves a tapped moment as a timeline time plus text, and refuses the rest', { skip, timeout: 120000 }, async () => {
  const p = project();
  writePreview(p);
  const preview = path.join(p.out, 'preview', 'cut-focus.mp4');
  const r = await startReview(p.ctx(), { host: '127.0.0.1', previewFile: preview, skipStills: true });
  try {
    assert.match(r.url, /^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{32}\/$/);
    const page = await fetch(r.url);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Note at this frame/);
    // no token, wrong token
    const base = new URL(r.url);
    assert.equal((await fetch(`${base.origin}/notes`)).status, 404);
    assert.equal((await fetch(`${base.origin}/${'0'.repeat(32)}/`)).status, 404);
    // a note
    const ok = await post(`${r.url}notes`, { at: '0:04.5', text: 'the title is late', beat: 2 });
    assert.equal(ok.status, 200);
    assert.equal((await ok.json()).notes.length, 1);
    await post(`${r.url}notes`, { at: 1.2, text: 'too still' });
    const saved = readNotes(r.notesFile);
    assert.deepEqual(saved.map((n) => [n.n, n.at, n.text, n.beat ?? null]), [[1, 4.5, 'the title is late', 2], [2, 1.2, 'too still', null]]);
    assert.equal(path.basename(r.notesFile), 'review-notes.json');
    // refused: empty, past the end, not JSON, too big
    assert.equal((await post(`${r.url}notes`, { at: 1, text: ' ' })).status, 400);
    const late = await post(`${r.url}notes`, { at: 400, text: 'x' });
    assert.equal(late.status, 400);
    assert.match((await late.json()).error, /after the end/);
    const junk = await fetch(`${r.url}notes`, { method: 'POST', body: 'nope' });
    assert.equal(junk.status, 400);
    assert.equal(readNotes(r.notesFile).length, 2);
    // the video plays from a phone: byte ranges
    const part = await fetch(`${r.url}preview.mp4`, { headers: { range: 'bytes=0-99' } });
    assert.equal(part.status, 206);
    assert.equal((await part.arrayBuffer()).byteLength, 100);
  } finally {
    await r.close();
  }
});

test('a still of each beat is served, and the notes read back as one numbered batch', { skip, timeout: 120000 }, async () => {
  const p = project();
  writePreview(p);
  const r = await startReview(p.ctx(), { host: '127.0.0.1', previewFile: path.join(p.out, 'preview', 'cut-focus.mp4') });
  try {
    const img = await fetch(`${r.url}beat/1.jpg`);
    assert.equal(img.status, 200);
    assert.equal(img.headers.get('content-type'), 'image/jpeg');
    assert.equal((await fetch(`${r.url}beat/9.jpg`)).status, 404);
    await post(`${r.url}notes`, { at: 3.2, text: 'cut this earlier' });
    const { batchText } = await import('../lib/review-notes.mjs');
    assert.equal(batchText(readNotes(r.notesFile)), '1. 0:03.2 cut this earlier');
    assert.ok(fs.existsSync(path.join(p.out, 'review')));
  } finally {
    await r.close();
  }
});
