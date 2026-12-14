// Picks, apply and apply --write, over temp folders only: the cue folder, SOURCES.md and the library are all inside one temp dir.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { applyPicks, diffPicks, fmtAt, promoteName, readPicks, writePicks } from '../lib/sfx-picks.mjs';
import { parseSources } from '../sfx.mjs';
import { readCut } from '../../roughcut/lib/cut.mjs';
import { cutStampOf } from '../../roughcut/lib/stamp.mjs';

const AUDIO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'audio.mjs');

const entry = (o = {}) => ({ id: 'e1', file: "Sonniss/Pack, One/Door Slam's Big.wav", source: 'sonniss', pack: 'Pack, One', licence: 'Royalty free', licenceUrl: 'https://x/l', pageUrl: 'https://x/p', region: null, ...o });

test('promoteName gives a safe lower case name, -take for a region, and -2 for a taken one', () => {
  const n = promoteName(entry());
  assert.match(n, /^[a-z0-9.-]+$/);
  assert.equal(n, 'sonniss-pack-one-door-slam-s-big.wav');
  assert.equal(promoteName(entry({ file: 'a/b.ogg', region: { start: 1, end: 2 }, take: 2 })), 'sonniss-pack-one-b-take2.wav');
  assert.equal(promoteName(entry(), new Set([n])), 'sonniss-pack-one-door-slam-s-big-2.wav');
  assert.equal(promoteName(entry(), new Set([n, 'sonniss-pack-one-door-slam-s-big-2.wav'])), 'sonniss-pack-one-door-slam-s-big-3.wav');
  const long = promoteName(entry({ file: `x/${'a'.repeat(200)}.mp3` }));
  assert.ok(long.length <= 84);
  assert.match(long, /\.mp3$/);
});

test('promoteName does not repeat the source: a pack named like it, or a stem that starts with it, is not written twice', () => {
  const mixkit = (file, pack) => entry({ file, source: 'mixkit', pack });
  assert.equal(promoteName(mixkit('mixkit/mixkit-pop-2358.wav', 'mixkit')), 'mixkit-pop-2358.wav');
  assert.equal(promoteName(mixkit('mixkit/pop-2358.wav', 'Mixkit')), 'mixkit-pop-2358.wav', 'pack equals source after the name is made safe');
  assert.equal(promoteName(mixkit('mixkit/mixkit-pop-2358.wav', 'ui')), 'mixkit-ui-pop-2358.wav');
  assert.equal(promoteName(mixkit('mixkit/Mixkit_Pop.wav', 'ui')), 'mixkit-ui-pop.wav');
  assert.equal(promoteName(mixkit('mixkit/mixkitpop.wav', 'ui')), 'mixkit-ui-mixkitpop.wav', 'only a whole leading part is dropped');
  assert.equal(promoteName(mixkit('mixkit/mixkit-pop.wav', 'mixkit'), new Set(['mixkit-pop.wav'])), 'mixkit-pop-2.wav');
  assert.equal(promoteName(entry({ file: 'k/click3.ogg', source: 'kenney', pack: 'ui' })), 'kenney-ui-click3.ogg', 'other names keep every part');
});

test('fmtAt writes the form the docs use', () => {
  assert.equal(fmtAt(7.5), '0:07.5');
  assert.equal(fmtAt(31), '0:31');
  assert.equal(fmtAt(72.125), '1:12.125');
  assert.equal(fmtAt(0), '0:00');
});

test('diffPicks gives changed, added and removed lines in timeline time', () => {
  const base = [{ at: '0:07.5', file: 'tick_001.ogg', gain: -9 }, { at: 123.4, file: 'gone.wav' }];
  const lines = diffPicks(base, [{ at: 7.5, file: 'kenney-ui-audio-click3.ogg', gain: -12, pitch: 0 }], { entryOf: () => null });
  assert.deepEqual(lines, ['0:07.5 tick_001.ogg to kenney-ui-audio-click3.ogg, gain -9 to -12 dB', '2:03.4 removed: gone.wav']);
  const more = diffPicks([{ at: 1, file: 'a.wav' }], [{ at: 1, file: 'a.wav' }, { at: 72, file: 'new.wav', gain: -6, pitch: 0 }]);
  assert.deepEqual(more, ['1:12.0 added: new.wav']);
});

test('diffPicks with version 2 matches by base only: removing every cut cue and adding one is one add and the removals', () => {
  const base = [{ at: 1, file: 'a.wav' }, { at: 5, file: 'b.wav' }];
  const added = [{ at: 1, gain: -6, pitch: 0, file: 'c.wav' }];
  assert.deepEqual(diffPicks(base, added, { version: 2 }), ['0:01.0 added: c.wav', '0:01.0 removed: a.wav', '0:05.0 removed: b.wav']);
  // a picks file with no version still matches by position when no cue names its base
  assert.deepEqual(diffPicks(base, added), ['0:01.0 a.wav to c.wav', '0:05.0 removed: b.wav']);
  // with base refs, version 2 is the same as before
  assert.deepEqual(diffPicks(base, [{ at: 5, gain: -6, pitch: 0, file: 'b.wav', base: 1 }], { version: 2 }), ['0:01.0 removed: a.wav']);
});

test('picks are written atomically and read back', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-picks-'));
  const config = { paths: { output: dir } };
  assert.equal(readPicks(config), null);
  writePicks(config, { cut: '/x', proposed: [] });
  assert.deepEqual(readPicks(config), { cut: '/x', proposed: [] });
  assert.equal(fs.existsSync(path.join(dir, 'audio', 'sfx-picks.json.part')), false);
});

