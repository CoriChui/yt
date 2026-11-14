import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { applyWaivers, checkResolveReport, bandOnScreen, zoomAt } from '../qa.mjs';
import * as P from '../lib/qa-plan.mjs';
import * as X from '../lib/qa-pixels.mjs';
import { DEFAULT_QA } from '../lib/qa-config.mjs';
import { ocrBoxes } from '../lib/ocr.mjs';
import { ffFixture } from '../../core/test/ff-fixture.mjs';

// ---- plan checks ----

const cam = (cx, cy = 1080, s = 2) => ({ s, tx: 1920 - cx * s, ty: 1080 - cy * s });
const box = (x, y, w = 400, h = 40) => ({ x, y, w, h });
const sample = (t, x, y = 500, o = {}) => ({ t, target: box(x, y), seen: true, cam: cam(x + 200, y), blur: [], hide: [], ...o });
const steady = (n = 8) => Array.from({ length: n }, (_, k) => sample(k * 0.5, 600));
const rules = (fl) => fl.map((f) => f.rule);

test('a steady shot has no plan flags', () => {
  assert.deepEqual(P.checkPlan(steady(), { spot: 'ink', targets: 1 }), []);
});

test('camera: a sideways move without scrolling is a drift, a back-and-forth is a reversal', () => {
  const s = steady();
  s[3] = { ...s[3], cam: cam(1000 + 8) }; // a small sideways nudge
  s[4] = { ...s[4], cam: cam(1000 - 8) };
  const r = rules(P.checkCamera(s.map((x, i) => (i >= 3 && i <= 4 ? x : { ...x, cam: cam(1000) }))));
  assert.ok(r.includes('camera-drift'));
  assert.ok(r.includes('camera-reversal'));
});

test('camera: moving with a scroll is fine', () => {
  const s = [sample(0, 600, 500), sample(0.5, 600, 540), sample(1, 600, 580)];
  s[1].cam = cam(600 + 200 + 20, 540);
  s[2].cam = cam(600 + 200 + 40, 580);
  assert.deepEqual(P.checkCamera(s), []);
});

test('camera: a big sideways jump is an error', () => {
  const s = steady(4);
  s[2].cam = cam(1000 + 30);
  s[0].cam = s[1].cam = s[3].cam = cam(1000);
  assert.equal(P.checkCamera(s).find((f) => f.rule === 'camera-drift').severity, 'error');
});

test('scale changes and the camera switching off inside a shot', () => {
  const s = steady(4);
  s[2].cam = { ...s[2].cam, s: 2.4 };
  assert.ok(rules(P.checkScale(s)).includes('camera-scale'));
  const t = steady(4);
  t[3].cam = null;
  assert.ok(rules(P.checkScale(t)).includes('camera-scale'));
});

test('spotlight: lit, off for a sample, lit again is a flicker; a long gap at the start is not', () => {
  const s = steady(8);
  s[4].seen = false;
  assert.ok(rules(P.checkSpot(s, { spot: 'ink', targets: 1 })).includes('spot-flicker'));
  const late = steady(8).map((x, i) => ({ ...x, seen: i >= 4 }));
  assert.ok(!rules(P.checkSpot(late, { spot: 'ink', targets: 1 })).includes('spot-flicker'));
});

test('spotlight: a box that jumps for one sample and comes back', () => {
  const s = steady(8);
  s[4] = { ...s[4], target: box(600, 1200) };
  const f = P.checkSpot(s, { spot: 'ink', targets: 1 });
  assert.ok(rules(f).includes('spot-jump'));
  assert.equal(f.find((x) => x.rule === 'spot-jump').t, 2);
});

test('spotlight: a box that moves once and stays is not a jump', () => {
  const s = steady(8).map((x, i) => (i >= 4 ? { ...x, target: box(600, 1200) } : x));
  assert.ok(!rules(P.checkSpot(s, { spot: 'ink', targets: 1 })).includes('spot-jump'));
});

