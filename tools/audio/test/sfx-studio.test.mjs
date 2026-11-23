// The sound studio: its time and level math, the page, the local server and the command. Every sound here is a TEST FIXTURE
// (sine tones made with ffmpeg in a temp folder), never a library sound; the library, cue folder and output are temp folders.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

import { cueSchedule, limitedGainDb, previewTimeOf, timelineTimeOf } from '../lib/sfx-studio-math.mjs';
import { studioPage } from '../lib/sfx-studio-page.mjs';
import { startStudio, studioBeats } from '../sfx-studio.mjs';
import { freesoundSearchUrl } from '../lib/sfx-inbox.mjs';
import { readPicks, picksPath, writePicks } from '../lib/sfx-picks.mjs';
import { limitCues, toPreviewTime } from '../lib/sfx.mjs';
import { timelineStarts } from '../../roughcut/lib/timeline.mjs';
import { cutStampOf } from '../../roughcut/lib/stamp.mjs';
import { ffFixture } from '../../core/test/ff-fixture.mjs';
import { loadConfig } from '../../core/lib/project.mjs';
import { preview } from '../../roughcut/preview.mjs';

const AUDIO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'audio.mjs');
const skip = spawnSync('ffmpeg', ['-version']).status !== 0 && 'no ffmpeg';
const RECORDING = 'OBS is recording; this measures sound with ffmpeg and would make the recording stutter. Run it after yt rec stop.';

test('previewTimeOf is toPreviewTime, and timelineTimeOf takes it back, on a 60 fps cut with odd-frame beats and speed', () => {
  // 61 frames each at 60 fps: the 30 fps preview rounds each edge to its own frame, so the two clocks differ by up to 1/60 s
  const cut = { fps: 60, beats: [{ durSec: 1.02 }, { durSec: 2.05, speed: 2 }, { durSec: 1.017 }, { durSec: 0.52, speed: 0.5 }] };
  const beats = studioBeats(cut);
  const tl = timelineStarts(cut).map((s) => s.start);
  const pv = beats.map((b) => b.pStart);
  assert.deepEqual(tl, [0, 61 / 60, 122 / 60, 183 / 60]);
  assert.deepEqual(pv, [0, 31 / 30, 61 / 30, 92 / 30]);
  pv.forEach((p, i) => assert.ok(Math.abs(p - tl[i]) <= 1 / 60 + 1e-9, `beat ${i + 1}`));
  for (let i = 0; i < 40; i++) {
    const t = i * 0.103;
    assert.equal(previewTimeOf(t, beats), toPreviewTime(t, tl, pv), `at ${t}`);
    // the way back is exact inside a beat and at most half a preview frame off where a beat's two lengths differ
    assert.ok(Math.abs(timelineTimeOf(previewTimeOf(t, beats), beats) - t) <= 1 / 60 + 1e-9, `back from ${t}`);
  }
  // a time early in a beat comes back exactly
  for (const s of tl) assert.ok(Math.abs(timelineTimeOf(previewTimeOf(s + 0.2, beats), beats) - (s + 0.2)) < 1e-9);
});

test('limitedGainDb turns a cue down to the ceiling the way limitCues does, and leaves it with no voice', () => {
  assert.deepEqual(limitedGainDb(-3, -6, -15), { gain: -12, turnedDownDb: 6 });
  assert.deepEqual(limitedGainDb(-3, -6, null), { gain: -6, turnedDownDb: 0 });
  assert.deepEqual(limitedGainDb(-20, -6, -15), { gain: -6, turnedDownDb: 0 });
  assert.deepEqual(limitedGainDb(null, -6, -15), { gain: -6, turnedDownDb: 0 }, 'an unknown peak is not guessed');
  // the same numbers through the build's own rule
  const { cues } = limitCues([{ file: 'a.wav', gain: -6, startSec: 1 }], { 'a.wav': -3.3 }, -15.25);
  assert.equal(limitedGainDb(-3.3, -6, -15.25).gain, cues[0].gain);
});

test('cueSchedule starts a cue on time, part way when the playhead is inside it, and not after it ended', () => {
  // a 1 s sound at preview 5 s, rate 1, 0.15 s tail
  assert.deepEqual(cueSchedule(5, 1, 1, 4, 0.15), { wait: 1, offset: 0, duration: 1, playSec: 1, fadeStart: 0.85, fadeSec: 0.15, startFactor: 1 });
  const mid = cueSchedule(5, 1, 1, 5.5, 0.15);
  assert.equal(mid.wait, 0);
  assert.ok(Math.abs(mid.offset - 0.5) < 1e-9);
  assert.ok(Math.abs(mid.playSec - 0.5) < 1e-9);
  // pitched up an octave: twice as fast, so half as long
  const fast = cueSchedule(5, 1, 2, 5.25, 0.1);
  assert.ok(Math.abs(fast.offset - 0.5) < 1e-9);
  assert.ok(Math.abs(fast.playSec - 0.25) < 1e-9);
  // inside the tail: the gain starts part way down the fade
  const tail = cueSchedule(5, 1, 1, 5.95, 0.1);
  assert.ok(Math.abs(tail.startFactor - 0.5) < 1e-9);
  assert.equal(cueSchedule(5, 1, 1, 6.2, 0.15), null);
});

