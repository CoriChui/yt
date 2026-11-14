// The sound studio's music lane: its math, the page and the server routes. Every track here is a TEST FIXTURE (sine tones
// made with ffmpeg in a temp folder), never the real music library; the libraries and the output are temp folders.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import vm from 'node:vm';

import { dbAt, musicEnvelope } from '../lib/music-duck.mjs';
import { MUSIC_DEFAULTS } from '../lib/music-library.mjs';
import { musicPicksPath, readMusicPicks } from '../lib/music-picks.mjs';
import { drifted, gainCalls, laneRows, musicPlace, staleSources, timelineTimeOf } from '../lib/sfx-studio-math.mjs';
import { statusText, studioPage } from '../lib/sfx-studio-page.mjs';
import { startStudio, studioBeats } from '../sfx-studio.mjs';
import { placeMusic } from '../../roughcut/lib/music.mjs';
import { PREVIEW_CLOCK, cutStampOf, writeStamp } from '../../roughcut/lib/stamp.mjs';
import { ffFixture } from '../../core/test/ff-fixture.mjs';

const skip = spawnSync('ffmpeg', ['-version']).status !== 0 && 'no ffmpeg';
const DUCK = MUSIC_DEFAULTS.duck;

test('musicPlace puts a cue where the preview bed does (placeMusic over the preview lengths), a sting included', () => {
  const cut = { fps: 30, beats: [{ durSec: 3.01 }, { durSec: 4.03, speed: 2 }, { durSec: 2.517 }, { durSec: 6.02, speed: 0.5 }] };
  const beats = studioBeats(cut);
  const pLens = beats.map((b) => b.pLen);
  const cues = [
    { src: 'a', from: 1, to: 2, gain: -12, fadeIn: 0.5, fadeOut: 1, inSec: 2, underVoice: false },
    { src: 'a', from: 2, to: 4, gain: -6, fadeIn: 9, fadeOut: 9, inSec: 0, underVoice: true },
    { src: 'a', from: 3, to: null, gain: -6, fadeIn: 0.5, fadeOut: 1, inSec: 1, underVoice: false },
    { src: 'a', from: 1, to: 4, gain: -6, fadeIn: 0.5, fadeOut: 1, inSec: 58, underVoice: false },
  ];
  const want = placeMusic(cues, pLens, () => 60);
  cues.forEach((c, i) => {
    const got = musicPlace({ from: c.from, to: c.to, in: c.inSec, fadeIn: c.fadeIn, fadeOut: c.fadeOut }, beats, 60);
    for (const k of ['startSec', 'durSec', 'fadeIn', 'fadeOut']) assert.ok(Math.abs(got[k] - want[i][k]) < 1e-9, `cue ${i + 1} ${k}: ${got[k]} vs ${want[i][k]}`);
  });
});

test('gainCalls turns the envelope into Web Audio calls that match it at every point, from before the cue and from inside it', () => {
  const beats = studioBeats({ fps: 30, beats: [{ durSec: 10 }, { durSec: 20 }] });
  const pl = musicPlace({ from: 1, to: 2, in: 0, fadeIn: 1.5, fadeOut: 2 }, beats, 60);
  const points = musicEnvelope({ ...pl, gain: -9, underVoice: true }, [{ start: 4, end: 6 }, { start: 6.5, end: 8 }, { start: 20, end: 22 }], DUCK);
  const silent = musicEnvelope({ ...pl, gain: -9, underVoice: false }, [{ start: 12, end: 14 }], DUCK);
  for (const [pts, nowP] of [[points, -0.5], [points, 5.1], [points, 0], [silent, 13]]) {
    const ctxNow = 100;
    const calls = gainCalls(pts, nowP, ctxNow, dbAt);
    assert.equal(calls[0].fn, 'setValueAtTime');
    assert.ok(calls.slice(1).every((c) => c.fn === 'exponentialRampToValueAtTime'), 'every ramp is linear in dB');
    assert.ok(calls.every((c) => c.value > 0 && Number.isFinite(c.value)), 'never 0: the floor stays at floorDb');
    assert.ok(calls.every((c, i) => i === 0 || c.at >= calls[i - 1].at), 'in time order');
    assert.ok(calls.every((c) => c.at >= ctxNow - 1e-9), 'nothing in the past');
    for (const c of calls) {
      const t = nowP + (c.at - ctxNow);
      assert.ok(Math.abs(20 * Math.log10(c.value) - dbAt(pts, t)) < 1e-6, `at ${t}: ${20 * Math.log10(c.value)} vs ${dbAt(pts, t)}`);
    }
    // every point still ahead is a call, at its own time
    for (const p of pts.filter((q) => q.t > Math.max(nowP, pts[0].t) + 1e-9)) assert.ok(calls.some((c) => Math.abs(c.at - (ctxNow + p.t - nowP)) < 1e-9), `point at ${p.t}`);
  }
  // the floor is floorDb, never 0
  assert.ok(Math.abs(Math.min(...gainCalls(silent, -1, 0, dbAt).map((c) => c.value)) - 10 ** (DUCK.floorDb / 20)) < 1e-12);
});

