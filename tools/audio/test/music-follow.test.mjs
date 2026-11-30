// Music cues keep to their beats: the record of a build, the lint warning and yt audio music follow.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { loadConfig } from '../../core/lib/project.mjs';
import { lint } from '../../roughcut/lib/lint.mjs';
import { alignBeats, beatKeys, followMusic, movedCues, movedLine, readAnchors, recordAnchors } from '../lib/music-follow.mjs';

const yt = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'yt', 'yt.mjs');
const beat = (n, o = {}) => ({ label: `Beat ${n}`, src: 'A', in: n * 10, dur: 2, voice: `line number ${n}`, ...o });
const base = () => ({ name: 'M', fps: 30, width: 320, height: 180, media: { A: '/m/a.mp4', M: '/m/m.wav', N: '/m/n.wav' }, beats: [1, 2, 3, 4, 5, 6].map((n) => beat(n)), music: [{ src: 'M', from: 1, to: 3 }, { src: 'N', from: 4, to: 6, underVoice: true }] });
const recordOf = (raw) => ({ version: 1, cues: raw.music.map((c) => ({ src: c.src, from: c.from, to: c.to ?? null, in: c.in ?? null, beats: beatKeys(raw) })) });
const edit = (fn) => { const r = base(); fn(r); return r; };
const moves = (fn, b = base()) => movedCues(edit(fn), recordOf(b)).map((m) => [m.index, m.newFrom, m.newTo, m.gone]);

test('nothing moved: no cue is named', () => {
  assert.deepEqual(moves(() => {}), []);
  assert.deepEqual(movedCues(base(), null), [], 'no record yet');
});

test('a beat put in before the cues shifts them; one put in inside a cue makes it longer', () => {
  assert.deepEqual(moves((r) => r.beats.unshift(beat(9))), [[0, 2, 4, false], [1, 5, 7, false]]);
  assert.deepEqual(moves((r) => r.beats.splice(1, 0, beat(9))), [[0, 1, 4, false], [1, 5, 7, false]]);
});

test('a beat taken out, and one moved to the end', () => {
  assert.deepEqual(moves((r) => r.beats.splice(0, 1)), [[0, 1, 2, false], [1, 3, 5, false]]);
  assert.deepEqual(moves((r) => r.beats.splice(2, 1)), [[0, 1, 2, false], [1, 3, 5, false]]);
});

test('a beat edited in place (a new line, a new trim) is the same beat', () => {
  assert.deepEqual(moves((r) => { r.beats[3].voice = 'all new words'; r.beats[3].in = 44; r.beats[3].label = 'Other'; }), []);
  assert.deepEqual(moves((r) => { r.beats[0].voice = 'all new words'; r.beats.unshift(beat(9)); }), [[0, 2, 4, false], [1, 5, 7, false]], 'its source and label still say which one it is');
});

test('a cue whose beats are all gone is named and left alone', () => {
  const r = edit((x) => x.beats.splice(0, 3));
  const m = movedCues(r, recordOf(base()));
  assert.equal(m[0].gone, true);
  assert.match(movedLine(m[0]), /the beats it was set over are gone/);
  assert.deepEqual(followMusic(r, m).music[0], r.music[0]);
  assert.deepEqual([followMusic(r, m).music[1].from, followMusic(r, m).music[1].to], [1, 3]);
});

test('two cues that touched and now leave a beat without music say so', () => {
  const m = movedCues(edit((r) => r.beats.splice(3, 0, beat(9))), recordOf(base()));
  assert.equal(m.length, 1);
  assert.deepEqual([m[0].newFrom, m[0].newTo, m[0].hole], [5, 7, [4, 4]]);
  assert.match(movedLine(m[0]), /music cue 2 \(N, beats 4 to 6\): its beats are now beats 5 to 7, which leaves no music on beat 4/);
});

test('a cue with no end and a cue with an in of "continue" move too; other fields stay', () => {
  const b = edit((r) => { r.music = [{ src: 'M', from: 2, gain: -6, in: 'continue' }]; });
  const r = { ...b, beats: [beat(9), ...b.beats] };
  const m = movedCues(r, recordOf(b));
  assert.deepEqual(followMusic(r, m).music, [{ src: 'M', from: 3, gain: -6, in: 'continue' }]);
});

test('a cue someone set to new beats since is not second-guessed', () => {
  assert.deepEqual(moves((r) => { r.beats.unshift(beat(9)); r.music[0] = { src: 'M', from: 1, to: 2 }; }), [[1, 5, 7, false]]);
});

test('beats that repeat the same clip are told apart by their order', () => {
  const same = [1, 2, 3].map(() => ({ src: 'A', in: 0, dur: 1 }));
  const k = beatKeys({ beats: same });
  assert.deepEqual(alignBeats(k, k).map((x) => x.at), [0, 1, 2]);
});

function project(raw) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-follow-')));
  const root = path.join(dir, 'video');
  fs.mkdirSync(root);
  const file = path.join(root, 'cut.json');
  fs.writeFileSync(file, JSON.stringify(raw));
  fs.writeFileSync(path.join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { outputBase: path.join(dir, 'Movies') } }));
  const { config } = loadConfig(root);
  const run = (...a) => spawnSync(process.execPath, [yt, 'audio', 'music', 'follow', ...a], { cwd: root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } });
  return { root, file, config, run, put: (r) => fs.writeFileSync(file, JSON.stringify(r)), get: () => JSON.parse(fs.readFileSync(file, 'utf8')) };
}

test('the warning stays through later builds until the cue is moved', () => {
  const p = project(base());
  recordAnchors(base(), p);
  const r = edit((x) => x.beats.unshift(beat(9)));
  const warn = () => lint(r, { config: p.config, root: p.root, file: p.file }).warnings.filter((w) => /yt audio music follow/.test(w));
  assert.equal(warn().length, 2);
  recordAnchors(r, p);
  assert.equal(warn().length, 2, 'a build does not take the wrong place as right');
  recordAnchors(r, { ...p, keep: true });
  assert.equal(warn().length, 0);
});

test('follow shows, then writes only from and to; --keep takes the numbers as they are', () => {
  const p = project(base());
  assert.match(p.run().stdout, /Nothing recorded yet/);
  recordAnchors(base(), p);
  assert.match(p.run().stdout, /Every music cue is on its beats/);
  const r = edit((x) => x.beats.unshift(beat(9)));
  p.put(r);
  const shown = p.run();
  assert.equal(shown.status, 0, shown.stderr);
  assert.match(shown.stdout, /music cue 1 \(M, beats 1 to 3\): its beats are now beats 2 to 4/);
  assert.deepEqual(p.get(), r, 'nothing written without --write');
  assert.match(p.run('--write').stdout, /Written: 2 cue\(s\) moved/);
  assert.deepEqual(p.get(), { ...r, music: [{ src: 'M', from: 2, to: 4 }, { src: 'N', from: 5, to: 7, underVoice: true }] });
  assert.match(p.run().stdout, /Every music cue is on its beats/);
  p.put({ ...p.get(), beats: [beat(8), ...p.get().beats] });
  assert.match(p.run('--keep').stdout, /Recorded 2 music cue/);
  assert.match(p.run().stdout, /Every music cue is on its beats/);
  assert.notEqual(p.run('--keep', '--write').status, 0);
});

test('a record that cannot be read is no record', () => {
  const p = project(base());
  recordAnchors(base(), p);
  const f = path.join(p.config.paths.output, 'build', 'music-anchors-cut.json');
  assert.ok(readAnchors(p.config, p.file));
  fs.writeFileSync(f, '{');
  assert.equal(readAnchors(p.config, p.file), null);
});
