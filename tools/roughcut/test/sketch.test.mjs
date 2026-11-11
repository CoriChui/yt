// The sketch preview: spec checks, the strip, the layout of parts without coordinates, the colour meanings from config,
// the refusals (a stale cut stamp, a preview of the wrong length) and one run end to end on a tiny made-up cut.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { loadConfig } from '../../core/lib/project.mjs';
import { layoutPanel, parseStillPath, wrap } from '../lib/sketch-layout.mjs';
import { panelSvg, sketchTheme } from '../lib/sketch-svg.mjs';
import { readStamp, stampPath } from '../lib/stamp.mjs';
import { preview } from '../preview.mjs';
import { beatList, checkSpec, estimateBlocks, isPreviewSpec, keptBeat, lengthProblem, pageOrder, panelSec, previewBeats, sketchPreview, stripRows } from '../sketch.mjs';
import { readCut } from '../lib/cut.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const cutCmd = path.join(here, '..', 'cut.mjs');
const ffmpegOk = spawnSync('ffmpeg', ['-version']).status === 0;
const skip = !ffmpegOk && 'no ffmpeg';

const spec = (over = {}) => ({
  slug: 'demo',
  range: [2, 5],
  shotSec: { card: 4, explain: 6 },
  options: [
    { id: 'a', title: 'A', check: { status: 'holds', note: 'n', source: 's' }, replaces: [3, 4], panels: [{ sec: 2, shows: 'artifact', draw: [{ type: 'box', x: 0, y: 0, w: 1, h: 1 }] }, { shows: 'explain' }] },
    { id: 'b', title: 'B', check: { status: 'fails', note: 'no', source: 's' }, replaces: [5], panels: [{ sec: 1 }] },
    { id: 'c', title: 'C', check: { status: 'unchecked' }, replaces: [2], panels: [{ sec: 1 }] },
  ],
  ...over,
});
const beats = [1, 2, 3, 4, 5, 6].map((n) => ({ n, len: n, shows: 'card', peak: n === 4 ? 'fail' : null }));

test('a preview spec is told from a cut list by its options', () => {
  assert.equal(isPreviewSpec(spec()), true);
  assert.equal(isPreviewSpec({ beats: [], media: {} }), false);
  assert.equal(isPreviewSpec(null), false);
});

test('an option idea is optional, but when given it must be one text sentence', () => {
  assert.deepEqual(checkSpec(spec({ options: [{ ...spec().options[0], idea: 'It rings at zero.' }] }), 6), []);
  assert.match(checkSpec(spec({ options: [{ ...spec().options[0], idea: 5 }] }), 6).join('\n'), /"idea" must be text/);
});

test('a spec is checked: ids, check status, a source for checked options, replaced beats in order, known draw types', () => {
  assert.deepEqual(checkSpec(spec(), 6), []);
  const bad = spec();
  bad.options[0].check.status = 'maybe';
  bad.options[1].replaces = [4, 2];
  bad.options[2].panels = [{ shows: 'person' }];
  bad.options.push({ id: 'a', title: 'dup', check: { status: 'holds' }, replaces: [1], panels: [{ sec: 1, draw: [{ type: 'spiral' }] }] });
  const p = checkSpec(bad, 6).join('\n');
  assert.match(p, /check\.status must be holds, fails or unchecked/);
  assert.match(p, /"replaces" must be beat numbers from 1 to 6, in order/);
  assert.match(p, /needs "sec" \(0 for a cut with no picture\), or "shows" with an estimate/);
  assert.match(p, /unique "id"/);
  assert.match(p, /names its source/);
  assert.match(p, /unknown draw type "spiral"/);
  assert.match(checkSpec(spec({ range: [5, 2] }), 6).join('\n'), /"range" must be/);
  assert.match(checkSpec(spec({ slug: 'No Good' }), 6).join('\n'), /"slug"/);
});