test('spotlight: lit for under a second, and target never found', () => {
  const s = steady(8).map((x, i) => ({ ...x, seen: i === 6 }));
  assert.ok(rules(P.checkSpot(s, { spot: 'match', targets: 1 })).includes('spot-short'));
  const none = steady(4).map((x) => ({ ...x, target: null, cam: null, seen: false }));
  const f = P.checkSpot(none, { spot: 'match', targets: 1 });
  assert.deepEqual(rules(f), ['target-missing']);
  assert.equal(f[0].severity, 'error');
  // no target asked for: nothing to find
  assert.deepEqual(P.checkSpot(none, { spot: undefined, targets: 0 }), []);
});

test('zoomAt: a shot opens at its framing, a glide eases in from the earlier camera', () => {
  const s = steady(4);
  // no camera before it: framed from the first frame (no wide start)
  assert.equal(zoomAt(s, 0), 2);
  assert.equal(zoomAt(s, 0.3), 2);
  const from = { s: 1, tx: 0, ty: 0 };
  assert.equal(zoomAt(s, 0, from), 1);
  assert.ok(zoomAt(s, 0.25, from) > 1.4 && zoomAt(s, 0.25, from) < 1.9);
  assert.equal(zoomAt(s, 1.2, from), 2);
});

// ---- pixel checks on made-up data ----

const line = (text, x, y, w = 0.2, h = 0.03) => ({ text, box: [x, y, w, h] });
const at = (t, lines, check = true) => ({ t, lines, check });

test('edge-cut: text on the edge for two samples in a row, only when the sample is checked', () => {
  const edge = [line('build failed here', 0, 0.4)];
  assert.equal(X.edgeCut([at(0, edge), at(0.25, edge)]).length, 1);
  assert.equal(X.edgeCut([at(0, edge), at(0.25, [])]).length, 0);
  assert.equal(X.edgeCut([at(0, edge, false), at(0.25, edge, false)]).length, 0);
  assert.equal(X.edgeCut([at(0, [line('E', 0, 0.4)]), at(0.25, [line('E', 0, 0.4)])]).length, 0);
  assert.equal(X.edgeCut([at(0, [line('the end of it', 0.8, 0.4, 0.2)]), at(0.25, [line('the end of it', 0.8, 0.4, 0.2)])]).length, 1);
});

test('edge-cut with a band: only the side ends of lines around the target count', () => {
  const band = { x0: 0, y0: 0.3, x1: 1, y1: 0.6 };
  const s = (lines) => [{ ...at(0, lines), band }, { ...at(0.25, lines), band }];
  assert.equal(X.edgeCut(s([line('cut in the band', 0, 0.4)])).length, 1);
  assert.equal(X.edgeCut(s([line('far above the band', 0, 0.1)])).length, 0);
  assert.equal(X.edgeCut(s([{ text: 'top line here', box: [0.3, 0.3, 0.2, 0.03] }])).length, 0);
});

test('bandOnScreen puts the rows around the target where the camera shows them', () => {
  const smp = [{ t: 0, cam: { s: 2, tx: 0, ty: -500 }, target: { x: 100, y: 600, w: 300, h: 30 } }];
  const r = bandOnScreen(smp, 1.2);
  assert.ok(Math.abs(r.y0 - (700 - 3 * 60) / 2160) < 1e-9);
  assert.ok(Math.abs(r.y1 - (700 + 4 * 60) / 2160) < 1e-9);
  assert.equal(bandOnScreen([{ t: 0, cam: null, target: smp[0].target }], 1), null);
});

test('bandOnScreen uses the frame the plan was made in, and the band width from the settings', () => {
  const smp = [{ t: 0, cam: { s: 2, tx: 0, ty: -500 }, target: { x: 100, y: 600, w: 300, h: 30 } }];
  const r = bandOnScreen(smp, 1.2, { frame: { width: 1920, height: 1080 } });
  assert.ok(Math.abs(r.y0 - (700 - 3 * 60) / 1080) < 1e-9);
  const wide = bandOnScreen(smp, 1.2, { th: { gate: DEFAULT_QA.gate, pixels: { bandLines: 5 } } });
  assert.ok(Math.abs(wide.y0 - (700 - 5 * 60) / 2160) < 1e-9);
  assert.equal(bandOnScreen(smp, 1.2, { th: { gate: { zoomed: 3 }, pixels: DEFAULT_QA.pixels } }), null, 'not pushed in far enough');
});