// a temp video: cut.json (two placeholder beats, 30 s), a cue folder with one file, SOURCES.md, a library with two whole files and two regions
function setup() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-apply-')));
  const out = path.join(dir, 'out');
  const lib = path.join(dir, 'lib');
  const cues = path.join(dir, 'cues');
  fs.mkdirSync(out, { recursive: true });
  fs.mkdirSync(cues);
  fs.mkdirSync(path.join(lib, 'inbox', 'kenney'), { recursive: true });
  fs.mkdirSync(path.join(lib, 'inbox', 'sonniss'), { recursive: true });
  const sine = (f, hz, sec) => spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `sine=frequency=${hz}:duration=${sec}`, f]);
  sine(path.join(cues, 'tick.wav'), 440, 0.3);
  sine(path.join(lib, 'inbox', 'kenney', 'click3.wav'), 500, 0.3);
  sine(path.join(lib, 'inbox', 'kenney', 'click4.wav'), 600, 0.3);
  sine(path.join(lib, 'inbox', 'sonniss', 'long.wav'), 700, 2);
  const sources = path.join(dir, 'SOURCES.md');
  fs.writeFileSync(sources, '# Sources\n\n## In the library\n\n- tick.wav | https://x/t | CC0 1.0 | 2026-01-01\n\n## To fetch\n\n- later\n');
  const e = (id, file, source, extra = {}) => ({ id, file, source, pack: 'pack', licence: 'CC0 1.0', licenceUrl: 'https://x/lic', pageUrl: `https://x/${id}`, proof: null, durSec: 0.3, peakDb: -6, words: [], region: null, size: 1, mtimeMs: 1, ...extra });
  const index = {
    entries: [
      e('c3', 'kenney/click3.wav', 'kenney'),
      e('c4', 'kenney/click4.wav', 'kenney'),
      e('r1', 'sonniss/long.wav', 'sonniss', { region: { start: 0.2, end: 0.7 }, durSec: 0.5 }),
      e('r2', 'sonniss/long.wav', 'sonniss', { region: { start: 1, end: 1.4 }, durSec: 0.4 }),
    ],
    notOffered: [],
  };
  const raw = {
    name: 'T',
    fps: 30,
    width: 1920,
    height: 1080,
    beats: [{ scene: 'S1', label: 'A', placeholder: 10 }, { scene: 'S2', label: 'B', placeholder: 20 }],
    sfx: [{ at: '0:07.5', file: 'tick.wav', gain: -9 }],
    keep: { deep: [1, 2, { a: 1 }] },
  };
  const cutFile = path.join(dir, 'cut.json');
  fs.writeFileSync(cutFile, `${JSON.stringify(raw, null, 2)}\n`);
  const config = { paths: { output: out }, audio: { sfx: { dir: cues, sources, library: lib } } };
  const picks = (proposed, over = {}) => ({ cut: cutFile, stamp: cutStampOf({ raw, file: cutFile, root: dir }), base: raw.sfx, proposed, updated: '2026-11-13T00:00:00Z', ...over });
  const run = (p, o = {}) => applyPicks({ config, root: dir, cutFile, raw, picks: p, index, now: new Date(2026, 10, 13), ...o });
  const snapshot = () => {
    const all = [cutFile, sources, ...fs.readdirSync(cues).map((f) => path.join(cues, f))];
    return JSON.stringify([fs.readdirSync(cues), all.map((f) => [f, fs.readFileSync(f).toString('base64'), fs.statSync(f).mtimeMs])]);
  };
  return { dir, out, lib, cues, sources, cutFile, raw, config, picks, run, snapshot, index };
}

test('without write: lines and copies, and no file changes', () => {
  const s = setup();
  const before = s.snapshot();
  const r = s.run(s.picks([{ at: 7.5, id: 'c3', gain: -12, pitch: 0 }, { at: 20, id: 'c4', gain: -6, pitch: 2 }]));
  assert.deepEqual(r.copies.map((c) => c.name), ['kenney-pack-click3.wav', 'kenney-pack-click4.wav']);
  assert.equal(r.copies[0].licence, 'CC0 1.0');
  assert.equal(r.lines[0], '0:07.5 tick.wav to kenney-pack-click3.wav, gain -9 to -12 dB');
  assert.equal(r.lines[1], '0:20.0 added: kenney-pack-click4.wav');
  assert.equal(s.snapshot(), before);
});