test('statusText counts sound and music changes and names both apply commands', () => {
  assert.equal(statusText(0), '');
  assert.equal(statusText(1), '1 change not applied. Run: yt audio sfx apply');
  assert.equal(statusText(0, 2), '2 music changes not applied. Run: yt audio music apply');
  assert.equal(statusText(2, 1), '2 sound changes and 1 music change not applied. Run: yt audio sfx apply, then yt audio music apply');
});

test('laneRows puts two cues that overlap on two rows, and reuses a row once it is free', () => {
  assert.deepEqual(laneRows([{ t0: 0, t1: 30 }, { t0: 10, t1: 40 }]), [0, 1]);
  assert.deepEqual(laneRows([{ t0: 10, t1: 40 }, { t0: 0, t1: 30 }]), [1, 0], 'by start time, whatever the order given');
  assert.deepEqual(laneRows([{ t0: 0, t1: 10 }, { t0: 10, t1: 20 }]), [0, 0], 'touching is not overlapping');
  assert.deepEqual(laneRows([{ t0: 0, t1: 50 }, { t0: 5, t1: 20 }, { t0: 25, t1: 60 }, { t0: 30, t1: 40 }]), [0, 1, 1, 2]);
  assert.deepEqual(laneRows([]), []);
});

test('staleSources names the decoded tracks no cue uses any more', () => {
  const cues = [{ sound: { src: 'track/a' } }, { sound: { src: 'cuetrack/k' } }, { sound: null }, { sound: { src: null } }];
  assert.deepEqual(staleSources(['track/a', 'track/old', 'cuetrack/k', 'track/b'], cues), ['track/old', 'track/b']);
  assert.deepEqual(staleSources([], cues), []);
});

test('drifted says when a playing cue is more than the limit away from the video', () => {
  // started at preview 10 s when the audio clock read 100 s
  assert.equal(drifted(10, 100, 102, 12.02, 0.05), false);
  assert.equal(drifted(10, 100, 102, 12.06, 0.05), true);
  assert.equal(drifted(10, 100, 102, 11.94, 0.05), true);
  assert.equal(drifted(10, 100, 100.5, 10.5, 0.05), false);
});

const sound = (title, src, o = {}) => ({ title, licence: 'Epidemic Sound subscription', bpm: 90, durSec: 40, src, ...o });
const pageArgs = (o = {}) => ({
  title: 'Sound studio',
  cutName: 'Try',
  beats: [{ tlStart: 0, pStart: 0, tlLen: 10, pLen: 10 }, { tlStart: 10, pStart: 10, tlLen: 20, pLen: 20 }, { tlStart: 30, pStart: 30, tlLen: 45, pLen: 45 }],
  total: 75,
  cues: [],
  base: [],
  changes: 0,
  voicePeak: null,
  ceilingDb: null,
  tailMs: 150,
  frameSec: 1 / 30,
  alternatives: 8,
  freesoundMaxSec: 6,
  music: {
    cues: [
      { from: 1, to: 2, gain: -12, fadeIn: 0.5, fadeOut: 1, in: 0, underVoice: false, src: 'music-quiet', base: 0, sound: sound('Quiet <Hours>', 'cuetrack/music-quiet') },
      { from: 2, to: 2, gain: -9, fadeIn: 0.5, fadeOut: 1, in: 4, underVoice: true, id: 'm2', sound: sound('Paper Lanterns', 'track/m2', { durSec: 120 }) },
    ],
    base: [{ from: 1, to: 2, gain: -12, fadeIn: 0.5, fadeOut: 1, in: 0, underVoice: false, src: 'music-quiet', sound: sound('Quiet <Hours>', 'cuetrack/music-quiet') }],
    speech: null,
    duck: DUCK,
    spots: [{ n: 0, from: 3, to: 3, mood: 'calm, slow', ask: null, underVoice: false, candidates: 3 }],
    changes: 1,
  },
  ...o,
});
const scriptOf = (html) => /<script>([\s\S]*)<\/script>/.exec(html)[1];
const dataOf = (html) => JSON.parse(/\nvar D=(.*);\n/.exec(html)[1]);