const pageArgs = (o = {}) => ({
  title: 'Sound studio',
  cutName: 'Try <cut>',
  beats: [{ tlStart: 0, pStart: 0, tlLen: 10, pLen: 10 }, { tlStart: 10, pStart: 10, tlLen: 20, pLen: 10 }],
  total: 30,
  cues: [
    { at: 7.5, gain: -9, pitch: 0, file: 'tick.wav', base: 0, sound: { name: 'tick.wav', source: 'cue folder', licence: 'CC0 1.0', durSec: 0.3, peakDb: -3, region: null, src: 'cue/tick.wav' } },
    { at: 72.25, gain: -6, pitch: 2, id: 'c3', sound: { name: 'click3.wav', source: 'kenney', licence: 'CC0 1.0', durSec: 0.3, peakDb: -6, region: null, src: 'sound/c3' } },
    { at: 20, gain: -10, pitch: 0, file: 'boom.wav', meme: 'boom', base: 1, sound: { name: 'boom.wav', source: 'meme', licence: '', durSec: 1, peakDb: null, region: null, src: null } },
  ],
  base: [{ at: 7.5, gain: -9, pitch: 0, file: 'tick.wav' }, { at: 20, gain: -10, pitch: 0, file: 'boom.wav', meme: 'boom' }],
  changes: 1,
  voicePeak: -1.5,
  ceilingDb: -13.5,
  voiceAssumed: true,
  tailMs: 150,
  frameSec: 1 / 30,
  alternatives: 8,
  freesoundMaxSec: 6,
  ...o,
});

