// Batch mode for bulk frame QA: off by default, writes requests, reads answers later. No test sends anything or reads a key.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { loadConfig } from '../../core/lib/project.mjs';
import { enabled, parseLook, planRequests, readResults, requireEnabled, submit, writeRequests } from '../lib/qa-batch.mjs';
import { runBatch } from '../qa-batch.mjs';
import { project, skip, writeCardPreview } from './qa-rules-helpers.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'yt-batch-'));
const beats = [{ n: 1, tlStart: 0, len: 3, start: 0, designed: false }, { n: 2, tlStart: 3, len: 3, start: 3, designed: true }];

test('batch mode is off by default and every step refuses while it is off', async () => {
  const { config } = loadConfig(null);
  assert.equal(config.qa.batch.enabled, false);
  assert.equal(config.qa.batch.adapter, null);
  assert.equal(config.qa.batch.keychain, null);
  assert.equal(enabled(config), false);
  assert.throws(() => requireEnabled(config), /batch QA is off/);
  await assert.rejects(() => submit({ config, dir: tmp() }), /batch QA is off/);
});

test('the plan asks for look frames and text frames of designed beats only, and refuses a runaway count', () => {
  const plan = planRequests(beats, { look: 4, textStep: 0.5 });
  assert.equal(plan.filter((r) => r.kind === 'look').length, 4);
  assert.equal(plan.filter((r) => r.kind === 'text').length, 6);
  assert.ok(plan.every((r) => r.beat === 2));
  assert.deepEqual(plan[0].at, 3.375, 'timeline time of the first look frame');
  assert.throws(() => planRequests(beats, { max: 5 }), /more than qa\.batch\.maxFrames/);
});

test('write: frames and one neutral request a line, with no key and no outside call', { skip, timeout: 120000 }, async () => {
  const p = project();
  writeCardPreview(p);
  const dir = tmp();
  const r = writeRequests(planRequests(beats, { look: 2, textStep: 3 }), { previewFile: path.join(p.out, 'preview', 'cut-focus.mp4'), dir });
  assert.equal(r.count, 3);
  const lines = fs.readFileSync(r.file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(Object.keys(lines[0]).sort(), ['at', 'beat', 'frame', 'id', 'kind', 'prompt']);
  assert.ok(lines.every((l) => fs.existsSync(path.join(dir, l.frame))));
  assert.ok(!JSON.stringify(lines).match(/key|token|secret/i));
});

test('submit hands requests to the adapter and gives it a getKey that is not called by this code', async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'requests.jsonl'), JSON.stringify({ id: 'look-2-1', kind: 'look', beat: 2, at: 3.4, frame: 'frames/x.jpg', prompt: 'p' }) + '\n');
  const adapter = path.join(tmp(), 'adapter.mjs');
  fs.writeFileSync(adapter, "export async function submit({ requests, getKey }) { return { n: requests.length, keyIsFunction: typeof getKey === 'function' }; }\n");
  const { config } = loadConfig(null);
  const on = { ...config, qa: { ...config.qa, batch: { ...config.qa.batch, enabled: true, adapter } } };
  assert.deepEqual(await submit({ config: on, dir }), { n: 1, keyIsFunction: true });
  const none = { ...config, qa: { ...config.qa, batch: { ...config.qa.batch, enabled: true } } };
  await assert.rejects(() => submit({ config: none, dir }), /names no adapter/);
});

test('read: PASS, FAIL, unclear and missing answers; a missing answer is never a pass', () => {
  const dir = tmp();
  const req = (id, kind, beat, at) => JSON.stringify({ id, kind, beat, at, frame: 'f.jpg', prompt: 'p' });
  fs.writeFileSync(path.join(dir, 'requests.jsonl'), [req('look-2-1', 'look', 2, 3.4), req('look-2-2', 'look', 2, 4.2), req('look-2-3', 'look', 2, 5), req('look-2-4', 'look', 2, 5.5), req('text-2-0', 'text', 2, 3)].join('\n') + '\n');
  fs.writeFileSync(path.join(dir, 'results.jsonl'), [{ id: 'look-2-1', text: 'PASS fine' }, { id: 'look-2-2', text: 'FAIL: title touches the left edge' }, { id: 'look-2-3', text: 'it looks ok I think' }, { id: 'text-2-0', text: 'Hello\n\nWorld' }].map((x) => JSON.stringify(x)).join('\n') + '\n');
  const r = readResults(dir);
  assert.deepEqual(r.counts, { asked: 5, answered: 4, pass: 1, fail: 1, missing: 1, unclear: 1 });
  assert.deepEqual(r.findings.map((f) => f.evidence.split(':')[0]), ['look check failed', 'the answer is neither PASS nor FAIL', 'no answer for look-2-4']);
  assert.match(r.findings[0].where, /^beat 2 at 0:04\.2$/);
  assert.deepEqual(r.text.get(2)[0].lines, ['Hello', 'World']);
  assert.ok(fs.existsSync(path.join(dir, 'results.json')));
  assert.equal(parseLook('pass').ok, true);
  assert.equal(parseLook('maybe'), null);
});

test('yt cut qa-batch refuses while off', async () => {
  const p = project();
  const err = [];
  const was = console.error;
  console.error = (m) => err.push(m);
  try {
    assert.equal(await runBatch(p.ctx(), ['write']), false);
  } finally {
    console.error = was;
  }
  assert.match(err.join(''), /batch QA is off/);
});