test('the page: a music lane with one bar per cue (beats, title, timeline times), dashed bars for spots, the envelope inline', () => {
  const html = studioPage(pageArgs());
  assert.match(html, /id="mlane"/);
  assert.match(html, /aria-label="Music lane, in timeline time"/);
  const bars = html.match(/<button[^>]*class="mbar[^"]*"[^>]*>/g) ?? [];
  assert.equal(bars.length, 3);
  assert.match(html, /class="mbar"[^>]*aria-label="Music 0:00\.0 to 0:30\.0, beats 1 to 2: Quiet &lt;Hours&gt;"/);
  assert.match(html, /class="mbar voice"[^>]*aria-label="Music 0:10\.0 to 0:30\.0, beat 2: Paper Lanterns, under the voice"/);
  assert.match(html, /class="mbar spot"[^>]*aria-label="Proposed music spot 0:30\.0 to 1:15\.0, beat 3: calm, slow, 3 candidates"/);
  assert.ok(html.includes(musicEnvelope.toString()), 'musicEnvelope is embedded from its source');
  assert.ok(html.includes(dbAt.toString()));
  assert.ok(html.includes(gainCalls.toString()));
  assert.ok(html.includes(musicPlace.toString()));
  assert.match(html, /no voice timing yet: nothing ducks/);
  assert.match(html, /1 music change not applied\. Run: yt audio music apply/);
  assert.ok(!/[0-9a-f]{32}/.test(html), 'no token in the page');
  assert.ok(!html.includes('\u2014'), 'no em-dash');
  assert.ok(!/cl[a]ude/i.test(html));
  assert.ok(!html.includes('Quiet <Hours>'), 'titles are escaped');
  const D = dataOf(html);
  assert.equal(D.music.cues.length, 2);
  assert.deepEqual(Object.keys(D.music).sort(), ['base', 'changes', 'cues', 'duck', 'speech', 'spots']);
  const js = scriptOf(html);
  assert.doesNotThrow(() => new vm.Script(js), 'the inline script compiles');
  // every music cue has its own gain node, scheduled from the envelope, into the one master
  assert.match(js, /gainCalls\(/);
  for (const f of [laneRows, staleSources, drifted]) assert.ok(html.includes(f.toString()), `${f.name} is embedded from its source`);
  // a drag holds the pointer, and ends on cancel or a lost capture
  assert.match(js, /setPointerCapture\(e\.pointerId\)/);
  assert.match(js, /'pointercancel'/);
  assert.match(js, /'lostpointercapture'/);
  // a grip pressed and let go without a move selects its bar (the click after it lands on the lane and is ignored)
  assert.match(js, /else if\(up===true\)\{mselect\(d\.c\);seekTo\(/);
  // auditions are decoded, played and dropped; decoded tracks no cue uses are dropped
  assert.match(js, /staleSources\(/);
  assert.match(js, /drifted\(/);
  assert.match(js, /musicEnvelope\(/);
  assert.match(js, /\[k\.fn\]\(k\.value,k\.at\)/);
  assert.equal((js.match(/\.connect\(ac\.destination\)/g) ?? []).length, 1);
  for (const id of ['malts', 'min', 'mgain', 'mfadein', 'mfadeout', 'munder', 'mflat', 'morig', 'mremove', 'madd', 'mhere', 'mfrom-', 'mfrom\\+', 'mto-', 'mto\\+']) assert.match(html, new RegExp(`id="${id}"`), id);
  // with speech the heading says the duck is on
  const voiced = studioPage(pageArgs({ music: { ...pageArgs().music, speech: [{ start: 2, end: 4 }] } }));
  assert.ok(!voiced.includes('no voice timing yet'));
});

test('the page with no music and no spots still has the lane and the add button', () => {
  const html = studioPage(pageArgs({ music: { cues: [], base: [], speech: null, duck: DUCK, spots: [], changes: 0 } }));
  assert.match(html, /id="mlane"/);
  assert.equal((html.match(/class="mbar/g) ?? []).length, 0);
  assert.match(html, /id="madd"/);
  assert.doesNotThrow(() => new vm.Script(scriptOf(html)));
});

// a temp video: cut.json (two placeholder beats, 10 s and 20 s) with one music cue on a library track, an empty sound library,
// and a music library with two ready tracks and an index written by hand
function setup({ proposal = null } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-music-studio-')));
  const out = path.join(dir, 'out');
  const lib = path.join(dir, 'lib');
  const mlib = path.join(dir, 'mlib');
  const cues = path.join(dir, 'cues');
  for (const d of [out, cues, lib, path.join(mlib, 'ready'), path.join(out, 'preview'), path.join(out, 'audio')]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(lib, 'index.json'), JSON.stringify({ entries: [], notOffered: [] }));
  const sine = (f, hz, sec) => ffFixture(['-f', 'lavfi', '-i', `sine=frequency=${hz}:duration=${sec}`, '-ar', '48000', '-ac', '2', f]);
  const quiet = path.join(mlib, 'ready', 'quiet-hours-aaaaaaaa.wav');
  const paper = path.join(mlib, 'ready', 'paper-lanterns-bbbbbbbb.wav');
  sine(quiet, 220, 8);
  sine(paper, 330, 12);
  const e = (id, ready, title, durSec, words, extra = {}) => ({ id, file: `epidemic/${id}.wav`, ready, title, epidemicId: null, source: 'epidemic', durSec, peakDb: -1, lufs: -14, bpm: 90, moods: ['calm'], genres: ['ambient'], words, licence: 'Epidemic Sound subscription', licenceUrl: 'https://www.epidemicsound.com/licensing/', pageUrl: null, proof: `epidemic music id ${id}`, size: 1, mtimeMs: 1, ...extra });
  const index = { version: 1, entries: [e('m1', 'ready/quiet-hours-aaaaaaaa.wav', 'Quiet Hours', 8, ['quiet', 'hours', 'calm', 'ambient']), e('m2', 'ready/paper-lanterns-bbbbbbbb.wav', 'Paper Lanterns', 12, ['paper', 'lanterns', 'calm'], { bpm: 120 }), e('m3', 'ready/paper-lanterns-bbbbbbbb.wav', 'Loud Drums', 12, ['loud', 'drums'])], notOffered: [] };
  fs.writeFileSync(path.join(mlib, 'index.json'), JSON.stringify(index));
  const footage = path.join(dir, 'footage.mp4');
  fs.writeFileSync(footage, 'not read');
  const raw = {
    name: 'Music try',
    fps: 30,
    width: 1920,
    height: 1080,
    media: { 'music-quiet-hours': quiet, A: footage },
    beats: [{ scene: 'S1', label: 'A', placeholder: 10 }, { scene: 'S2', label: 'B', placeholder: 20 }],
    music: [{ src: 'music-quiet-hours', from: 1, to: 1, gain: -12 }],
  };
  const cutFile = path.join(dir, 'cut.json');
  fs.writeFileSync(cutFile, `${JSON.stringify(raw, null, 2)}\n`);
  const previewFile = path.join(out, 'preview', 'given.mp4');
  ffFixture(['-f', 'lavfi', '-i', 'color=c=0x202030:s=320x180:r=30:d=3', '-f', 'lavfi', '-i', 'sine=frequency=300:duration=3', '-shortest', '-pix_fmt', 'yuv420p', previewFile]);
  if (proposal) fs.writeFileSync(path.join(out, 'audio', 'music-proposal.json'), JSON.stringify(proposal));
  const config = { paths: { output: out }, audio: { sfx: { dir: cues, library: lib, downloads: path.join(dir, 'Downloads') }, music: { library: mlib } } };
  return { dir, out, mlib, quiet, paper, cutFile, raw, config, previewFile, ctx: { root: dir, config } };
}

const rawGet = (port, p) =>
  new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: p }, (res) => {
      res.resume();
      resolve(res.statusCode);
    }).on('error', reject);
  });
const post = (url, body) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

test('the server: tracks by index id and by a media key the music uses, alternatives with the proposal first, picks clamped', { skip, timeout: 120000 }, async () => {
  const s = setup({ proposal: { version: 1, spots: [{ from: 2, to: 2, mood: 'calm, slow', candidates: [{ id: 'm3', in: 4 }, { id: 'gone' }] }] } });
  const logs = [];
  const r = await startStudio(s.ctx, { cutFile: s.cutFile, previewFile: s.previewFile, recording: () => false, log: (l) => logs.push(l) });
  try {
    // the music picks were seeded from the cut, with the media keys its music uses
    const seeded = readMusicPicks(s.config);
    assert.equal(seeded.cut, s.cutFile);
    assert.deepEqual(seeded.base, s.raw.music);
    assert.deepEqual(seeded.baseMedia, { 'music-quiet-hours': s.quiet });
    assert.equal(seeded.proposed.length, 1);

    // the page: the lane, the cut's cue with its track, the spot, no duck without a voice
    const html = await (await fetch(r.url)).text();
    assert.match(html, /id="mlane"/);
    assert.match(html, /no voice timing yet: nothing ducks/);
    assert.ok(!html.includes(r.token));
    const D = dataOf(html);
    assert.equal(D.music.speech, null);
    assert.deepEqual(D.music.cues[0].sound, { title: 'Quiet Hours', licence: 'Epidemic Sound subscription', bpm: 90, durSec: 8, src: 'cuetrack/music-quiet-hours' });
    assert.equal(D.music.cues[0].gain, -12);
    assert.equal(D.music.cues[0].to, 1);
    assert.equal(D.music.base[0].sound.src, 'cuetrack/music-quiet-hours');
    assert.deepEqual(D.music.spots, [{ n: 0, from: 2, to: 2, mood: 'calm, slow', ask: null, underVoice: false, candidates: 1 }]);
    assert.match(html, /class="mbar spot"/);

    // tracks: by index id, or by a key the cut's music uses; nothing else, no paths
    const t = await fetch(`${r.url}track/m2`);
    assert.equal(t.status, 200);
    assert.deepEqual(Buffer.from(await t.arrayBuffer()), fs.readFileSync(s.paper));
    const ct = await fetch(`${r.url}cuetrack/music-quiet-hours`);
    assert.equal(ct.status, 200);
    assert.deepEqual(Buffer.from(await ct.arrayBuffer()), fs.readFileSync(s.quiet));
    assert.equal((await fetch(`${r.url}track/nope`)).status, 404);
    assert.equal((await fetch(`${r.url}cuetrack/A`)).status, 404, 'a media key the music does not use');
    assert.equal((await fetch(`${r.url}cuetrack/nope`)).status, 404);
    for (const p of ['track/..%2F', 'track/..%2F..%2Fcut.json', 'track/../cut.json', 'cuetrack/..', 'track/m2%00']) assert.equal(await rawGet(r.port, `/${r.token}/${p}`), 404, p);
    const part = await fetch(`${r.url}track/m1`, { headers: { range: 'bytes=0-99' } });
    assert.equal(part.status, 206);

    // alternatives: the spot's candidates first (with the suggested in-point), then the library by shared words
    const alts = await (await fetch(`${r.url}music-alternatives?spot=0&id=m1`)).json();
    assert.deepEqual(alts.map((a) => a.id), ['m3', 'm2']);
    assert.equal(alts[0].proposed, true);
    assert.equal(alts[0].in, 4);
    assert.equal(alts[1].proposed, false);
    assert.deepEqual(Object.keys(alts[1]).sort(), ['bpm', 'durSec', 'genres', 'id', 'in', 'licence', 'moods', 'proposed', 'title']);
    // a cut cue searches by its own track's words; a search by words; a BPM range orders the shared ones
    assert.deepEqual((await (await fetch(`${r.url}music-alternatives?src=music-quiet-hours`)).json()).map((a) => a.id), ['m2']);
    assert.deepEqual((await (await fetch(`${r.url}music-alternatives?q=drums`)).json()).map((a) => a.id), ['m3']);
    assert.deepEqual((await (await fetch(`${r.url}music-alternatives?q=calm&bpm=110-130`)).json()).map((a) => a.id), ['m2', 'm1']);
    assert.equal((await fetch(`${r.url}music-alternatives?id=nope`)).status, 404);

    // picks: clamped, and the answer counts the changes
    const p = await post(`${r.url}music-picks`, { proposed: [{ src: 'music-quiet-hours', base: 0, from: 0, to: 99, in: -5, gain: 3, fadeIn: 20, fadeOut: -1, underVoice: 'yes' }, { id: 'm2', from: 2, to: 1, in: 50, gain: -70, fadeIn: 1, fadeOut: 2, underVoice: true }] });
    assert.equal(p.status, 200);
    const pj = await p.json();
    assert.deepEqual(pj, { ok: true, changes: 2 });
    const saved = readMusicPicks(s.config);
    assert.deepEqual(saved.proposed[0], { from: 1, to: 2, gain: 0, fadeIn: 10, fadeOut: 0, in: 0, underVoice: false, src: 'music-quiet-hours', base: 0 });
    assert.equal(saved.proposed[1].from, 2);
    assert.equal(saved.proposed[1].to, 2, 'to is never before from');
    assert.equal(saved.proposed[1].gain, -40);
    assert.equal(saved.proposed[1].underVoice, true);
    assert.ok(saved.proposed[1].in >= 0 && saved.proposed[1].in < 12, 'the in-point stays inside the track');
    assert.equal(saved.proposed[1].id, 'm2');
    assert.equal(saved.proposed[1].base, undefined);
    assert.deepEqual(saved.base, s.raw.music, 'the base stays the cut');
    // a sting keeps no end beat
    await post(`${r.url}music-picks`, { proposed: [{ src: 'music-quiet-hours', base: 0, from: 1, to: null, in: 0, gain: -12, fadeIn: 0.5, fadeOut: 1, underVoice: false }] });
    assert.equal('to' in readMusicPicks(s.config).proposed[0], false);
    // refused: an id not in the index, a key the music does not use, both or neither, not a list
    const before = fs.readFileSync(musicPicksPath(s.config), 'utf8');
    for (const bad of [[{ id: 'nope', from: 1 }], [{ src: 'A', from: 1 }], [{ src: 'music-quiet-hours', id: 'm2', from: 1 }], [{ from: 1 }], 'x']) {
      assert.equal((await post(`${r.url}music-picks`, { proposed: bad })).status, 400, JSON.stringify(bad));
    }
    assert.equal(fs.readFileSync(musicPicksPath(s.config), 'utf8'), before, 'a refused post writes nothing');
  } finally {
    await r.close();
  }
});

test('a music route that throws answers 500 and the studio keeps running', { skip, timeout: 120000 }, async () => {
  const s = setup();
  // a broken index entry (its ready file is not a path) makes the track route throw while it answers; the cut uses no
  // music, so nothing reads that entry before the request
  const index = JSON.parse(fs.readFileSync(path.join(s.mlib, 'index.json'), 'utf8'));
  index.entries.push({ ...index.entries[0], id: 'm4', ready: 42 });
  fs.writeFileSync(path.join(s.mlib, 'index.json'), JSON.stringify(index));
  const { music, ...noMusic } = s.raw;
  fs.writeFileSync(s.cutFile, `${JSON.stringify(noMusic, null, 2)}\n`);
  const r = await startStudio(s.ctx, { cutFile: s.cutFile, previewFile: s.previewFile, recording: () => false, log: () => {} });
  try {
    const bad = await fetch(`${r.url}track/m4`);
    assert.equal(bad.status, 500);
    assert.equal(typeof (await bad.json()).error, 'string');
    assert.equal((await fetch(`${r.url}track/m2`)).status, 200, 'the next request is answered');
  } finally {
    await r.close();
  }
});

test('a music record can not be starred into the sound house set through the studio', { skip, timeout: 120000 }, async () => {
  const s = setup();
  const lib = s.config.audio.sfx.library;
  const r = await startStudio(s.ctx, { cutFile: s.cutFile, previewFile: s.previewFile, recording: () => false, log: () => {} });
  try {
    for (const id of ['m1', 'm2']) {
      const h = await post(`${r.url}house`, { id, kind: 'reveal', on: true });
      assert.equal(h.status, 400, id);
      assert.match((await h.json()).error, /no such sound in the library/);
    }
    assert.equal(fs.existsSync(path.join(lib, 'house.json')), false, 'the house set is never written');
  } finally {
    await r.close();
  }
});

test('the music picks: kept for the same cut, moved aside when they hold changes for an older one', { skip, timeout: 120000 }, async () => {
  const s = setup();
  const r1 = await startStudio(s.ctx, { cutFile: s.cutFile, previewFile: s.previewFile, recording: () => false, log: () => {} });
  await post(`${r1.url}music-picks`, { proposed: [{ id: 'm2', from: 1, to: 2, in: 0, gain: -10, fadeIn: 0.5, fadeOut: 1, underVoice: false }] });
  await r1.close();
  const r2 = await startStudio(s.ctx, { cutFile: s.cutFile, previewFile: s.previewFile, recording: () => false, log: () => {} });
  await r2.close();
  assert.equal(readMusicPicks(s.config).proposed[0].id, 'm2', 'kept');
  // the cue is changed by hand in cut.json: the picks go aside with one line, and the studio starts from the cut
  fs.writeFileSync(s.cutFile, `${JSON.stringify({ ...s.raw, music: [{ ...s.raw.music[0], gain: -6 }] }, null, 2)}\n`);
  const logs = [];
  const r3 = await startStudio(s.ctx, { cutFile: s.cutFile, previewFile: s.previewFile, recording: () => false, log: (l) => logs.push(l) });
  await r3.close();
  const old = fs.readdirSync(path.join(s.out, 'audio')).filter((f) => /^music-picks\.old-\d{8}-\d{6}\.json$/.test(f));
  assert.equal(old.length, 1);
  assert.equal(JSON.parse(fs.readFileSync(path.join(s.out, 'audio', old[0]), 'utf8')).proposed[0].id, 'm2');
  assert.equal(logs.filter((l) => l.includes(old[0])).length, 1);
  assert.equal(readMusicPicks(s.config).proposed[0].gain, -6);
});

test('the studio start makes the copy with no library cues and no music', { skip, timeout: 120000 }, async () => {
  const s = setup();
  // a stamped preview, as yt build leaves it
  const built = path.join(s.out, 'preview', 'cut.mp4');
  fs.copyFileSync(s.previewFile, built);
  writeStamp(built, cutStampOf({ raw: s.raw, file: s.cutFile, root: s.dir }), { cut: s.cutFile, clock: PREVIEW_CLOCK });
  const calls = [];
  const makePreview = (ctx, opts) => {
    calls.push({ ctx, opts });
    fs.copyFileSync(s.previewFile, opts.out);
  };
  const logs = [];
  const r = await startStudio(s.ctx, { cutFile: s.cutFile, recording: () => false, makePreview, log: (l) => logs.push(l) });
  try {
    assert.equal(calls.length, 1);
    const { ctx, opts } = calls[0];
    assert.equal(opts.libraryCues, false);
    assert.equal(opts.musicBed, false);
    assert.equal(opts.out, path.join(s.out, 'preview', 'cut-nocues-nomusic.mp4'));
    assert.equal(ctx.file, s.cutFile);
    assert.ok(logs.includes('Making the preview without library cues or music...'));
    assert.equal((await fetch(`${r.url}preview.mp4`, { headers: { range: 'bytes=0-9' } })).status, 206);
    assert.equal(fs.existsSync(path.join(s.out, 'preview', 'cut-nocues.mp4')), false, 'the old name is not made');
  } finally {
    await r.close();
  }
});

test("a cut cue's own level outside the page's range is kept as it is, so it is not a change", { skip, timeout: 120000 }, async () => {
  const s = setup();
  fs.writeFileSync(s.cutFile, `${JSON.stringify({ ...s.raw, music: [{ ...s.raw.music[0], gain: -50, fadeOut: 20 }] }, null, 2)}\n`);
  const r = await startStudio(s.ctx, { cutFile: s.cutFile, previewFile: s.previewFile, recording: () => false, log: () => {} });
  try {
    const same = await post(`${r.url}music-picks`, { proposed: [{ src: 'music-quiet-hours', base: 0, from: 1, to: 1, in: 0, gain: -50, fadeIn: 0.5, fadeOut: 20, underVoice: false }] });
    assert.deepEqual(await same.json(), { ok: true, changes: 0 });
    // a new value is clamped as usual
    await post(`${r.url}music-picks`, { proposed: [{ src: 'music-quiet-hours', base: 0, from: 1, to: 1, in: 0, gain: -45, fadeIn: 0.5, fadeOut: 20, underVoice: false }] });
    assert.equal(readMusicPicks(s.config).proposed[0].gain, -40);
  } finally {
    await r.close();
  }
});

test('music picks that apply --write already put in the cut start fresh with no line and no old file', { skip, timeout: 120000 }, async () => {
  const s = setup();
  const r1 = await startStudio(s.ctx, { cutFile: s.cutFile, previewFile: s.previewFile, recording: () => false, log: () => {} });
  await post(`${r1.url}music-picks`, { proposed: [{ id: 'm2', from: 1, to: 2, in: 1.5, gain: -10, fadeIn: 0.5, fadeOut: 1, underVoice: true }] });
  await r1.close();
  // what apply --write makes of it: a new media key at the track's ready file, the cue in its place
  // the new key as a path relative to the cut's folder: read against that folder, never the working folder
  const raw2 = { ...s.raw, media: { ...s.raw.media, 'music-paper-lanterns': path.relative(s.dir, s.paper) }, music: [{ src: 'music-paper-lanterns', from: 1, to: 2, gain: -10, in: 1.5, underVoice: true }] };
  fs.writeFileSync(s.cutFile, `${JSON.stringify(raw2, null, 2)}\n`);
  const logs = [];
  const r2 = await startStudio(s.ctx, { cutFile: s.cutFile, previewFile: s.previewFile, recording: () => false, log: (l) => logs.push(l) });
  await r2.close();
  assert.deepEqual(logs, []);
  assert.deepEqual(fs.readdirSync(path.join(s.out, 'audio')).filter((f) => f.startsWith('music-picks.old')), []);
  assert.deepEqual(readMusicPicks(s.config).base, raw2.music);
});

test('dynamic music in the studio: the beats carry their tags, the page has the per-cue switch and plays the same envelope, and the diff names a switch change', async () => {
  const { studioBeats } = await import('../sfx-studio.mjs');
  const { diffMusic } = await import('../lib/music-picks.mjs');
  const beats = studioBeats({ fps: 30, beats: [{ durSec: 2, ownSound: true }, { durSec: 2, peak: 'reveal', shows: 'explain' }, { durSec: 2 }] });
  assert.deepEqual(beats.map((b) => [b.ownSound, b.peak, b.shows]), [[true, undefined, undefined], [undefined, 'reveal', 'explain'], [undefined, undefined, undefined]]);
  const html = studioPage(pageArgs({ music: { ...pageArgs().music, dynamic: MUSIC_DEFAULTS.dynamic } }));
  assert.match(html, /id="mdyn"/);
  assert.match(html, /musicEnvelope\(\{[^}]*dynamic:d,beats:d\?mbeats\(c\):\[\]\},flat\?\[\]:speechP,M\.duck,M\.dynamic\)/);
  assert.doesNotThrow(() => new vm.Script(scriptOf(html)));
  const base = [{ src: 'A', from: 1, to: 2 }];
  assert.deepEqual(diffMusic(base, [{ src: 'A', from: 1, to: 2, base: 0, dynamic: false }]), ['beats 1 to 2: dynamic off']);
  assert.deepEqual(diffMusic(base, [{ src: 'A', from: 1, to: 2, base: 0 }]), []);
  // a continued cue left alone is no change
  assert.deepEqual(diffMusic([{ src: 'A', from: 3, in: 'continue' }], [{ src: 'A', from: 3, in: 'continue', base: 0 }]), []);
});