test('the page: a lane with one marker per cue at its timeline time, memes greyed, the math inline, relative links only', () => {
  const html = studioPage(pageArgs());
  assert.match(html, /^<!doctype html>/);
  assert.match(html, /id="lane"/);
  for (const t of ['0:07.5', '1:12.3', '0:20.0']) assert.match(html, new RegExp(`class="marker[^"]*"[^>]*data-at="[^"]*"[^>]*aria-label="[^"]*${t.replace('.', '\\.')}`), `marker at ${t}`);
  assert.equal((html.match(/class="marker/g) ?? []).length, 3);
  assert.match(html, /class="marker meme"[^>]*aria-disabled="true"/);
  assert.ok(html.includes(previewTimeOf.toString()), 'previewTimeOf is embedded from its source');
  // the save on close: Chromium refuses a beacon Blob that is not a CORS-safelisted type
  assert.match(html, /sendBeacon\('picks',new Blob\(\[body\(\)\],\{type:'text\/plain'\}\)\)/);
  assert.ok(!/new Blob\([^)]*application\/json/.test(html));
  assert.ok(html.includes(limitedGainDb.toString()));
  assert.ok(!html.includes('freesound.org/apiv2'));
  assert.ok(!/[0-9a-f]{32}/.test(html), 'no token in the page');
  assert.ok(!/(src|href)="\/|https?:\/\/127|localhost/.test(html), 'relative links only');
  assert.ok(!/<script[^>]*src=/.test(html) && !/<link[^>]*stylesheet/.test(html), 'no outside assets');
  assert.ok(!html.includes('<cut>'), 'names are escaped');
  assert.match(html, /prefers-color-scheme:\s*dark/);
  assert.match(html, /no voice yet: cues are held under -13\.5 dB, 12 dB under a voice brought to its usual peak of -1\.5 dB/);
  assert.match(html, /1 change not applied\. Run: yt audio sfx apply|1 changes not applied\. Run: yt audio sfx apply/);
  assert.ok(!html.includes('\u2014'), 'no em-dash');
  assert.ok(!/cl[a]ude/i.test(html));
  // with a voice the heading gives the ceiling instead, and no changes shows no status
  const voiced = studioPage(pageArgs({ voicePeak: -3, ceilingDb: -15, voiceAssumed: false, changes: 0 }));
  assert.ok(!voiced.includes('no voice yet'));
  assert.ok(!/changes? not applied/.test(voiced.replace(/<script[\s\S]*<\/script>/, '')));
});

const scriptOf = (html) => /<script>([\s\S]*)<\/script>/.exec(html)[1];
const dataOf = (html) => JSON.parse(/\nvar D=(.*);\n/.exec(html)[1]);

test('the page follows the video: one master gain at the video volume (0 when muted), no speed control, the speed held at 1', () => {
  const html = studioPage(pageArgs());
  assert.doesNotThrow(() => new vm.Script(scriptOf(html)), 'the inline script compiles');
  assert.match(html, /<video id="v"[^>]* controlsList="noplaybackrate"/);
  const js = scriptOf(html);
  // every cue goes through the master; only the master reaches the speakers
  assert.equal((js.match(/\.connect\(ac\.destination\)/g) ?? []).length, 1);
  assert.match(js, /master\.connect\(ac\.destination\)/);
  assert.match(js, /g\.connect\(masterOf\(\)\)/);
  assert.match(js, /master\.gain\.value=video\.muted\?0:video\.volume/);
  assert.match(js, /addEventListener\('volumechange',follow\)/);
  assert.match(js, /addEventListener\('ratechange',function\(\)\{if\(video\.playbackRate!==1\)video\.playbackRate=1;resync\(\)\}\)/);
});

test("the page can take a cue back to the cut's own sound", () => {
  const html = studioPage(pageArgs({ base: [{ at: 7.5, gain: -9, pitch: 0, file: 'tick.wav', sound: { name: 'tick.wav', source: 'cue folder', licence: 'CC0 1.0', durSec: 0.3, peakDb: -3, region: null, src: 'cue/tick.wav' } }, { at: 20, gain: -10, pitch: 0, file: 'boom.wav', meme: 'boom', sound: null }] }));
  assert.match(html, /<button type="button" id="orig"[^>]*>Back to the cut's sound<\/button>/);
  assert.equal(dataOf(html).base[0].sound.src, 'cue/tick.wav');
  const js = scriptOf(html);
  assert.match(js, /\$\('orig'\)\.addEventListener\('click'/);
});

// a temp video: cut.json (two placeholder beats, 30 s) with one cue-folder cue and one meme cue, a cue folder, and a library
// with two whole files and an index written by hand
function setup({ seed = null } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-studio-')));
  const out = path.join(dir, 'out');
  const lib = path.join(dir, 'lib');
  const cues = path.join(dir, 'cues');
  const downloads = path.join(dir, 'Downloads');
  for (const d of [out, cues, downloads, path.join(lib, 'inbox', 'kenney'), path.join(out, 'preview')]) fs.mkdirSync(d, { recursive: true });
  const sine = (f, hz, sec) => ffFixture(['-f', 'lavfi', '-i', `sine=frequency=${hz}:duration=${sec}`, f]);
  sine(path.join(cues, 'tick.wav'), 440, 0.3);
  sine(path.join(cues, 'other.wav'), 450, 0.3);
  sine(path.join(lib, 'inbox', 'kenney', 'click3.wav'), 500, 0.3);
  sine(path.join(lib, 'inbox', 'kenney', 'click4.wav'), 600, 0.4);
  const previewFile = path.join(out, 'preview', 'given.mp4');
  ffFixture(['-f', 'lavfi', '-i', 'color=c=0x202030:s=320x180:r=30:d=3', '-f', 'lavfi', '-i', 'sine=frequency=300:duration=3', '-shortest', '-pix_fmt', 'yuv420p', previewFile]);
  const e = (id, file, extra = {}) => ({ id, file, source: 'kenney', pack: 'pack', licence: 'CC0 1.0', licenceUrl: 'https://x/lic', pageUrl: `https://x/${id}`, proof: null, durSec: 0.3, peakDb: -6, words: ['click'], region: null, size: 1, mtimeMs: 1, ...extra });
  const index = { entries: [e('c3', 'kenney/click3.wav'), e('c4', 'kenney/click4.wav', { durSec: 0.4 })], notOffered: [] };
  fs.writeFileSync(path.join(lib, 'index.json'), JSON.stringify(index));
  const raw = {
    name: 'Studio try',
    fps: 30,
    width: 1920,
    height: 1080,
    beats: [{ scene: 'S1', label: 'A', placeholder: 10 }, { scene: 'S2', label: 'B', placeholder: 20 }],
    sfx: [{ at: '0:07.5', file: 'tick.wav', gain: -9 }, { at: 20, file: 'boom.wav', meme: 'boom', gain: -10 }],
  };
  const cutFile = path.join(dir, 'cut.json');
  fs.writeFileSync(cutFile, `${JSON.stringify(raw, null, 2)}\n`);
  const config = { paths: { output: out }, audio: { sfx: { dir: cues, library: lib, downloads } } };
  if (seed) writePicks(config, seed({ cutFile, raw, stamp: cutStampOf({ raw, file: cutFile, root: dir }) }));
  return { dir, out, lib, cues, downloads, cutFile, raw, config, index, previewFile, ctx: { root: dir, config } };
}

const rawGet = (port, p) =>
  new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: p }, (res) => {
      res.resume();
      resolve(res.statusCode);
    }).on('error', reject);
  });

const post = (url, body) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

test('the server: token, 127.0.0.1, ids not paths, sounds and preview, picks clamped, house, inbox refused while recording', { skip, timeout: 120000 }, async () => {
  const s = setup();
  // a third sound under a subscription licence; it shares no word with the others, so the rankings do not move
  fs.writeFileSync(path.join(s.lib, 'index.json'), JSON.stringify({ ...s.index, entries: [...s.index.entries, { ...s.index.entries[0], id: 'c5', file: 'kenney/click3.wav', licence: 'Pack subscription', words: ['zzz'] }] }));
  let recording = false;
  const logs = [];
  const r = await startStudio(s.ctx, { cutFile: s.cutFile, previewFile: s.previewFile, recording: () => recording, log: (l) => logs.push(l) });
  try {
    assert.match(r.url, /^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{32}\/$/);
    assert.equal(r.token.length, 32);
    const origin = new URL(r.url).origin;
    assert.equal((await fetch(`${origin}/`)).status, 404);
    assert.equal((await fetch(`${origin}/${'0'.repeat(32)}/`)).status, 404);
    const page = await fetch(r.url);
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-type'), /text\/html/);
    const html = await page.text();
    assert.match(html, /id="lane"/);
    assert.match(html, /no voice yet: cues are held under -13\.0 dB, 12 dB under a voice brought to its usual peak of -1\.0 dB/);
    assert.ok(!html.includes(r.token));

    // the picks file was seeded from the cut, every cue with its base index and a number time
    const seeded = readPicks(s.config);
    assert.equal(seeded.cut, s.cutFile);
    assert.equal(seeded.stamp, cutStampOf({ raw: s.raw, file: s.cutFile, root: s.dir }));
    assert.deepEqual(seeded.base, s.raw.sfx);
    assert.deepEqual(seeded.proposed, [{ at: 7.5, gain: -9, pitch: 0, file: 'tick.wav', base: 0 }, { at: 20, gain: -10, pitch: 0, file: 'boom.wav', meme: 'boom', base: 1 }]);
    assert.equal(seeded.version, 2);
    // the page knows each cut cue's own sound, to go back to it
    const D = dataOf(html);
    assert.equal(D.base[0].file, 'tick.wav');
    assert.equal(D.base[0].sound.src, 'cue/tick.wav');
    assert.equal(D.base[0].sound.name, 'tick.wav');
    assert.equal(D.base[1].sound, null, 'a meme is not edited here');

    // sounds by id, cue-folder files by a bare name the cut uses, nothing else
    assert.equal((await fetch(`${r.url}sound/nope`)).status, 404);
    assert.equal((await fetch(`${r.url}cue/..%2Fcut.json`)).status, 404);
    // dot segments sent as they are (fetch would tidy them away first)
    for (const raw of ['cue/../cut.json', 'cue/..', 'sound/c3/..', 'sound/..%2F..%2Fcut.json', 'cue/%2e%2e', 'cue/tick.wav%00']) assert.equal(await rawGet(r.port, `/${r.token}/${raw}`), 404, raw);
    assert.equal(await rawGet(r.port, `/${r.token}`), 302, 'the token without its slash goes to the page');
    assert.equal((await fetch(`${r.url}cue/other.wav`)).status, 404, 'a file the cut does not use');
    assert.equal((await fetch(`${r.url}cue/boom.wav`)).status, 404, 'a meme is already in the preview');
    assert.equal((await fetch(`${r.url}elsewhere`)).status, 404);
    const snd = await fetch(`${r.url}sound/c3`);
    assert.equal(snd.status, 200);
    assert.deepEqual(Buffer.from(await snd.arrayBuffer()), fs.readFileSync(path.join(s.lib, 'inbox', 'kenney', 'click3.wav')));
    const cue = await fetch(`${r.url}cue/tick.wav`);
    assert.equal(cue.status, 200);
    assert.deepEqual(Buffer.from(await cue.arrayBuffer()), fs.readFileSync(path.join(s.cues, 'tick.wav')));
    const part = await fetch(`${r.url}preview.mp4`, { headers: { range: 'bytes=0-99' } });
    assert.equal(part.status, 206);
    assert.equal((await part.arrayBuffer()).byteLength, 100);

    // alternatives by shared words; a cue-folder sound searches by its file name, which shares nothing here
    const alts = await (await fetch(`${r.url}alternatives?id=c3`)).json();
    assert.deepEqual(alts.map((a) => a.id), ['c4']);
    assert.deepEqual(Object.keys(alts[0]).sort(), ['durSec', 'house', 'id', 'licence', 'name', 'peakDb', 'region', 'source']);
    assert.equal(alts[0].name, 'click4.wav');
    assert.deepEqual(await (await fetch(`${r.url}alternatives?file=tick.wav`)).json(), []);
    assert.deepEqual((await (await fetch(`${r.url}alternatives?file=tick.wav&q=click`)).json()).map((a) => a.id), ['c3', 'c4']);

    // the house set
    const h = await post(`${r.url}house`, { id: 'c4', on: true });
    assert.equal(h.status, 200);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(s.lib, 'house.json'), 'utf8')), { version: 2, sounds: [{ id: 'c4', kind: null }] });
    // a starred pair with a kind survives another star, and a subscription sound is refused
    fs.writeFileSync(path.join(s.lib, 'house.json'), JSON.stringify({ version: 2, sounds: [{ id: 'c4', kind: 'tap' }] }));
    assert.equal((await post(`${r.url}house`, { id: 'c3', on: true })).status, 200);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(s.lib, 'house.json'), 'utf8')).sounds, [{ id: 'c4', kind: 'tap' }, { id: 'c3', kind: null }]);
    await post(`${r.url}house`, { id: 'c3', on: false });
    const sub = await post(`${r.url}house`, { id: 'c5', kind: 'swish', on: true });
    assert.equal(sub.status, 400);
    assert.equal((await sub.json()).error, 'subscription sounds never go in the house set');
    fs.writeFileSync(path.join(s.lib, 'house.json'), JSON.stringify(['c4']));
    assert.equal((await (await fetch(`${r.url}alternatives?id=c3`)).json())[0].house, true);
    assert.equal((await post(`${r.url}house`, { id: '../x', on: true })).status, 400);

    // picks: clamped, memes kept as they are, the change count from the server
    const p = await post(`${r.url}picks`, { proposed: [{ at: -3, gain: 4, pitch: 30, file: 'tick.wav', base: 0 }, { at: 99, gain: -70, pitch: -1, id: 'c4' }] });
    assert.equal(p.status, 200);
    const pj = await p.json();
    assert.equal(pj.ok, true);
    assert.equal(pj.changes, 2);
    const saved = readPicks(s.config).proposed;
    assert.deepEqual(saved[0], { at: 0, gain: 0, pitch: 12, file: 'tick.wav', base: 0 });
    assert.deepEqual(saved[1], { at: 30, gain: -60, pitch: -1, id: 'c4' });
    assert.deepEqual(saved[2], { at: 20, gain: -10, pitch: 0, file: 'boom.wav', meme: 'boom', base: 1 }, 'the meme cue comes back unchanged');
    assert.equal(readPicks(s.config).version, 2, 'every save carries the version');
    // refused: an id not in the index, a cue-folder file the cut does not use, not JSON
    assert.equal((await post(`${r.url}picks`, { proposed: [{ at: 1, gain: -6, pitch: 0, id: 'nope' }] })).status, 400);
    assert.equal((await post(`${r.url}picks`, { proposed: [{ at: 1, gain: -6, pitch: 0, file: '../cut.json' }] })).status, 400);
    assert.equal((await fetch(`${r.url}picks`, { method: 'POST', body: 'nope' })).status, 400);
    assert.equal(readPicks(s.config).proposed.length, 3, 'a refused post writes nothing');

    // the Freesound link, and Check Downloads while OBS records
    const fsq = await (await fetch(`${r.url}freesound?q=soft%20click`)).json();
    assert.equal(fsq.url, freesoundSearchUrl('soft click', 6));
    recording = true;
    const ib = await post(`${r.url}inbox`, {});
    assert.equal(ib.status, 409);
    assert.equal((await ib.json()).error, RECORDING);
  } finally {
    await r.close();
  }
});