test('the strip: the cut in its range, and each option with its panels in place of the beats it replaces', () => {
  const s = spec();
  assert.equal(panelSec(s, s.options[0].panels[1]), 6);
  const rows = stripRows(s, beats);
  assert.deepEqual(rows[0].blocks.map((b) => b.n), [2, 3, 4, 5]);
  assert.equal(rows[0].total, 14);
  assert.deepEqual(rows[1].blocks.map((b) => [b.n, b.sec, b.shows]), [[2, 2, 'card'], [null, 2, 'artifact'], [null, 6, 'explain'], [5, 5, 'card']]);
  assert.equal(rows[1].total, 15);
  assert.equal(rows[0].blocks[2].peak, 'fail');
});

test('a failing option is still shown, last', () => {
  assert.deepEqual(pageOrder(spec().options).map((o) => o.id), ['a', 'c', 'b']);
});

test('an option may replace beats that are not next to each other, and give its strip as an estimate per kind of shot', () => {
  const s = spec();
  s.options[0].replaces = [3, 5];
  s.options[0].estimate = { artifact: 4, process: 2, card: 0 };
  assert.deepEqual(checkSpec(s, 6), []);
  const row = stripRows(s, beats)[1];
  assert.deepEqual(row.blocks.map((b) => [b.n, b.sec, b.shows]), [[2, 2, 'card'], [null, 4, 'artifact'], [null, 2, 'process'], [4, 4, 'card']]);
  assert.deepEqual(estimateBlocks({ card: 0, explain: 3 }).map((b) => b.shows), ['explain']);
  assert.equal(beatList([18, 25, 26, 34, 35, 36]), '18, 25, 26 and 34 to 36');
  assert.equal(beatList([29, 31]), '29 and 31');
  assert.equal(panelSec(s, { sec: 0 }), 0);
});

test('sketch parts without coordinates are placed on the sheet: pictures in columns on top, text under them', () => {
  const out = layoutPanel([{ type: 'screen', label: 'the form, one field filled' }, { type: 'curve', label: 'it falls' }, { type: 'text', text: 'same inputs, different result' }]);
  const screen = out.find((d) => d.type === 'screen');
  const curve = out.find((d) => d.type === 'curve');
  assert.ok(screen.x >= 12 && screen.x + screen.w <= 308 && screen.y >= 12);
  assert.ok(curve.points[0][0] > screen.x + screen.w, 'the curve has its own column');
  assert.equal(curve.color, 'accent', 'a neutral default colour name, not an episode meaning');
  const caption = out.find((d) => d.type === 'text' && d.text.startsWith('same inputs'));
  assert.ok(caption.y > screen.y + screen.h, 'the text sits under the pictures');
  for (const d of out) if (d.type === 'text') assert.ok(d.y <= 180, `${d.text} stays on the sheet`);
  assert.deepEqual(layoutPanel([{ type: 'box', x: 1, y: 2, w: 3, h: 4 }]), [{ type: 'box', x: 1, y: 2, w: 3, h: 4 }]);
  assert.equal(layoutPanel([{ type: 'text', text: 'hi' }])[0].anchor, 'middle');
  assert.deepEqual(wrap('one two three four', 9), ['one two', 'three', 'four']);
  assert.deepEqual(parseStillPath("~/Movies/x.mp4 @ 32:35 (a pane, '10 of 12')"), { file: '~/Movies/x.mp4', sec: 1955, note: "a pane, '10 of 12'" });
  assert.equal(parseStillPath('just a note'), null);
});

test('colour names in a part come from config look.sketch, and a name config does not know is read as a CSS colour', () => {
  const defaults = loadConfig(null).config;
  const th = sketchTheme(defaults);
  const stroke = (svg) => [...svg.matchAll(/stroke="([^"]+)"/g)].map((m) => m[1]);
  const line = [{ type: 'line', x1: 0, y1: 0, x2: 50, y2: 50, color: 'fail' }];
  assert.ok(stroke(panelSvg(line, th)).includes(th.colors.fail));
  const custom = sketchTheme({ look: { sketch: { colors: { fail: '#123456' } } } });
  assert.ok(stroke(panelSvg(line, custom)).includes('#123456'));
  assert.ok(stroke(panelSvg([{ ...line[0], color: '#abcdef' }], th)).includes('#abcdef'));
  // the same seed draws the same lines
  assert.equal(panelSvg(line, th, { seed: 3 }), panelSvg(line, th, { seed: 3 }));
  assert.match(panelSvg([{ type: 'text', x: 1, y: 2, text: '<b>&' }], th), /&lt;b&gt;&amp;/);
});