test('with write: copies, SOURCES lines, and only sfx changes in cut.json', () => {
  const s = setup();
  const r = s.run(s.picks([{ at: 7.5, id: 'c3', gain: -12, pitch: 0 }, { at: 20.25, id: 'r1', gain: -6, pitch: 3 }, { at: 25, file: 'tick.wav', gain: -6, pitch: 0 }]), { write: true });
  assert.equal(r.copies.length, 2);
  assert.ok(fs.existsSync(path.join(s.cues, 'kenney-pack-click3.wav')));
  assert.ok(fs.existsSync(path.join(s.cues, 'sonniss-pack-long-take1.wav')));
  assert.deepEqual(fs.readdirSync(s.cues).filter((f) => f.startsWith('.')), []);
  assert.deepEqual(fs.readFileSync(path.join(s.lib, 'inbox', 'kenney', 'click3.wav')), fs.readFileSync(path.join(s.cues, 'kenney-pack-click3.wav')));
  const dur = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path.join(s.cues, 'sonniss-pack-long-take1.wav')], { encoding: 'utf8' });
  assert.ok(Math.abs(Number(dur.stdout) - 0.5) < 0.05, dur.stdout);
  const text = fs.readFileSync(s.sources, 'utf8');
  const lines = parseSources(text);
  assert.deepEqual(lines.map((l) => l.file), ['tick.wav', 'kenney-pack-click3.wav', 'sonniss-pack-long-take1.wav']);
  assert.deepEqual(lines[1], { file: 'kenney-pack-click3.wav', url: 'https://x/c3', licence: 'CC0 1.0', date: '2026-11-13' });
  assert.match(text, /## To fetch\n\n- later\n$/);
  const after = JSON.parse(fs.readFileSync(s.cutFile, 'utf8'));
  const { sfx, ...rest } = after;
  const { sfx: _old, ...restBefore } = s.raw;
  assert.deepEqual(rest, restBefore);
  assert.deepEqual(sfx, [
    { at: '0:07.5', file: 'kenney-pack-click3.wav', gain: -12 },
    { at: '0:20.25', file: 'sonniss-pack-long-take1.wav', gain: -6, pitch: 3 },
    { at: '0:25', file: 'tick.wav', gain: -6 },
  ]);
  assert.equal(readCut(after, { config: s.config }).sfx.length, 3);
  assert.equal(fs.existsSync(`${s.cutFile}.part`), false);
});

test('a cue left as it was keeps its own text; the same entry used twice is copied once', () => {
  const s = setup();
  const r = s.run(s.picks([{ at: 7.5, file: 'tick.wav', gain: -9, pitch: 0 }, { at: 10, id: 'c3', gain: -6, pitch: 0 }, { at: 12, id: 'c3', gain: -6, pitch: 0 }]), { write: true });
  assert.equal(r.copies.length, 1);
  const after = JSON.parse(fs.readFileSync(s.cutFile, 'utf8'));
  assert.deepEqual(after.sfx[0], s.raw.sfx[0]);
  assert.equal(after.sfx[1].file, after.sfx[2].file);
  assert.equal(parseSources(fs.readFileSync(s.sources, 'utf8')).length, 2);
});

test('names never collide: two takes differ, a different file in the way is kept, an identical one is reused', () => {
  const s = setup();
  const r = s.run(s.picks([{ at: 1, id: 'r1', gain: -6, pitch: 0 }, { at: 2, id: 'r2', gain: -6, pitch: 0 }]), { write: true });
  assert.deepEqual(r.copies.map((c) => c.name), ['sonniss-pack-long-take1.wav', 'sonniss-pack-long-take2.wav']);

  const t = setup();
  const theirs = path.join(t.cues, 'kenney-pack-click3.wav');
  fs.copyFileSync(path.join(t.cues, 'tick.wav'), theirs);
  const bytes = fs.readFileSync(theirs);
  const r2 = t.run(t.picks([{ at: 1, id: 'c3', gain: -6, pitch: 0 }]), { write: true });
  assert.deepEqual(fs.readFileSync(theirs), bytes);
  assert.equal(r2.copies[0].name, 'kenney-pack-click3-2.wav');
  assert.ok(fs.existsSync(path.join(t.cues, 'kenney-pack-click3-2.wav')));

  const u = setup();
  fs.copyFileSync(path.join(u.lib, 'inbox', 'kenney', 'click3.wav'), path.join(u.cues, 'kenney-pack-click3.wav'));
  fs.writeFileSync(u.sources, fs.readFileSync(u.sources, 'utf8').replace('\n## To fetch', '- kenney-pack-click3.wav | https://x/old | CC0 1.0 | 2026-01-02\n\n## To fetch'));
  const before = fs.readFileSync(u.sources, 'utf8');
  const r3 = u.run(u.picks([{ at: 1, id: 'c3', gain: -6, pitch: 0 }]), { write: true });
  assert.equal(r3.copies.length, 0);
  assert.equal(fs.readFileSync(u.sources, 'utf8'), before);
  assert.equal(JSON.parse(fs.readFileSync(u.cutFile, 'utf8')).sfx[0].file, 'kenney-pack-click3.wav');
});

test('refusals leave every file unchanged', () => {
  const s = setup();
  const before = s.snapshot();
  const ok = [{ at: 5, id: 'c3', gain: -6, pitch: 0 }];
  const cases = [
    ['picks for another cut file', () => s.run(s.picks(ok, { cut: '/elsewhere/cut.json' }), { write: true }), /these picks are for \/elsewhere\/cut\.json/],
    ['a changed stamp', () => s.run(s.picks(ok, { stamp: 'abc' }), { write: true }), /the cut changed since the studio opened; open the studio again/],
    ['changed cues', () => s.run(s.picks(ok, { base: [] }), { write: true }), /sound cues in cut\.json changed/],
    ['an id not in the index', () => s.run(s.picks([{ at: 5, id: 'nope', gain: -6, pitch: 0 }]), { write: true }), /cue at 0:05\.0 uses nope, which is no longer in the library/],
    ['a library file gone', () => s.run(s.picks(ok), { write: true, index: { entries: [{ ...s.index.entries[0], file: 'kenney/missing.wav' }] } }), /uses c3, which is no longer in the library/],
    ['a cue at -1 s', () => s.run(s.picks([{ at: -1, id: 'c3', gain: -6, pitch: 0 }]), { write: true }), /no valid timeline time/],
    ['a cue past the end', () => s.run(s.picks([{ at: 31, id: 'c3', gain: -6, pitch: 0 }]), { write: true }), /after the end of the cut/],
    ['gain 5', () => s.run(s.picks([{ at: 5, id: 'c3', gain: 5, pitch: 0 }]), { write: true }), /gain is out of range/],
    ['a cue-folder file that is not there', () => s.run(s.picks([{ at: 5, file: 'ghost.wav', gain: -6, pitch: 0 }]), { write: true }), /ghost\.wav/],
    ['both file and id', () => s.run(s.picks([{ at: 5, id: 'c3', file: 'tick.wav', gain: -6, pitch: 0 }]), { write: true }), /exactly one of file and id/],
  ];
  for (const [what, fn, re] of cases) {
    assert.throws(fn, re, what);
    assert.equal(s.snapshot(), before, what);
  }
});