const oldFiles = (config) => fs.readdirSync(path.dirname(picksPath(config))).filter((f) => /^sfx-picks\.old/.test(f)).sort();

test('seeding: picks for this cut are kept; a hand-edited cue list moves them aside to a dated old file, never over another', { skip, timeout: 120000 }, async () => {
  const kept = setup({ seed: ({ cutFile, raw, stamp }) => ({ cut: cutFile, stamp, base: raw.sfx, proposed: [{ at: 8, gain: -12, pitch: 0, id: 'c3', base: 0 }], updated: 'x' }) });
  const r1 = await startStudio(kept.ctx, { cutFile: kept.cutFile, previewFile: kept.previewFile, recording: () => false, log: () => {} });
  await r1.close();
  assert.deepEqual(readPicks(kept.config).proposed, [{ at: 8, gain: -12, pitch: 0, id: 'c3', base: 0 }]);

  const moved = setup({ seed: ({ cutFile, raw, stamp }) => ({ cut: cutFile, stamp, base: [{ at: 1, file: 'tick.wav' }], proposed: [{ at: 8, gain: -12, pitch: 0, id: 'c3', base: 0 }], updated: 'x' }) });
  const logs = [];
  const r2 = await startStudio(moved.ctx, { cutFile: moved.cutFile, previewFile: moved.previewFile, recording: () => false, log: (l) => logs.push(l) });
  await r2.close();
  const [first, ...more] = oldFiles(moved.config);
  assert.match(first, /^sfx-picks\.old-\d{8}-\d{6}\.json$/);
  assert.deepEqual(more, []);
  assert.equal(JSON.parse(fs.readFileSync(path.join(moved.out, 'audio', first), 'utf8')).proposed[0].id, 'c3');
  assert.deepEqual(readPicks(moved.config).base, moved.raw.sfx);
  assert.equal(logs.filter((l) => l.includes(first)).length, 1, 'the line names the file');
  // a second move-aside, in the same second, keeps both
  const stamp = cutStampOf({ raw: moved.raw, file: moved.cutFile, root: moved.dir });
  writePicks(moved.config, { cut: moved.cutFile, stamp, base: [{ at: 2, file: 'tick.wav' }], proposed: [{ at: 9, gain: -12, pitch: 0, id: 'c4', base: 0 }], updated: 'y' });
  const logs2 = [];
  const r4 = await startStudio(moved.ctx, { cutFile: moved.cutFile, previewFile: moved.previewFile, recording: () => false, log: (l) => logs2.push(l) });
  await r4.close();
  const both = oldFiles(moved.config);
  assert.equal(both.length, 2);
  assert.deepEqual(both.map((f) => JSON.parse(fs.readFileSync(path.join(moved.out, 'audio', f), 'utf8')).proposed[0].id).sort(), ['c3', 'c4']);
  const second = both.find((f) => f !== first);
  assert.equal(logs2.filter((l) => l.includes(second)).length, 1);

  // picks that apply --write already put in the cut (same order, times and levels; an id became a file name) start fresh quietly
  const applied = setup({
    seed: ({ cutFile, raw, stamp }) => ({ cut: cutFile, stamp, base: [{ at: 1, file: 'gone.wav' }, raw.sfx[1]], proposed: [{ at: 7.5, gain: -9, pitch: 0, id: 'c3', base: 0 }, { at: 20, gain: -10, pitch: 0, file: 'boom.wav', meme: 'boom', base: 1 }], updated: 'x' }),
  });
  const quiet = [];
  const r3 = await startStudio(applied.ctx, { cutFile: applied.cutFile, previewFile: applied.previewFile, recording: () => false, log: (l) => quiet.push(l) });
  await r3.close();
  assert.deepEqual(quiet, []);
  assert.deepEqual(oldFiles(applied.config), []);
  assert.deepEqual(readPicks(applied.config).base, applied.raw.sfx);
});