test('spotlight: with several targets, the number of boxes changing is a warning', () => {
  const s = steady(6).map((x) => ({ ...x, spots: [box(600, 500)] }));
  s[3].spots = [box(600, 500), box(600, 600)];
  s[4].spots = [box(600, 500), box(600, 600)];
  const f = P.checkSpot(s, { spot: 'ink', targets: 2 }).filter((x) => x.rule === 'spot-boxes');
  assert.equal(f.length, 2);
  assert.equal(f[0].severity, 'warn');
});

test('edge-cut ignores the burned-in label strip', () => {
  const lab = [line('05 SC03 some label', 0, 0.95)];
  assert.equal(X.edgeCut([at(0, lab), at(0.25, lab)]).length, 0);
});

test('floating-pane markers', () => {
  const pane = [line('SCROLL:     0/12', 0.4, 0.3)];
  assert.equal(X.floatingPane([at(0, pane), at(0.25, pane), at(0.5, []), at(0.75, [line('EXIT CODE: 1', 0.1, 0.1)])]).length, 2);
  assert.equal(X.floatingPane([at(0, [line('PIN [ ]', 0.1, 0.1)])]).length, 1);
  assert.equal(X.floatingPane([at(0, [line('nothing here', 0.1, 0.1)])]).length, 0);
});

test('stuck text: same lines every time, digits ignored; busy words noticed', () => {
  const s = (n) => at(0, [line(`Calling rea... (${n}s)`, 0.1, 0.1), line('some other line', 0.1, 0.3)]);
  const r = X.stuckText([s(1), s(2), s(3), s(4)]);
  assert.equal(r.unchanged, true);
  assert.ok(r.busy);
  assert.equal(X.stuckText([s(1), at(0, [line('different words', 0.1, 0.1)]), s(3), s(4)]).unchanged, false);
  assert.equal(X.stuckText([s(1), s(2)]).unchanged, false);
});

test('coverage of intervals', () => {
  assert.equal(X.coverage([{ start: 0, end: 4 }], 1, 3), 1);
  assert.equal(X.coverage([{ start: 2, end: 4 }], 0, 4), 0.5);
});

test('orphan: nearly empty frames with few lines', () => {
  assert.equal(X.isOrphan([0.001, 0.002, 0.001], [1, 2, 1]), true);
  assert.equal(X.isOrphan([0.001, 0.002, 0.001], [9, 9, 9]), false);
  assert.equal(X.isOrphan([0.1, 0.1, 0.1], [1, 1, 1]), false);
});

test('privacy: account name, paths, leak words', () => {
  const lines = [line('/Users/someone/Desktop/x', 0.1, 0.1), line('cd /private/tmp/abc', 0.1, 0.2), line('hello jdoe123 there', 0.1, 0.3), line('the Secret_Word shows', 0.1, 0.4), line('clean line', 0.1, 0.5)];
  const found = X.privacy(lines, { username: 'jdoe123', leak: X.parseLeakWords('# comment\nSecret_Word\n\n') });
  assert.deepEqual(found.map((f) => f.what).sort(), ['account name', 'leak word', 'local path', 'local path']);
  assert.deepEqual(X.privacy([line('secretwordish', 0.1, 0.1)], { leak: ['secret word'] }), []);
  assert.deepEqual(X.parseLeakWords('# x\nA b\n'), ['a b']);
});

test('frame measures: ink, hash, difference', () => {
  const w = 160;
  const h = 90;
  const empty = new Uint8Array(w * h).fill(30);
  const busy = new Uint8Array(w * h).fill(30);
  for (let y = 10; y < 60; y++) for (let x = 20; x < 120; x++) busy[y * w + x] = (x + y) % 2 ? 220 : 30;
  const moved = new Uint8Array(w * h).fill(30);
  for (let y = 10; y < 60; y++) for (let x = 20; x < 120; x++) moved[y * w + x] = (x + y) % 3 ? 220 : 30;
  assert.ok(X.inkFraction(empty, w, h) < DEFAULT_QA.pixels.orphanInk);
  assert.ok(X.inkFraction(busy, w, h) > 0.1);
  assert.equal(X.hamming(X.dhash(busy, w, h), X.dhash(busy, w, h)), 0);
  assert.equal(X.mad(busy, busy, w, h), 0);
  assert.ok(X.mad(empty, busy, w, h) > DEFAULT_QA.pixels.dupMad);
  assert.ok(X.hamming(X.dhash(empty, w, h), X.dhash(busy, w, h)) >= 0);
  assert.ok(X.mad(busy, moved, w, h) > 0);
});