test('a failed copy part-way names what was copied and writes nothing else', () => {
  const s = setup();
  const before = fs.readFileSync(s.cutFile, 'utf8');
  const srcBefore = fs.readFileSync(s.sources, 'utf8');
  const run = () => ({ status: 1, stderr: 'boom' });
  assert.throws(
    () => s.run(s.picks([{ at: 1, id: 'c3', gain: -6, pitch: 0 }, { at: 2, id: 'r1', gain: -6, pitch: 0 }]), { write: true, run }),
    /could not copy sonniss-pack-long-take1\.wav: boom; already copied and left in .*: kenney-pack-click3\.wav/,
  );
  assert.equal(fs.readFileSync(s.cutFile, 'utf8'), before);
  assert.equal(fs.readFileSync(s.sources, 'utf8'), srcBefore);
  assert.deepEqual(fs.readdirSync(s.cues).sort(), ['kenney-pack-click3.wav', 'tick.wav']);
});

// through the command line
function cli(s, ...args) {
  fs.writeFileSync(path.join(s.dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, paths: { output: s.out }, audio: { sfx: { dir: s.cues, sources: s.sources, library: s.lib } } }));
  return spawnSync('node', [AUDIO, 'sfx', 'apply', ...args], { cwd: s.dir, encoding: 'utf8' });
}

test('apply on the command line: no picks, then the lines, then --write', () => {
  const s = setup();
  const none = cli(s);
  assert.notEqual(none.status, 0);
  assert.match(none.stderr, /no picks yet: open yt audio sfx studio/);
  writePicks(s.config, s.picks([{ at: 7.5, id: 'c3', gain: -12, pitch: 0 }]));
  fs.writeFileSync(path.join(s.lib, 'index.json'), JSON.stringify(s.index));
  const show = cli(s);
  assert.equal(show.status, 0, show.stderr);
  assert.match(show.stdout, /^0:07\.5 tick\.wav to kenney-pack-click3\.wav, gain -9 to -12 dB$/m);
  assert.match(show.stdout, /^New sounds: kenney-pack-click3\.wav \(CC0 1\.0\)$/m);
  assert.match(show.stdout, /Nothing written\. Run again with --write to apply\.\n$/);
  assert.equal(fs.existsSync(path.join(s.cues, 'kenney-pack-click3.wav')), false);
  const w = cli(s, '--write');
  assert.equal(w.status, 0, w.stderr);
  assert.match(w.stdout, /Written\. Next: yt build\. The new SOURCES\.md lines go in the next foundation commit\.\n$/);
  assert.ok(fs.existsSync(path.join(s.cues, 'kenney-pack-click3.wav')));
  const again = cli(s, '--write');
  assert.notEqual(again.status, 0);
});

test('--write refuses while OBS records', () => {
  const s = setup();
  writePicks(s.config, s.picks([{ at: 7.5, id: 'c3', gain: -12, pitch: 0 }]));
  fs.writeFileSync(path.join(s.lib, 'index.json'), JSON.stringify(s.index));
  fs.mkdirSync(path.join(s.out, 'state'), { recursive: true });
  fs.writeFileSync(path.join(s.out, 'state', 'recording.json'), '{}');
  const before = s.snapshot();
  const r = cli(s, '--write');
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /OBS is recording/);
  assert.equal(s.snapshot(), before);
});

// fix round 1

test('apply repairs a broken cue list: the base cue file is gone and the pick replaces it', () => {
  const s = setup();
  fs.rmSync(path.join(s.cues, 'tick.wav'));
  const r = s.run(s.picks([{ at: 7.5, id: 'c3', gain: -9, pitch: 0, base: 0 }]), { write: true });
  assert.equal(r.copies.length, 1);
  assert.equal(JSON.parse(fs.readFileSync(s.cutFile, 'utf8')).sfx[0].file, 'kenney-pack-click3.wav');
  // a pick that keeps the missing file is still refused
  const t = setup();
  fs.rmSync(path.join(t.cues, 'tick.wav'));
  assert.throws(() => t.run(t.picks([{ at: 7.5, file: 'tick.wav', gain: -9, pitch: 0, base: 0 }]), { write: true }), /tick\.wav/);
});

test('a small nudge is shown with milliseconds and written; the diff and the write agree', () => {
  const s = setup();
  const r = s.run(s.picks([{ at: 7.52, file: 'tick.wav', gain: -9, pitch: 0, base: 0 }]));
  assert.deepEqual(r.lines, ['0:07.5 tick.wav: moved from 0:07.5 to 0:07.52']);
  s.run(s.picks([{ at: 7.52, file: 'tick.wav', gain: -9, pitch: 0, base: 0 }]), { write: true });
  assert.equal(JSON.parse(fs.readFileSync(s.cutFile, 'utf8')).sfx[0].at, '0:07.52');
});