test('seeding: a swap not applied yet is carried over when a beat changes, even though times and levels match the cut', { skip, timeout: 120000 }, async () => {
  // the owner swapped one sound only, closed the studio, then edited a beat (the cues untouched) and opened it again
  const s = setup({ seed: ({ cutFile, raw, stamp }) => ({ version: 2, cut: cutFile, stamp, base: raw.sfx, proposed: [{ at: 7.5, gain: -9, pitch: 0, id: 'c3', base: 0 }, { at: 20, gain: -10, pitch: 0, file: 'boom.wav', meme: 'boom', base: 1 }], updated: 'x' }) });
  const raw2 = { ...s.raw, beats: [s.raw.beats[0], { ...s.raw.beats[1], placeholder: 21 }] };
  fs.writeFileSync(s.cutFile, `${JSON.stringify(raw2, null, 2)}\n`);
  const logs = [];
  const r = await startStudio(s.ctx, { cutFile: s.cutFile, previewFile: s.previewFile, recording: () => false, log: (l) => logs.push(l) });
  await r.close();
  // the picks stay (nothing the owner picked is dropped); the file has no record of the old beat times, so each pick gets a line
  assert.deepEqual(oldFiles(s.config), []);
  assert.equal(readPicks(s.config).proposed[0].id, 'c3');
  assert.equal(readPicks(s.config).proposed.length, 2);
  assert.equal(logs.length, 2);
  assert.match(logs[0], /not confirmed/);
  assert.deepEqual(readPicks(s.config).beatStarts, [0, 10]);

  // the same swap after apply --write put it in the cut (the file at that cue changed) starts fresh quietly
  const t = setup({ seed: ({ cutFile, raw, stamp }) => ({ version: 2, cut: cutFile, stamp, base: raw.sfx, proposed: [{ at: 7.5, gain: -9, pitch: 0, id: 'c3', base: 0 }, { at: 20, gain: -10, pitch: 0, file: 'boom.wav', meme: 'boom', base: 1 }], updated: 'x' }) });
  fs.copyFileSync(path.join(t.cues, 'tick.wav'), path.join(t.cues, 'kenney-pack-click3.wav'));
  const raw3 = { ...t.raw, sfx: [{ ...t.raw.sfx[0], file: 'kenney-pack-click3.wav' }, t.raw.sfx[1]] };
  fs.writeFileSync(t.cutFile, `${JSON.stringify(raw3, null, 2)}\n`);
  const quiet = [];
  const r2 = await startStudio(t.ctx, { cutFile: t.cutFile, previewFile: t.previewFile, recording: () => false, log: (l) => quiet.push(l) });
  await r2.close();
  assert.deepEqual(quiet, []);
  assert.deepEqual(oldFiles(t.config), []);
});