test('log parsers', () => {
  assert.deepEqual(X.parseFreeze('x freeze_start: 1.5\n x freeze_duration: 2\n x freeze_end: 3.5\n'), [{ start: 1.5, end: 3.5 }]);
  assert.deepEqual(X.parseBlack('[blackdetect @ 0x1] black_start:2 black_end:3.5 black_duration:1.5'), [{ start: 2, end: 3.5 }]);
});

// ---- waivers, report ----

test('waivers: by rule or by rule family, kept in the waived list with the reason', () => {
  const beats = [{ n: 1, allow: ['floating-pane', 'spot'], why: 'the pane is the subject' }, { n: 2, allow: [], why: '' }];
  const mk = (beat, rule, t) => ({ beat, rule, t, severity: 'error', evidence: rule });
  const r = applyWaivers([mk(2, 'floating-pane', 5), mk(1, 'floating-pane', 1), mk(1, 'spot-flicker', 2), mk(1, 'edge-cut', 3)], beats);
  assert.deepEqual(r.flags.map((f) => [f.beat, f.rule]), [[1, 'edge-cut'], [2, 'floating-pane']]);
  assert.equal(r.waived.length, 2);
  assert.equal(r.waived[0].why, 'the pane is the subject');
});

test('resolve report sanity', () => {
  const ok = 'project=p\ntimeline=Ep 1 2026\nframes=100\nitems=3\noffline=0\nmarkers=3 of 3\n';
  assert.deepEqual(checkResolveReport(ok, { items: 3, frames: 100, name: 'Ep 1' }), []);
  const bad = 'timeline=Other\nframes=90\nitems=2\noffline=1\nmarkers=1 of 2\n';
  const r = checkResolveReport(bad, { items: 3, frames: 100, name: 'Ep 1' });
  assert.ok(r.some((f) => f.rule === 'offline' && f.severity === 'error'));
  assert.ok(r.filter((f) => f.rule === 'markers').length >= 2);
  assert.ok(r.some((f) => f.rule === 'length'));
});

// ---- ffmpeg on tiny made-up videos ----

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-test-'));
const ffmpegOk = spawnSync('ffmpeg', ['-version']).status === 0;
const make = (name, args) => {
  const f = path.join(tmp, name);
  ffFixture([...args, f]);
  return f;
};

test('freeze and black are found in made-up videos', { skip: !ffmpegOk }, () => {
  const still = make('still.mp4', ['-f', 'lavfi', '-i', 'color=c=red:s=320x180:d=4:r=30', '-pix_fmt', 'yuv420p']);
  const fr = X.detectFreeze(still, 4);
  assert.ok(fr.length === 1 && X.coverage(fr, 0, 4) > 0.9);
  const moving = make('moving.mp4', ['-f', 'lavfi', '-i', 'testsrc2=s=320x180:d=4:r=30', '-pix_fmt', 'yuv420p']);
  assert.equal(X.detectFreeze(moving, 4).length, 0);
  const black = make('black.mp4', ['-f', 'lavfi', '-i', 'color=c=black:s=320x180:d=2:r=30', '-pix_fmt', 'yuv420p']);
  assert.ok(X.coverage(X.detectBlack(black), 0, 2) > 0.9);
  assert.equal(X.detectBlack(moving).length, 0);
});