test('no changes: no lines, and --write does not rewrite cut.json', () => {
  const s = setup();
  const before = s.snapshot();
  const r = s.run(s.picks([{ at: 7.5, file: 'tick.wav', gain: -9, pitch: 0, base: 0 }]), { write: true });
  assert.deepEqual(r, { lines: [], copies: [] });
  assert.equal(s.snapshot(), before);
  writePicks(s.config, s.picks([{ at: 7.5, file: 'tick.wav', gain: -9, pitch: 0, base: 0 }]));
  fs.writeFileSync(path.join(s.lib, 'index.json'), JSON.stringify(s.index));
  const out = cli(s, '--write');
  assert.equal(out.status, 0, out.stderr);
  assert.match(out.stdout, /^No changes\. Nothing written\.\n$/);
  assert.equal(s.snapshot(), before);
});

test('removing a middle cue gives one removed line and keeps the later cues byte for byte', () => {
  const s = setup();
  const raw = { ...s.raw, sfx: [{ at: '0:05', file: 'tick.wav', gain: -9 }, { at: '0:10.0', file: 'tick.wav', gain: -3 }, { at: 20, file: 'tick.wav' }] };
  fs.writeFileSync(s.cutFile, `${JSON.stringify(raw, null, 2)}\n`);
  const picks = { cut: s.cutFile, stamp: cutStampOf({ raw, file: s.cutFile, root: s.dir }), base: raw.sfx, updated: 'x', proposed: [{ at: 5, file: 'tick.wav', gain: -9, pitch: 0, base: 0 }, { at: 20, file: 'tick.wav', gain: -6, pitch: 0, base: 2 }] };
  const r = applyPicks({ config: s.config, root: s.dir, cutFile: s.cutFile, raw, picks, index: s.index, write: true });
  assert.deepEqual(r.lines, ['0:10.0 removed: tick.wav']);
  const after = JSON.parse(fs.readFileSync(s.cutFile, 'utf8'));
  assert.deepEqual(after.sfx, [raw.sfx[0], raw.sfx[2]]);
});

test('version 2 picks: every cut cue removed and one added is written and shown as that, not as a move', () => {
  const s = setup();
  const picks = s.picks([{ at: 7.5, id: 'c3', gain: -9, pitch: 0 }], { version: 2 });
  const dry = s.run(picks);
  assert.deepEqual(dry.lines, ['0:07.5 added: kenney-pack-click3.wav', '0:07.5 removed: tick.wav']);
  const r = s.run(picks, { write: true });
  assert.deepEqual(r.lines, dry.lines);
  assert.deepEqual(JSON.parse(fs.readFileSync(s.cutFile, 'utf8')).sfx, [{ at: '0:07.5', file: 'kenney-pack-click3.wav', gain: -9 }]);
});

test('new cues follow the form of the base cues: numbers when they are numbers, pitch only when carried', () => {
  const s = setup();
  const raw = { ...s.raw, sfx: [{ at: 7.5, file: 'tick.wav', gain: -9, pitch: 0 }] };
  fs.writeFileSync(s.cutFile, `${JSON.stringify(raw, null, 2)}\n`);
  const picks = { cut: s.cutFile, stamp: cutStampOf({ raw, file: s.cutFile, root: s.dir }), base: raw.sfx, updated: 'x', proposed: [{ at: 7.5, file: 'tick.wav', gain: -9, pitch: 0, base: 0 }, { at: 12.3456, id: 'c3', gain: -6, pitch: 0 }] };
  applyPicks({ config: s.config, root: s.dir, cutFile: s.cutFile, raw, picks, index: s.index, write: true });
  const after = JSON.parse(fs.readFileSync(s.cutFile, 'utf8'));
  assert.deepEqual(after.sfx[1], { at: 12.346, file: 'kenney-pack-click3.wav', gain: -6, pitch: 0 });
  // strings and no pitch key in the base: no pitch written for 0
  const t = setup();
  t.run(t.picks([{ at: 7.5, file: 'tick.wav', gain: -9, pitch: 0, base: 0 }, { at: 12.5, id: 'c3', gain: -6, pitch: 0 }]), { write: true });
  assert.deepEqual(JSON.parse(fs.readFileSync(t.cutFile, 'utf8')).sfx[1], { at: '0:12.5', file: 'kenney-pack-click3.wav', gain: -6 });
});