test('seeding: kept picks from a file with no version are written back as version 2 with each cue tied to its cut cue', { skip, timeout: 120000 }, async () => {
  const s = setup({ seed: ({ cutFile, raw, stamp }) => ({ cut: cutFile, stamp, base: raw.sfx, proposed: [{ at: 8, gain: -12, pitch: 0, id: 'c3' }, { at: 20, gain: -10, pitch: 0, file: 'boom.wav', meme: 'boom' }], updated: 'x' }) });
  const r = await startStudio(s.ctx, { cutFile: s.cutFile, previewFile: s.previewFile, recording: () => false, log: () => {} });
  await r.close();
  const p = readPicks(s.config);
  assert.equal(p.version, 2);
  assert.deepEqual(p.proposed, [{ at: 8, gain: -12, pitch: 0, id: 'c3', base: 0 }, { at: 20, gain: -10, pitch: 0, file: 'boom.wav', meme: 'boom', base: 1 }]);
});

test('the cue-free preview (no library cues, no music): made from the cached parts with a cue file missing; a missing, stale or uncached preview says to run yt build', { skip, timeout: 180000 }, async () => {
  const s = setup();
  const clip = path.join(s.dir, 'clip.mp4');
  ffFixture(['-f', 'lavfi', '-i', 'color=c=0x202030:s=320x180:r=30:d=8', '-f', 'lavfi', '-i', 'sine=frequency=300:duration=8', '-shortest', '-pix_fmt', 'yuv420p', '-c:a', 'aac', clip]);
  const raw = {
    name: 'Clip try', fps: 30, width: 320, height: 180, media: { A: clip },
    beats: [{ scene: 'S1', label: 'One', src: 'A', in: 0, dur: 3 }, { scene: 'S2', label: 'Two', src: 'A', in: 3, dur: 4, speed: 2 }],
    sfx: [{ at: '0:01.5', file: 'tick.wav', gain: -9 }],
  };
  fs.writeFileSync(s.cutFile, `${JSON.stringify(raw, null, 2)}\n`);
  fs.writeFileSync(path.join(s.dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, paths: { output: s.out }, audio: { sfx: { dir: s.cues, library: s.lib, downloads: s.downloads } } }));
  const ctx = { root: s.dir, config: loadConfig(s.dir).config };
  const opts = { cutFile: s.cutFile, recording: () => false, log: () => {} };
  const partFiles = () => fs.readdirSync(path.join(s.out, 'preview', 'parts')).filter((f) => /^[0-9a-f]{16}\.mov$/.test(f));

  await assert.rejects(startStudio(ctx, opts), /there is no preview of this cut yet: run yt build first/);

  // the preview yt build makes, then the cue's file goes missing from the cue folder
  preview({ root: s.dir, config: ctx.config, file: s.cutFile, raw }, { recording: () => false });
  fs.rmSync(path.join(s.cues, 'tick.wav'));
  const logs = [];
  const r = await startStudio(ctx, { ...opts, log: (l) => logs.push(l) });
  try {
    assert.ok(logs.includes('Making the preview without library cues or music...'), logs.join('\n'));
    assert.ok(fs.existsSync(path.join(s.out, 'preview', 'cut-nocues-nomusic.mp4')));
    assert.ok(!fs.existsSync(path.join(s.out, 'preview', 'cut-nocues.mp4')), 'the old name is no longer made');
    assert.equal((await fetch(`${r.url}preview.mp4`, { headers: { range: 'bytes=0-9' } })).status, 206);
    assert.equal((await fetch(r.url)).status, 200);
    assert.equal((await fetch(`${r.url}cue/tick.wav`)).status, 404);
  } finally {
    await r.close();
  }

  // the cached parts are gone: refused, and nothing is rendered again
  for (const f of partFiles()) fs.rmSync(path.join(s.out, 'preview', 'parts', f));
  await assert.rejects(startStudio(ctx, opts), /the preview's cached parts are missing or old: run yt build first/);
  assert.deepEqual(partFiles(), []);

  // the cut changed since the preview was made
  fs.writeFileSync(s.cutFile, JSON.stringify({ ...raw, beats: [raw.beats[0], { ...raw.beats[1], dur: 3 }] }));
  await assert.rejects(startStudio(ctx, opts), /different cut list.*yt build first/);
});