test('every draw type makes SVG', () => {
  const th = sketchTheme(loadConfig(null).config);
  const draw = [
    { type: 'box', x: 1, y: 1, w: 30, h: 20, label: 'x', fill: 'warm' }, { type: 'line', x1: 0, y1: 0, x2: 9, y2: 9 }, { type: 'curve', points: [[0, 0], [5, 9], [9, 2], [20, 30]] },
    { type: 'arrow', x1: 0, y1: 0, x2: 40, y2: 0 }, { type: 'screen', x: 1, y: 1, w: 60, h: 40, label: 's' },
    { type: 'board', x: 1, y: 60, w: 100, h: 30, slots: 3, ticks: ['match', null, 'fail'], labels: ['a', 'b', 'c'] },
    { type: 'bars', x: 1, y: 100, w: 150, rows: [{ label: 'a', value: 3 }, { label: 'b', value: 5, color: 'fail' }] },
    { type: 'bars', x: 1, y: 100, w: 150, rows: [{ label: 'a', a: { value: 3, text: 'x' }, b: { value: 1, text: 'y' } }] },
    { type: 'ring', x: 50, y: 50, r: 20, n: 1, m: 2 }, { type: 'text', x: 1, y: 1, text: 't' }, { type: 'still', x: 1, y: 1, w: 20, h: 10, src: 'data:image/jpeg;base64,AA==' },
  ];
  const svg = panelSvg(draw, th);
  assert.match(svg, /^<svg /);
  assert.ok((svg.match(/<path /g) ?? []).length > 20);
  assert.match(svg, /<image href="data:image\/jpeg/);
});

test('the preview and the cut must be the same length: a build running or a cut list edited gives a refusal', () => {
  assert.equal(lengthProblem(80.2, 80.0), null);
  assert.match(lengthProblem(70, 80), /70\.0 s and the cut list is 80\.0 s: a build is running, or the cut list changed/);
  assert.match(lengthProblem(null, 80), /cannot be read/);
  assert.equal(lengthProblem(80.8, 80, { tol: 1 }), null);
});

// a made-up video folder: one clip, a three-beat cut, its preview built by yt cut preview
function project() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-sketch-'));
  const root = path.join(dir, 'video');
  fs.mkdirSync(root);
  const clip = path.join(dir, 'clip.mp4');
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x202030:s=320x180:r=30:d=10', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', '10', '-shortest', '-pix_fmt', 'yuv420p', '-c:a', 'aac', clip], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const cut = {
    name: 'Sketch', fps: 30, width: 320, height: 180, media: { A: clip },
    beats: [
      { label: 'One', src: 'A', in: 0, dur: 2, shows: 'artifact' },
      { label: 'Two', src: 'A', in: 2, dur: 2, shows: 'process', voice: 'two words' },
      { label: 'Three', src: 'A', in: 4, dur: 2, shows: 'card', peak: 'reveal' },
    ],
  };
  fs.writeFileSync(path.join(root, 'cut.json'), JSON.stringify(cut));
  fs.writeFileSync(path.join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { outputBase: path.join(dir, 'Movies') } }));
  const config = loadConfig(root).config;
  const file = path.join(root, 'cut.json');
  const ctx = { root, config, file, raw: cut };
  const specFile = path.join(root, 'preview.json');
  const s = {
    slug: 'two-ways', title: 'Two ways', cut: 'cut.json',
    options: [
      { id: 'keep', title: 'Keep it', idea: 'The old card stays, nothing new to learn.', check: { status: 'unchecked' }, replaces: [2], panels: [{ sec: 2, shows: 'process', draw: [{ type: 'screen', label: 'the second beat' }] }] },
      { id: 'card', title: 'A card', check: { status: 'holds', source: 'a log' }, replaces: [2, 3], panels: [{ sec: 3, shows: 'card', voice: 'two words', draw: [{ type: 'text', text: 'a card' }] }] },
    ],
  };
  fs.writeFileSync(specFile, JSON.stringify(s));
  return { dir, root, config, file, ctx, specFile, spec: s, cut };
}

