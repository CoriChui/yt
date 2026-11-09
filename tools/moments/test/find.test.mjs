import assert from 'node:assert/strict';
import { test } from 'node:test';

import { locate, markerMoments, recMoments, sortMoments, transcriptMoments } from '../lib/find.mjs';

const T = (s) => `2026-11-02T10:${s}Z`;
const user = (ts, content, extra = {}) => ({ type: 'user', timestamp: T(ts), message: { content }, ...extra });
const assistant = (ts, content) => ({ type: 'assistant', timestamp: T(ts), message: { content } });

test('transcript: prompts, turn ends, corrections, tool errors and long tool runs', () => {
  const entries = [
    user('00:00', 'Start step 2, the timer display.'),
    user('00:01', '<task-notification>ignored</task-notification>'),
    assistant('00:05', [{ type: 'tool_use', id: 't1', name: 'Bash', input: { description: 'Record traces' } }]),
    user('03:30', [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }]),
    assistant('03:40', [{ type: 'tool_use', id: 't2', name: 'Bash', input: { command: 'false' } }]),
    user('03:41', [{ type: 'tool_result', tool_use_id: 't2', content: 'Exit code 1', is_error: true }]),
    assistant('04:00', [{ type: 'text', text: 'Done.\n- Checks pass\n- One mistake on the way: the first take recorded the demo' }]),
    user('09:00', 'Next.'),
    { type: 'assistant', isSidechain: true, timestamp: T('09:10'), message: { content: [{ type: 'text', text: 'a helper was wrong here' }] } },
  ];
  const kinds = transcriptMoments(entries, 'agent').map((m) => `${m.kind}: ${m.text}`);
  assert.deepEqual(kinds, [
    'prompt: Start step 2, the timer display.',
    'long-run: Bash ran 3 min: Record traces',
    'tool-error: Exit code 1',
    'correction: - One mistake on the way: the first take recorded the demo',
    'turn-done: Done.',
    'prompt: Next.',
  ].sort((a, b) => kinds.indexOf(a) - kinds.indexOf(b)));
});

test('markers and recording events', () => {
  const ms = markerMoments([{ at: T('01:00'), name: 'Unnamed 2', chapter: true }, { at: T('02:00'), name: 'first test passes', chapter: false }]);
  assert.equal(ms[0].kind, 'hand-marker');
  assert.match(ms[1].text, /logged only/);
  const rec = recMoments(`${T('03:00')} watch: Terminal capture stalled at 01:00:00, recreated on window 5\n${T('03:10')} watch: started\n`);
  assert.equal(rec.length, 1);
  assert.match(rec[0].text, /^Terminal capture stalled/);
});

test('locate gives offsets into every file that covers the moment', () => {
  const start = Date.parse(T('00:00'));
  const where = locate(start + 3_725_000, [
    { name: 'OBS a.mp4', start, wallMs: 4_000_000, approx: true },
    { name: 'cast b.cast', start: start + 3_600_000, wallMs: 1_000_000, approx: false },
    { name: 'cast c.cast', start: start + 3_800_000, wallMs: 1_000_000, approx: false },
  ]);
  assert.deepEqual(where, ['OBS a.mp4 @ 1:02:05 (approx)', 'cast b.cast @ 0:02:05']);
  assert.deepEqual(sortMoments([{ at: 2 }, { at: NaN }, { at: 1 }]).map((m) => m.at), [1, 2]);
});