test('the studio needs an index, refuses to start while recording, and stops when idle', { skip, timeout: 120000 }, async () => {
  const s = setup();
  await assert.rejects(startStudio(s.ctx, { cutFile: s.cutFile, previewFile: s.previewFile, recording: () => true, log: () => {} }), /OBS is recording/);
  fs.rmSync(path.join(s.lib, 'index.json'));
  await assert.rejects(startStudio(s.ctx, { cutFile: s.cutFile, previewFile: s.previewFile, recording: () => false, log: () => {} }), /no index yet: run yt audio sfx index/);
  ffFixture(['-f', 'lavfi', '-i', 'sine=frequency=500:duration=0.3', path.join(s.lib, 'inbox', 'kenney', 'click3.wav')]);
  fs.writeFileSync(path.join(s.lib, 'index.json'), JSON.stringify(s.index));
  const r = await startStudio(s.ctx, { cutFile: s.cutFile, previewFile: s.previewFile, recording: () => false, idleMinutes: 0.002, log: () => {} });
  assert.equal((await fetch(r.url)).status, 200);
  await r.closed;
  await assert.rejects(fetch(r.url));
  await r.close();
});

test('yt audio sfx studio refuses while OBS records', () => {
  const s = setup();
  fs.writeFileSync(path.join(s.dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, paths: { output: s.out }, audio: { sfx: { dir: s.cues, library: s.lib } } }));
  fs.mkdirSync(path.join(s.out, 'state'), { recursive: true });
  fs.writeFileSync(path.join(s.out, 'state', 'recording.json'), '{}');
  const r = spawnSync('node', [AUDIO, 'sfx', 'studio'], { cwd: s.dir, encoding: 'utf8', timeout: 30000, env: { ...process.env, YT_PROJECT: '' } });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /OBS is recording; this measures sound with ffmpeg/);
  assert.equal(fs.existsSync(picksPath({ paths: { output: s.out } })), false);
});

test('minuteBudget: cues per minute against the caps, memes and waived cues apart, the same counts as minuteCounts', async () => {
  const { minuteBudget } = await import('../lib/sfx-studio-math.mjs');
  const { minuteCounts, BUDGET_DEFAULTS } = await import('../lib/sfx-budget.mjs');
  const cues = [
    ...Array.from({ length: 7 }, (_, i) => ({ at: 2 + i * 8, file: `a${i}.wav`, moment: 'm' })),
    { at: 30, file: 'boom.wav', meme: 'boom' },
    { at: 40, file: 'x.wav', moment: 'm', qa: { allow: ['sound-budget'], why: 'the hook' } },
    { at: 70, file: 'b.wav', moment: 'm' },
  ];
  const r = minuteBudget(cues, 150, BUDGET_DEFAULTS);
  assert.equal(r.effects, 8);
  assert.equal(r.allowed, 10);
  assert.deepEqual(r.minutes, [
    { minute: 0, effects: 7, cap: 6, over: true },
    { minute: 1, effects: 1, cap: 8, over: false },
    { minute: 2, effects: 0, cap: 8, over: false },
  ]);
  assert.deepEqual(r.minutes.map((m) => m.effects), minuteCounts(cues, { totalSec: 150 }).map((m) => m.effects));
});

test('the sound plan in the studio: proposed cues with their moments, candidates first, moment and role kept through a save', { skip, timeout: 120000 }, async () => {
  const s = setup();
  // the cut's own cue already says its moment; the proposal adds two and has one that does not fit
  const raw = { ...s.raw, sfx: [{ at: '0:07.5', file: 'tick.wav', gain: -9, moment: 'the timer rings', role: 'reveal', qa: { allow: ['sound-budget'], why: 'the hook' } }, s.raw.sfx[1]] };
  fs.writeFileSync(s.cutFile, `${JSON.stringify(raw, null, 2)}\n`);
  fs.mkdirSync(path.join(s.out, 'audio'), { recursive: true });
  fs.writeFileSync(path.join(s.out, 'audio', 'sfx-proposal.json'), JSON.stringify({ cues: [
    { at: 12.25, beat: 2, moment: 'the lid falls off', role: 'fail', candidates: [{ id: 'c4' }, { id: 'gone' }] },
    { at: 99, beat: 2, moment: 'after the end', candidates: [{ id: 'c3' }] },
    { at: 3, beat: 1, moment: '', candidates: [] },
    { at: 25, beat: 2, moment: 'the card flips', role: 'swish', candidates: [] },
  ] }));
  const logs = [];
  const r = await startStudio(s.ctx, { cutFile: s.cutFile, previewFile: s.previewFile, recording: () => false, log: (l) => logs.push(l) });
  try {
    const D = dataOf(await (await fetch(r.url)).text());
    assert.deepEqual(D.proposal, [
      { n: 0, at: 12.25, beat: 2, moment: 'the lid falls off', role: 'fail', candidates: 1 },
      { n: 3, at: 25, beat: 2, moment: 'the card flips', role: 'swish', candidates: 0 },
    ]);
    assert.deepEqual(D.budget, { avgPerMin: 4, maxInAnyMin: 8, maxFirstMin: 6 });
    assert.ok(logs.some((l) => /2 proposed cues? left out/.test(l)), logs.join('\n'));
    // the plan carries no cut stamp, so the studio says it may be old
    assert.ok(logs.some((l) => /the sound plan has no cut stamp/.test(l)), logs.join('\n'));
    // the seed carries the cut cue's moment, role and waiver
    assert.deepEqual(readPicks(s.config).proposed[0], { at: 7.5, gain: -9, pitch: 0, file: 'tick.wav', moment: 'the timer rings', role: 'reveal', qa: { allow: ['sound-budget'], why: 'the hook' }, base: 0 });
    // a proposed cue's candidates come first, marked, then the library by its role and shared words
    const alts = await (await fetch(`${r.url}alternatives?proposal=0`)).json();
    assert.equal(alts[0].id, 'c4');
    assert.equal(alts[0].proposed, true);
    assert.ok(alts.slice(1).every((a) => a.proposed === false));
    assert.equal((await fetch(`${r.url}alternatives?proposal=7`)).status, 404);
    // a save keeps moment, role, qa and the proposal it came from; junk is cleaned
    const p = await post(`${r.url}picks`, { proposed: [
      { at: 7.5, gain: -9, pitch: 0, file: 'tick.wav', base: 0, moment: 'the timer rings', role: 'reveal', qa: { allow: ['sound-budget'], why: 'the hook' } },
      { at: 12.25, gain: -6, pitch: 0, id: 'c4', moment: '  the lid falls off  ', role: 'fail', proposal: 0 },
      { at: 14, gain: -6, pitch: 0, id: 'c3', moment: 'x'.repeat(300), role: 7, proposal: 'nope', qa: 'bad' },
    ] });
    assert.equal(p.status, 200);
    const saved = readPicks(s.config).proposed;
    assert.deepEqual(saved[1], { at: 12.25, gain: -6, pitch: 0, id: 'c4', moment: 'the lid falls off', role: 'fail', proposal: 0 });
    assert.deepEqual(saved[2], { at: 14, gain: -6, pitch: 0, id: 'c3', moment: 'x'.repeat(120) });
    assert.deepEqual(saved[0].qa, { allow: ['sound-budget'], why: 'the hook' });
  } finally {
    await r.close();
  }
});