test('a sketch preview is one page with every option, stamped with the cut list, and writes no import file', { skip, timeout: 120000 }, async () => {
  const p = project();
  const built = preview(p.ctx);
  const r = await sketchPreview({ root: p.root, config: p.config, file: p.specFile, raw: p.spec }, { voice: false, log: () => {} });
  assert.equal(r.page, path.join(p.config.paths.output, 'previews', 'two-ways', 'index.html'));
  const html = fs.readFileSync(r.page, 'utf8');
  assert.match(html, /<h2 id="h-keep">Keep it<\/h2>/);
  assert.match(html, /<h2 id="h-card">A card<\/h2>/);
  assert.match(html, /<p class="idea">The old card stays, nothing new to learn\.<\/p>/);
  assert.equal((html.match(/class="idea"/g) ?? []).length, 1);
  assert.match(html, /checked: holds/);
  assert.match(html, /<svg viewBox="0 0 320 180"/);
  assert.match(html, /<video controls/);
  assert.match(html, /<audio controls/);
  assert.equal(readStamp(r.page).cutHash, readStamp(built.dest).cutHash);
  assert.ok(fs.existsSync(stampPath(r.page)));
  // an options list never writes a hand-off file for Resolve
  const base = p.config.paths.outputBase;
  const leftovers = fs.readdirSync(base).filter((f) => f.startsWith('next-import'));
  assert.deepEqual(leftovers, []);
  // the real files the page needs are the cut's own, none of them written: the cut list is untouched
  assert.deepEqual(JSON.parse(fs.readFileSync(p.file, 'utf8')), p.cut);
});

test('it refuses a preview made from another cut list, and a preview of another length', { skip, timeout: 120000 }, async () => {
  const p = project();
  const built = preview(p.ctx);
  const run = () => sketchPreview({ root: p.root, config: p.config, file: p.specFile, raw: p.spec }, { voice: false, log: () => {} });
  // 1. the cut list changed after the build: the stamp differs
  const edited = structuredClone(p.cut);
  edited.beats[2].dur = 3;
  fs.writeFileSync(p.file, JSON.stringify(edited));
  await assert.rejects(run, /made from a different cut list/);
  // 2. same stamp, wrong length (a build rewriting the preview): the length refusal
  fs.writeFileSync(p.file, JSON.stringify(p.cut));
  const short = path.join(path.dirname(built.dest), 'short.mp4');
  const t = spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', built.dest, '-t', '3', '-c', 'copy', short], { encoding: 'utf8' });
  assert.equal(t.status, 0, t.stderr);
  fs.copyFileSync(stampPath(built.dest), stampPath(short));
  const s2 = { ...p.spec, preview: short };
  await assert.rejects(() => sketchPreview({ root: p.root, config: p.config, file: p.specFile, raw: s2 }, { voice: false, log: () => {} }), /is 3\.\d s and the cut list is 6\.0 s/);
  // 3. no preview at all
  fs.rmSync(built.dest, { force: true });
  fs.rmSync(built.dest.replace('.mp4', '-focus.mp4'), { force: true });
  await assert.rejects(run, /no preview of the cut/);
});

test('it refuses a spec with problems, naming each one', { skip, timeout: 60000 }, async () => {
  const p = project();
  preview(p.ctx);
  const bad = { ...p.spec, options: [{ ...p.spec.options[0], replaces: [9] }] };
  await assert.rejects(() => sketchPreview({ root: p.root, config: p.config, file: p.specFile, raw: bad }, { voice: false, log: () => {} }), /"replaces" must be beat numbers from 1 to 3/);
});

test('keptBeat gives the beat as it is: its seconds, its voice line and a still of the preview at 60% of its length', () => {
  const p = project();
  const panel = keptBeat(p.cut, 2, { config: p.config, previewFile: '/p/cut.mp4' });
  assert.equal(panel.sec, 2);
  assert.equal(panel.voice, 'two words');
  assert.equal(panel.kept, true);
  assert.equal(panel.shows, 'process');
  assert.deepEqual(panel.draw, [{ type: 'still', path: '/p/cut.mp4 @ 3.2 (beat 2 as it is)' }]);
  assert.throws(() => keptBeat(p.cut, 9, { config: p.config, previewFile: 'x' }), /beat 9 is not in the cut list/);
  const bs = previewBeats(p.cut, readCut(p.cut, { config: p.config }));
  assert.deepEqual(bs.map((b) => [b.n, b.start, b.pStart, b.shows, b.peak]), [[1, 0, 0, 'artifact', undefined], [2, 2, 2, 'process', undefined], [3, 4, 4, 'card', 'reveal']]);
});