test('a region picked again reuses the file it cut before and adds no SOURCES line', () => {
  const s = setup();
  s.run(s.picks([{ at: 1, id: 'r1', gain: -6, pitch: 0 }]), { write: true });
  const sourcesAfterFirst = fs.readFileSync(s.sources, 'utf8');
  // a second video with the same cue folder and SOURCES.md
  const raw2 = { ...s.raw, name: 'T2', sfx: undefined };
  const cut2 = path.join(s.dir, 'cut2.json');
  fs.writeFileSync(cut2, `${JSON.stringify(raw2, null, 2)}\n`);
  const picks2 = { cut: cut2, stamp: cutStampOf({ raw: raw2, file: cut2, root: s.dir }), base: [], updated: 'x', proposed: [{ at: 3, id: 'r1', gain: -6, pitch: 0 }] };
  const dry = applyPicks({ config: s.config, root: s.dir, cutFile: cut2, raw: raw2, picks: picks2, index: s.index });
  assert.equal(dry.copies[0].pending, true);
  const r = applyPicks({ config: s.config, root: s.dir, cutFile: cut2, raw: raw2, picks: picks2, index: s.index, write: true });
  assert.deepEqual(r.copies, []);
  assert.equal(fs.readFileSync(s.sources, 'utf8'), sourcesAfterFirst);
  assert.equal(JSON.parse(fs.readFileSync(cut2, 'utf8')).sfx[0].file, 'sonniss-pack-long-take1.wav');
  assert.deepEqual(fs.readdirSync(s.cues).sort(), ['sonniss-pack-long-take1.wav', 'tick.wav']);
  // a different file in the way is not overwritten: the take gets -2
  fs.writeFileSync(path.join(s.cues, 'sonniss-pack-long-take1.wav'), 'other');
  const r2 = applyPicks({ config: s.config, root: s.dir, cutFile: cut2, raw: raw2, picks: picks2, index: s.index, write: true });
  assert.equal(r2.copies[0].name, 'sonniss-pack-long-take1-2.wav');
  assert.equal(fs.readFileSync(path.join(s.cues, 'sonniss-pack-long-take1.wav'), 'utf8'), 'other');
});

test('pending studio picks after a retime --write are refused: the cut was retimed', () => {
  const s = setup();
  const before = s.snapshot();
  const t = path.join(s.config.paths.output, 'audio', 'retime.json');
  fs.mkdirSync(path.dirname(t), { recursive: true });
  fs.writeFileSync(t, JSON.stringify({ written: true }));
  assert.throws(() => s.run(s.picks([{ at: 5, id: 'c3', gain: -6, pitch: 0 }], { stamp: 'abc' }), { write: true }), /the cut was retimed; open the studio again/);
  // a retime that only proposed (not written) leaves the plain message
  fs.writeFileSync(t, JSON.stringify({ written: false }));
  assert.throws(() => s.run(s.picks([{ at: 5, id: 'c3', gain: -6, pitch: 0 }], { stamp: 'abc' }), { write: true }), /the cut changed since the studio opened/);
  assert.deepEqual(s.snapshot(), before);
});

test('a swapped cue keeps its moment, role and waiver; a picked cue writes its own', () => {
  const s = setup();
  const raw = { ...s.raw, sfx: [{ at: '0:07.5', file: 'tick.wav', gain: -9, moment: 'the timer rings', role: 'reveal', qa: { allow: ['sound-budget'], why: 'the hook' } }] };
  fs.writeFileSync(s.cutFile, `${JSON.stringify(raw, null, 2)}\n`);
  const picks = { version: 2, cut: s.cutFile, stamp: cutStampOf({ raw, file: s.cutFile, root: s.dir }), base: raw.sfx, updated: 'x', proposed: [
    { at: 7.5, id: 'c3', gain: -9, pitch: 0, base: 0 },
    { at: 15, id: 'c4', gain: -6, pitch: 0, moment: 'the lid falls', role: 'fail' },
  ] };
  applyPicks({ config: s.config, root: s.dir, cutFile: s.cutFile, raw, picks, index: s.index, write: true });
  assert.deepEqual(JSON.parse(fs.readFileSync(s.cutFile, 'utf8')).sfx, [
    { at: '0:07.5', file: 'kenney-pack-click3.wav', gain: -9, moment: 'the timer rings', role: 'reveal', qa: { allow: ['sound-budget'], why: 'the hook' } },
    { at: '0:15', file: 'kenney-pack-click4.wav', gain: -6, moment: 'the lid falls', role: 'fail' },
  ]);
});

test('sfx moments on the command line: peak beats and scene changes, then the budget per minute', () => {
  const s = setup();
  const raw = { ...s.raw, beats: [{ scene: 'S1', label: 'A', placeholder: 10, peak: 'reveal' }, { scene: 'S2', label: 'B', placeholder: 60 }], sfx: [{ at: '0:07.5', file: 'tick.wav', gain: -9 }] };
  fs.writeFileSync(s.cutFile, `${JSON.stringify(raw, null, 2)}\n`);
  fs.writeFileSync(path.join(s.dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, paths: { output: s.out }, audio: { sfx: { dir: s.cues, sources: s.sources, library: s.lib } } }));
  const r = spawnSync('node', [AUDIO, 'sfx', 'moments'], { cwd: s.dir, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^ {2}0:00\.0 {2}beat 1 +reveal +A$/m);
  assert.match(r.stdout, /^ {2}0:10\.0 {2}beat 2 +scene +B$/m);
  assert.match(r.stdout, /^budget: 1 of 4 effects in 1:10\.0/m);
  assert.match(r.stdout, /^ {2}0:00\.0 {2}1 effect\(s\), 5 left$/m);
  assert.match(r.stdout, /^ {2}1:00\.0 {2}0 effect\(s\), 8 left$/m);
  assert.match(r.stdout, /^problem: sfx cue 1 at 0:07\.5: says no moment/m);
  assert.match(r.stdout, /^problem: sfx cue 1 at 0:07\.5: the file name has "tick"/m);
  const j = JSON.parse(spawnSync('node', [AUDIO, 'sfx', 'moments', '--json'], { cwd: s.dir, encoding: 'utf8' }).stdout);
  assert.deepEqual(j.moments.map((m) => [m.beat, m.kind]), [[1, 'reveal'], [2, 'scene']]);
  assert.equal(j.budget.total, 4);
  assert.deepEqual(j.minutes.map((m) => m.effects), [1, 0]);
});