test('the page shows the sound plan: a dashed mark per open proposed cue, the moment field, the budget strip, the script compiles', () => {
  const proposal = [{ n: 0, at: 12.25, beat: 2, moment: 'the lid <falls> off', role: 'fail', candidates: 2 }, { n: 1, at: 25, beat: 2, moment: 'the card flips', role: null, candidates: 0 }];
  const args = pageArgs();
  // the second proposed cue already has a cue made from it, so only the first is open
  args.cues = [...args.cues, { at: 25, gain: -6, pitch: 0, id: 'c4', moment: 'the card flips', proposal: 1, sound: { name: 'click4.wav', source: 'kenney', licence: 'CC0 1.0', durSec: 0.4, peakDb: -6, region: null, src: 'sound/c4' } }];
  const html = studioPage({ ...args, proposal, budget: { avgPerMin: 4, maxInAnyMin: 8, maxFirstMin: 6 } });
  assert.equal((html.match(/class="marker proposed"/g) ?? []).length, 1);
  assert.match(html, /class="marker proposed" data-p="0"[^>]*aria-label="Proposed cue 0:12\.3: the lid &lt;falls&gt; off \(fail\), 2 candidates"/);
  assert.match(html, /<input id="moment" maxlength="120"/);
  assert.match(html, /<div id="budget"/);
  assert.match(html, /proposed by the sound plan/);
  const D = dataOf(html);
  assert.deepEqual(D.proposal, proposal);
  assert.deepEqual(D.budget, { avgPerMin: 4, maxInAnyMin: 8, maxFirstMin: 6 });
  const js = scriptOf(html);
  assert.doesNotThrow(() => new vm.Script(js));
  assert.ok(js.includes('function minuteBudget('), 'minuteBudget is embedded from its source');
  assert.match(js, /Write the story moment this cue marks first/);
  assert.match(js, /if\(c\.moment\)o\.moment=c\.moment;/);
  assert.match(js, /if\(c\.proposal!==undefined\)o\.proposal=c\.proposal;/);
  assert.ok(!html.includes('—'));
});

test('seeding: picks follow a changed cut; a beat that moved takes its picks along and they are flagged', { skip, timeout: 120000 }, async () => {
  const s = setup({ seed: ({ cutFile, raw, stamp }) => ({ version: 2, cut: cutFile, stamp, base: raw.sfx, beatStarts: [0, 10], proposed: [{ at: 5, gain: -9, pitch: 0, id: 'c3', base: 0 }, { at: 15, gain: -10, pitch: 0, id: 'c4', base: 1 }], updated: 'x' }) });
  // beat 1 grows by 2 s: beat 2 and its pick move, beat 1 and its pick do not
  const raw2 = { ...s.raw, beats: [{ ...s.raw.beats[0], placeholder: 12 }, s.raw.beats[1]] };
  fs.writeFileSync(s.cutFile, `${JSON.stringify(raw2, null, 2)}\n`);
  const logs = [];
  const r = await startStudio(s.ctx, { cutFile: s.cutFile, previewFile: s.previewFile, recording: () => false, log: (l) => logs.push(l) });
  await r.close();
  assert.deepEqual(oldFiles(s.config), []);
  const got = readPicks(s.config);
  assert.deepEqual(got.proposed.map((c) => [c.id, c.at]), [['c3', 5], ['c4', 17]]);
  assert.deepEqual(got.beatStarts, [0, 12]);
  assert.equal(logs.length, 1);
  assert.match(logs[0], /beat 2/);
  assert.match(logs[0], /confirm/);
});