test('yt cut preview <spec> dispatches on the file: a spec makes the sketch page, a cut list still makes the preview video', { skip, timeout: 120000 }, () => {
  const p = project();
  const run = (...args) => spawnSync(process.execPath, [cutCmd, 'preview', ...args], { cwd: p.root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } });
  const a = run(p.file);
  assert.equal(a.status, 0, a.stderr);
  assert.match(a.stdout, /preview\/cut\.mp4/);
  const b = run(p.specFile, '--no-voice');
  assert.equal(b.status, 0, b.stderr);
  assert.match(b.stdout, /previews\/two-ways\/index\.html/);
  assert.match(b.stdout, /no draft voice/);
  // a spec for a cut that was changed since the build is refused with exit 1
  const edited = structuredClone(p.cut);
  edited.beats[0].dur = 1;
  fs.writeFileSync(p.file, JSON.stringify(edited));
  const c = run(p.specFile, '--no-voice');
  assert.equal(c.status, 1);
  assert.match(c.stderr, /different cut list/);
});

test('the options page has pinned review notes: numbered, timeline times, one batch to copy', { skip, timeout: 120000 }, async () => {
  const p = project();
  preview(p.ctx);
  const r = await sketchPreview({ root: p.root, config: p.config, file: p.specFile, raw: p.spec }, { voice: false, log: () => {} });
  const html = fs.readFileSync(r.page, 'utf8');
  assert.equal((html.match(/class="pins"/g) ?? []).length, p.spec.options.length);
  assert.match(html, /id="rn"/);
  assert.match(html, /Copy all as one batch/);
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  for (const s of scripts) new vm.Script(s); // every inline script is valid
  const all = scripts.find((s) => s.includes('var list=[]'));
  const notes = all.slice(all.indexOf('(function(){\nvar list=[]'));
  // a hand-made page: two pins buttons, a clip that has played 1.5 s into the second replaced beat, an option 0.5 s in
  const els = {};
  const el = (extra = {}) => ({ handlers: {}, value: '', textContent: '', children: [], dataset: {}, addEventListener(t, f) { this.handlers[t] = f; }, appendChild(c) { this.children.push(c); }, focus() {}, set innerHTML(v) { this.children = []; }, ...extra });
  for (const id of ['nl', 'nt', 'nx', 'nmsg', 'nf', 'nclear', 'ncopy']) els[id] = el();
  const sec = { querySelector: (q) => (q === 'video' ? { currentTime: 4.5 } : { currentTime: 0.5 }) };
  const box = el({ dataset: { opt: 'card', now: JSON.stringify([{ c: 0, len: 3, tl: 0 }, { c: 3, len: 3, tl: 10 }]), new: '10' }, closest: () => sec });
  const copied = [];
  const ctx = { document: { getElementById: (id) => els[id], querySelectorAll: () => [box], createElement: () => el() }, localStorage: { getItem: () => null, setItem() {} }, location: { pathname: '/x' }, navigator: { clipboard: { writeText: (t) => { copied.push(t); return { then: (ok) => ok() }; } } } };
  vm.runInNewContext(notes, ctx);
  const click = (side) => box.handlers.click({ target: { closest: () => ({ dataset: { side } }) } });
  click('now');
  assert.equal(els.nt.value, '0:11.5', 'the 4.5 s mark of the clip is 1.5 s into the second beat, which starts at 10 s');
  els.nx.value = 'title is late';
  els.nf.handlers.submit({ preventDefault() {} });
  click('new');
  assert.equal(els.nt.value, '0:10.5');
  els.nx.value = 'draw the wire first';
  els.nf.handlers.submit({ preventDefault() {} });
  els.ncopy.handlers.click();
  assert.deepEqual(copied, ['1. 0:11.5 (card, now) title is late\n2. 0:10.5 (card, new) draw the wire first']);
});