test('a panning box changes the small frames; an unchanged picture does not', { skip: !ffmpegOk }, () => {
  const pan = make('pan.mp4', ['-f', 'lavfi', '-i', 'color=c=0x1e1e2e:s=320x180:d=3:r=30[bg];color=c=white:s=60x60:d=3:r=30[b];[bg][b]overlay=x=t*80:y=60', '-pix_fmt', 'yuv420p']);
  const { w, h, frames } = X.smallFrames(pan, 4);
  assert.ok(frames.length >= 11);
  assert.ok(X.mad(frames[0], frames[8], w, h) > DEFAULT_QA.pixels.dupMad);
  assert.ok(X.hamming(X.dhash(frames[0], w, h), X.dhash(frames[8], w, h)) > DEFAULT_QA.pixels.dupBits);
  assert.ok(X.inkFraction(frames[0], w, h) > DEFAULT_QA.pixels.orphanInk);
  const still = make('still2.mp4', ['-f', 'lavfi', '-i', 'color=c=0x1e1e2e:s=320x180:d=2:r=30', '-pix_fmt', 'yuv420p']);
  const s = X.smallFrames(still, 4);
  assert.equal(X.mad(s.frames[0], s.frames[5], s.w, s.h), 0);
  assert.ok(X.inkFraction(s.frames[0], s.w, s.h) < DEFAULT_QA.pixels.orphanInk);
});

test('extractFrames and ssim: the same picture scores 1, a different one less', { skip: !ffmpegOk }, () => {
  const pan = make('pan2.mp4', ['-f', 'lavfi', '-i', 'color=c=0x1e1e2e:s=320x180:d=3:r=30[bg];color=c=white:s=60x60:d=3:r=30[b];[bg][b]overlay=x=t*80:y=60', '-pix_fmt', 'yuv420p']);
  const files = X.extractFrames(pan, path.join(tmp, 'frames'), 4);
  assert.ok(files.length >= 11);
  assert.ok(X.ssim(files[0], files[0]) > 0.999);
  assert.ok(X.ssim(files[0], files[10]) < 0.99);
  assert.match(X.thumbDataUri(files[0], 160), /^data:image\/jpeg;base64,/);
});

test('text cut at the frame edge is found through OCR', { skip: !ffmpegOk || process.platform !== 'darwin', timeout: 120000 }, async () => {
  const img = path.join(tmp, 'edge.png');
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x1e1e2e:s=960x540:d=1', '-frames:v', '1', '-vf', "drawtext=text='build failed here now':x=-120:y=250:fontsize=60:fontcolor=white", img], { encoding: 'utf8' });
  if (r.status !== 0) return; // no drawtext in this ffmpeg build
  const lines = (await ocrBoxes([img])).get(img);
  const found = X.edgeCut([at(0, lines), at(0.25, lines)]);
  assert.equal(found.length, 1);
});

test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('checkSpot: one target split into two boxes is an error, a scroll without a switch time too', () => {
  const box = (y) => ({ x: 100, y, w: 400, h: 30 });
  const split = [
    { t: 0, seen: true, target: box(500), spots: [box(500), { ...box(500), x: 520 }] },
    { t: 0.5, seen: true, target: box(500) },
  ];
  const a = P.checkSpot(split, { spot: 'ink', targets: 1 }).filter((f) => f.rule === 'spot-boxes');
  assert.equal(a[0]?.severity, 'error');
  const scroll = [
    { t: 0, seen: true, target: box(500) },
    { t: 0.5, seen: true, target: box(300) },
  ];
  assert.equal(P.checkSpot(scroll, { spot: 'ink', targets: 1 }).filter((f) => f.rule === 'spot-scroll-lag').length, 1);
  scroll[1].switchAt = 0.3;
  assert.equal(P.checkSpot(scroll, { spot: 'ink', targets: 1 }).filter((f) => f.rule === 'spot-scroll-lag').length, 0);
});

test('leak words in a script without spaces are kept and matched inside a line', () => {
  const leak = X.parseLeakWords('# x\nひみつ\nSecret_Word\n');
  assert.deepEqual(leak, ['ひみつ', 'secret word']);
  const lines = [{ text: 'タイトル ひみつ の 画面', x: 0.3, y: 0.3, w: 0.3, h: 0.05 }];
  const found = X.privacy(lines, { leak });
  assert.ok(found.some((f) => f.what === 'leak word' && f.text === 'ひみつ'));
  assert.ok(!X.privacy([{ text: 'nothing here', x: 0.3, y: 0.3, w: 0.3, h: 0.05 }], { leak }).length);
});

