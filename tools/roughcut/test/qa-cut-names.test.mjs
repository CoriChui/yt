// cut-name-on-screen: a designed shot still shows a name the video listed as cut (qa.cutNames).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { ConfigError, loadConfig } from '../../core/lib/project.mjs';
import { ffFixture } from '../../core/test/ff-fixture.mjs';
import { checkCutNames } from '../lib/qa-cut-names.mjs';
import { RULES } from '../lib/qa-waivers.mjs';
import { qa } from '../qa.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const skip = spawnSync('ffmpeg', ['-version']).status !== 0 && 'no ffmpeg';
const line = (text, x = 0.1, y = 0.1, w = 0.3, h = 0.05) => ({ text, box: [x, y, w, h] });
const names = (lines, list) => checkCutNames([{ t: 1, lines }], list).map((f) => f.name);

test('a listed name on screen is flagged once, at the first frame that shows it', () => {
  const f = checkCutNames([{ t: 2, lines: [line('1 POLISH')] }, { t: 2.25, lines: [line('1 Polish'), line('2 Speed', 0.1, 0.2)] }, { t: 2.5, lines: [line('2 Speed')] }], ['Speed']);
  assert.deepEqual(f.map((x) => [x.name, x.rule, x.severity, x.t]), [['Speed', 'cut-name-on-screen', 'warn', 2.25]]);
  assert.match(f[0].evidence, /"Speed".*qa\.cutNames/);
  assert.ok(RULES.includes('cut-name-on-screen'), 'can be waived by name');
});

test('whole words, any case, punctuation aside', () => {
  assert.deepEqual(names([line('3. SPEED-RUN:')], ['Speed Run']), ['Speed Run']);
  assert.deepEqual(names([line('speedy motion')], ['Speed', 'Mot']), []);
  assert.deepEqual(names([line('the cost of motion')], ['cost', 'Motion']), ['cost', 'Motion']);
});

test('a name broken over lines is found, in a column and next to other columns', () => {
  const two = [line('Live', 0.1, 0.1, 0.2), line('Budget', 0.6, 0.1, 0.2), line('editing', 0.1, 0.16, 0.25), line('and cost', 0.6, 0.16, 0.2)];
  assert.deepEqual(names(two, ['Live editing', 'Budget and cost']), ['Live editing', 'Budget and cost']);
  assert.deepEqual(names([line('A'), line('very', 0.1, 0.16), line('long name', 0.1, 0.22)], ['a very long name']), ['a very long name']);
  // a row the OCR read in two pieces
  assert.deepEqual(names([line('Live', 0.1, 0.1, 0.08), line('editing', 0.2, 0.1, 0.2)], ['Live editing']), ['Live editing']);
});

test('words that only happen to be in the same frame are not a name', () => {
  assert.deepEqual(names([line('Live', 0.05, 0.1, 0.1), line('editing', 0.7, 0.1, 0.2)], ['Live editing']), []);
  assert.deepEqual(names([line('Live', 0.1, 0.1), line('editing', 0.1, 0.7)], ['Live editing']), []);
});

test('silent with no list, an empty one, or names with no words; other scripts match', () => {
  assert.deepEqual(names([line('Speed')], []), []);
  assert.deepEqual(names([line('Speed')], undefined), []);
  assert.deepEqual(names([line('Speed')], ['', ' - ']), []);
  assert.deepEqual(names([line('第3章 速度')], ['速度']), ['速度']);
});

test('lines with no box are read in order', () => {
  assert.deepEqual(names([{ text: 'Live', box: null }, { text: 'editing', box: null }], ['Live editing']), ['Live editing']);
});

test('video.json takes a list of names and refuses anything else', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-cutnames-cfg-'));
  const load = (cutNames) => {
    fs.writeFileSync(path.join(root, 'video.json'), JSON.stringify({ slug: 'n', title: 'N', pitch: { id: 'p1' }, qa: { cutNames } }));
    return loadConfig(root).config.qa.cutNames;
  };
  assert.deepEqual(load(['Speed']), ['Speed']);
  assert.throws(() => load('Speed'), ConfigError);
  assert.throws(() => load(['']), ConfigError);
});

test('in the gate: designed beats only, silent until the video lists names', { skip, timeout: 240000 }, async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-cutnames-')));
  const media = path.join(root, 'a.mp4');
  ffFixture(['-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=30:d=2', '-pix_fmt', 'yuv420p', media]);
  const output = path.join(root, 'out', 'names');
  fs.mkdirSync(path.join(output, 'preview'), { recursive: true });
  ffFixture(['-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30:d=4', '-f', 'lavfi', '-i', 'sine=d=4', '-pix_fmt', 'yuv420p', path.join(output, 'preview', 'cut-focus.mp4')]);
  const raw = { name: 'Names', fps: 30, width: 640, height: 360, media: { A: media }, beats: [{ label: 'One', src: 'A', in: 0, dur: 2 }, { label: 'Two', src: 'A', in: 0, dur: 2, type: 'graphic' }] };
  const file = path.join(root, 'cut.json');
  fs.writeFileSync(file, JSON.stringify(raw));
  const run = async (qaCfg) => {
    fs.writeFileSync(path.join(root, 'video.json'), JSON.stringify({ slug: 'names', title: 'Names', pitch: { id: 'p1' }, paths: { outputBase: path.join(root, 'out') }, ...qaCfg }));
    const was = [process.env.YT_OCR_BIN, process.env.FAKE_OCR_TEXT];
    process.env.YT_OCR_BIN = path.join(here, 'fixtures', 'fake-ocr.mjs');
    process.env.FAKE_OCR_TEXT = '4 Speed';
    try {
      return (await qa({ root, config: loadConfig(root).config, file, raw }, { gate: true, noState: true })).flags.filter((f) => f.rule === 'cut-name-on-screen');
    } finally {
      for (const [k, v] of [['YT_OCR_BIN', was[0]], ['FAKE_OCR_TEXT', was[1]]]) v === undefined ? delete process.env[k] : (process.env[k] = v);
    }
  };
  assert.deepEqual(await run({}), []);
  assert.deepEqual((await run({ qa: { cutNames: ['speed'] } })).map((f) => [f.beat, f.severity]), [[2, 'warn']]);
});