test('a moment or role written in the studio is a change: shown, and written on a cue left as it was otherwise', () => {
  assert.deepEqual(diffPicks([{ at: 7.5, file: 'tick.wav', gain: -9 }], [{ at: 7.5, file: 'tick.wav', gain: -9, pitch: 0, base: 0, moment: 'the timer rings', role: 'reveal' }], { version: 2 }), [
    '0:07.5 tick.wav: moment "the timer rings", role reveal',
  ]);
  assert.deepEqual(diffPicks([{ at: 7.5, file: 'tick.wav', gain: -9, moment: 'old' }], [{ at: 7.5, file: 'tick.wav', gain: -9, pitch: 0, base: 0, moment: 'old' }], { version: 2 }), []);
  const s = setup();
  s.run(s.picks([{ at: 7.5, file: 'tick.wav', gain: -9, pitch: 0, base: 0, moment: 'the timer rings' }], { version: 2 }), { write: true });
  assert.deepEqual(JSON.parse(fs.readFileSync(s.cutFile, 'utf8')).sfx, [{ at: '0:07.5', file: 'tick.wav', gain: -9, moment: 'the timer rings' }]);
});

test('sfx moments counts the sound plan with the cut: a second budget block, and in --json', () => {
  const s = setup();
  const raw = { ...s.raw, beats: [{ scene: 'S1', label: 'A', placeholder: 70 }], sfx: [{ at: 5, file: 'tick.wav', gain: -9, moment: 'a' }] };
  fs.writeFileSync(s.cutFile, `${JSON.stringify(raw, null, 2)}\n`);
  fs.writeFileSync(path.join(s.dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, paths: { output: s.out }, audio: { sfx: { dir: s.cues, sources: s.sources, library: s.lib } } }));
  fs.mkdirSync(path.join(s.out, 'audio'), { recursive: true });
  fs.writeFileSync(path.join(s.out, 'audio', 'sfx-proposal.json'), JSON.stringify({ cues: [...Array.from({ length: 6 }, (_, i) => ({ at: 10 + i * 5, beat: 1, moment: `m${i}`, role: 'tap', candidates: [] })), { at: 99, beat: 1, moment: 'past the end', candidates: [] }] }));
  const r = spawnSync('node', [AUDIO, 'sfx', 'moments'], { cwd: s.dir, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^budget: 1 of 4 effects/m);
  assert.match(r.stdout, /^with the sound plan \(6 proposed\): 7 of 4 effects/m);
  assert.match(r.stdout, /^ {2}0:00\.0 {2}7 effect\(s\), 0 left$/m);
  assert.match(r.stdout, /^problem: sfx cue 7 at 0:35\.0: 7 cues in the first 60 s/m);
  const j = JSON.parse(spawnSync('node', [AUDIO, 'sfx', 'moments', '--json'], { cwd: s.dir, encoding: 'utf8' }).stdout);
  assert.equal(j.proposed, 6);
  assert.deepEqual(j.withProposal.map((m) => m.effects), [7, 0]);
  assert.ok(j.withProposalProblems.some((p) => p.rule === 'sound-budget'));
});

test('sfx moments gives the cut stamp for the plan, and warns when the plan has another stamp or none', () => {
  const s = setup();
  fs.writeFileSync(path.join(s.dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, paths: { output: s.out }, audio: { sfx: { dir: s.cues, sources: s.sources, library: s.lib } } }));
  fs.mkdirSync(path.join(s.out, 'audio'), { recursive: true });
  const plan = path.join(s.out, 'audio', 'sfx-proposal.json');
  const moments = (...a) => spawnSync('node', [AUDIO, 'sfx', 'moments', ...a], { cwd: s.dir, encoding: 'utf8' });
  const { stamp } = JSON.parse(moments('--json').stdout);
  assert.equal(stamp, cutStampOf({ raw: s.raw, file: s.cutFile, root: s.dir }));
  const cues = [{ at: 12, beat: 2, moment: 'the lid falls off', candidates: [] }];
  fs.writeFileSync(plan, JSON.stringify({ stamp, cues }));
  assert.doesNotMatch(moments().stdout, /warning: the sound plan/);
  assert.equal(JSON.parse(moments('--json').stdout).stale, undefined);
  fs.writeFileSync(plan, JSON.stringify({ stamp: 'old', cues }));
  assert.match(moments().stdout, /^warning: the sound plan was made for an earlier version of this cut/m);
  assert.match(JSON.parse(moments('--json').stdout).stale, /earlier version/);
  fs.writeFileSync(plan, JSON.stringify({ cues }));
  assert.match(moments().stdout, /^warning: the sound plan has no cut stamp/m);
});

// ---- a Short: its picks, its stamp and its cut.json, never the long video's