test('privacy: a piece of the account name left by a wrapped path is found, and a pattern from config flags the rest', () => {
  const lines = [line('acct/Desktop/web/youtube/x/prg.bin', 0.1, 0.1)];
  const found = X.privacy(lines, { username: 'someoneelseacct', patterns: ['Desktop/web'] });
  assert.ok(found.some((f) => f.what === 'account name (part)'));
  assert.ok(found.some((f) => f.what === 'private text' && f.text === 'Desktop/web'));
  assert.deepEqual(X.privacy([line('nothing here', 0.1, 0.1)], { username: 'someoneelseacct' }), []);
});

test('privacy: no project-specific path is built in; only the patterns passed in count', () => {
  const lines = [line('open Desktop/web/x and file.bin in /data/ now', 0.1, 0.1)];
  assert.deepEqual(X.privacy(lines, {}), []);
  assert.equal(X.privacy(lines, { patterns: ['/data/'] })[0].what, 'private text');
  // a pattern is a regular expression, matched without regard to case
  assert.equal(X.privacy([line('see the SCRATCHPAD/notes', 0.1, 0.1)], { patterns: ['scratchpad/'] }).length, 1);
  // a local path that the built-in rule already names is reported once, not again as a pattern
  assert.equal(X.privacy([line('/Users/someone/x', 0.1, 0.1)], { patterns: ['/Users/'] }).length, 1);
});

// ---- the Resolve import report ----

test('a failed hook check in the Resolve report is a gate error', () => {
  const bad = checkResolveReport('hook_check=FAIL\nhook_a1_items=2\nbed_file=cut-music.wav\nbed_expected=cut-music-ab12cd34.wav\n', { items: 0, frames: 0 });
  assert.ok(bad.some((f) => f.rule === 'hook-audio' && f.severity === 'error'));
  assert.deepEqual(checkResolveReport('hook_check=PASS\n', { items: 0, frames: 0 }).filter((f) => f.rule === 'hook-audio'), []);
  // per-cue music clips: the old ones still in the hook and the ones Resolve did not place are named
  const music = checkResolveReport('hook_check=FAIL\nhook_a1_items=0\nmusic_stale=intro-aaaa-0000.wav\nmusic_missing=later-bbbb-1111.wav\n', { items: 0, frames: 0 });
  const hook = music.find((f) => f.rule === 'hook-audio');
  assert.equal(hook.severity, 'error');
  assert.match(hook.evidence, /old music clips intro-aaaa-0000\.wav/);
  assert.match(hook.evidence, /music clips not on the timeline later-bbbb-1111\.wav/);
  assert.doesNotMatch(hook.evidence, /bed/);
});

test('hook_check=SKIP (the video does not turn the hook audio rule on) is accepted', () => {
  assert.deepEqual(checkResolveReport('hook_check=SKIP\n', { items: 0, frames: 0 }), []);
  // an unknown value is not silently trusted
  const odd = checkResolveReport('hook_check=MAYBE\n', { items: 0, frames: 0 });
  assert.equal(odd.length, 1);
  assert.equal(odd[0].rule, 'hook-audio');
  assert.equal(odd[0].severity, 'warn');
});

test('thresholds come from the settings passed in: a longer minimum for a lit spotlight', () => {
  const s = Array.from({ length: 2 }, (_, k) => sample(k * 0.5, 600));
  assert.ok(!rules(P.checkSpot(s, { spot: 'ink', targets: 1 })).includes('spot-short'));
  assert.ok(rules(P.checkSpot(s, { spot: 'ink', targets: 1, th: { ...DEFAULT_QA.plan, spotMinSec: 30 } })).includes('spot-short'));
});

test('the frame size is the timeline\'s, not a built-in 3840 x 2160', () => {
  const pane = [{ t: 0, cam: { s: 1, tx: 0, ty: 0 }, target: box(100, 100), frame: { x: 0, y: 0, w: 2000, h: 1000 }, frameDim: 0.7 }];
  assert.equal(P.checkPanel(pane).length, 1, 'a 2000 x 1000 pane is small in a 3840 x 2160 frame');
  assert.equal(P.checkPanel(pane, { frame: { width: 1920, height: 1080 } }).length, 0, 'and fills a 1920 x 1080 one');
});