test('yt audio sfx apply on a Short reads that Short\'s picks and writes only its cut.json and the shared cue folder', () => {
  const s = setup();
  fs.writeFileSync(path.join(s.lib, 'index.json'), JSON.stringify(s.index));
  fs.writeFileSync(path.join(s.dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, paths: { output: s.out }, audio: { sfx: { dir: s.cues, sources: s.sources, library: s.lib } } }));
  const shortDir = path.join(s.dir, 'shorts', 's1');
  fs.mkdirSync(shortDir, { recursive: true });
  const shortCut = path.join(shortDir, 'cut.json');
  fs.writeFileSync(shortCut, fs.readFileSync(s.cutFile));
  const longBefore = fs.readFileSync(s.cutFile, 'utf8');
  const yt = (...args) => spawnSync('node', [AUDIO, 'sfx', 'apply', ...args], { cwd: s.dir, encoding: 'utf8' });
  const shortCfg = { paths: { output: path.join(s.out, 'shorts', 's1') } };
  assert.equal(yt('shorts/s1/cut.json').status, 1, 'no picks for the Short yet');
  // long picks exist and must not be used for the Short
  writePicks(s.config, s.picks([{ at: 7.5, id: 'c3', gain: -3, pitch: 0 }]));
  const wrong = yt('shorts/s1/cut.json');
  assert.equal(wrong.status, 1);
  assert.match(wrong.stderr, /no picks yet/);
  const raw = JSON.parse(fs.readFileSync(shortCut, 'utf8'));
  writePicks(shortCfg, { ...s.picks([{ at: 7.5, id: 'c3', gain: -12, pitch: 0 }]), cut: shortCut, stamp: cutStampOf({ raw, file: shortCut, root: s.dir }) });
  const dry = yt('shorts/s1/cut.json');
  assert.equal(dry.status, 0, dry.stderr);
  assert.match(dry.stdout, /gain -9 to -12 dB/);
  const w = yt('shorts/s1/cut.json', '--write');
  assert.equal(w.status, 0, w.stderr);
  assert.equal(JSON.parse(fs.readFileSync(shortCut, 'utf8')).sfx[0].file, 'kenney-pack-click3.wav');
  assert.equal(fs.readFileSync(s.cutFile, 'utf8'), longBefore, 'the long cut list is untouched');
});

test('yt audio sfx check and moments on a Short read the Short\'s own plan folder', () => {
  const s = setup();
  fs.writeFileSync(path.join(s.dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, paths: { output: s.out }, audio: { sfx: { dir: s.cues, sources: s.sources, library: s.lib } } }));
  const shortDir = path.join(s.dir, 'shorts', 's1');
  fs.mkdirSync(shortDir, { recursive: true });
  const shortCut = path.join(shortDir, 'cut.json');
  fs.writeFileSync(shortCut, JSON.stringify({ ...s.raw, beats: [{ scene: 'S1', label: 'A', placeholder: 10, peak: 'reveal' }], sfx: [] }));
  // a plan in the long output must not be counted for the Short; one in the Short's own folder is
  const plan = (dir, n) => {
    fs.mkdirSync(path.join(dir, 'audio'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'audio', 'sfx-proposal.json'), JSON.stringify({ cues: Array.from({ length: n }, (_, i) => ({ at: i + 1, moment: 'm' })) }));
  };
  plan(s.out, 3);
  plan(path.join(s.out, 'shorts', 's1'), 1);
  const j = JSON.parse(spawnSync('node', [AUDIO, 'sfx', 'moments', 'shorts/s1/cut.json', '--json'], { cwd: s.dir, encoding: 'utf8' }).stdout);
  assert.equal(j.proposed, 1);
});

test('picks survive a retime: a cue keeps its beat and offset, and apply works without the studio', () => {
  const s = setup();
  // the studio saw beats at 0 and 10; a cue sits 2 s into beat 2 and one 3 s into beat 1
  const picks = s.picks([{ at: 3, file: 'tick.wav', gain: -6, pitch: 0 }, { at: 12, id: 'c3', gain: -6, pitch: 0 }, { at: 7.5, file: 'tick.wav', gain: -9, pitch: 0, base: 0 }], { version: 2, beatStarts: [0, 10], updated: '2026-11-13T00:00:00Z' });
  // a retime made beat 1 five seconds longer, and moved the cut's own cue the same way (it sits in beat 1, so it stays)
  const raw = { ...s.raw, beats: [{ scene: 'S1', label: 'A', placeholder: 15 }, { scene: 'S2', label: 'B', placeholder: 20 }] };
  fs.writeFileSync(s.cutFile, `${JSON.stringify(raw, null, 2)}\n`);
  const r = applyPicks({ config: s.config, root: s.dir, cutFile: s.cutFile, raw, picks, index: s.index, write: true, now: new Date(2026, 10, 13) });
  assert.deepEqual(r.lines, ['0:03.0 added: tick.wav', '0:17.0 added: kenney-pack-click3.wav']);
  const after = JSON.parse(fs.readFileSync(s.cutFile, 'utf8')).sfx;
  assert.deepEqual(after.map((c) => c.at), ['0:03', '0:17', '0:07.5']);
});

test('picks after a retime are refused when a beat is gone, or the picks do not record the beats', () => {
  const s = setup();
  const raw = { ...s.raw, beats: [{ scene: 'S1', label: 'A', placeholder: 15 }] };
  fs.writeFileSync(s.cutFile, `${JSON.stringify(raw, null, 2)}\n`);
  const p = s.picks([{ at: 12, id: 'c3', gain: -6, pitch: 0 }], { version: 2, beatStarts: [0, 10] });
  assert.throws(() => applyPicks({ config: s.config, root: s.dir, cutFile: s.cutFile, raw, picks: p, index: s.index }), /beat is gone or new/);
  const q = s.picks([{ at: 12, id: 'c3', gain: -6, pitch: 0 }], { version: 2 });
  assert.throws(() => applyPicks({ config: s.config, root: s.dir, cutFile: s.cutFile, raw, picks: q, index: s.index }), /do not record where the beats were/);
});
