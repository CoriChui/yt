// yt audio music add <file...> --id <uuid> --title <t> [--bpm N] [--moods a,b] [--genres a,b] [--edit-of <uuid> --target-sec S]
//                                  file Epidemic music downloads into the music library, converted to 48 kHz with no clipping, then re-index
// yt audio music inbox             file the owner's browser downloads (ES_ files of audio.music.minSec or more) from Downloads, then convert and re-index
// yt audio music index             convert any track still without a ready file, then measure the library into index.json
// yt audio music find <words...> [--bpm 80-110] [--min-sec S] [--limit N]   search the index by title, mood and genre
// yt audio music spots [cut.json] [--json]   the places music fits by default (intro, breaks, end), by beat and timeline time
// yt audio music apply [cut.json | shorts/<name>/cut.json] [--write]   (a Short uses its own picks) show the studio's music picks by timeline time; --write adds the new SOURCES lines, then replaces music (and adds new media keys) in cut.json
// yt audio music follow [cut.json | shorts/<name>/cut.json] [--write | --keep]   the cues whose beats moved since the last build, with the range they should have; --write moves them, --keep says they are right as they are
// yt audio music stems <track id> [--from <bundle.zip|folder>] [--keep bass,instruments,melody] [--as <name>]
//                                  file a track's Epidemic stems; --keep sums some of them into a new library entry (no drums, say)
// yt audio music extend <track id> --sec S [--as <name>] [--epidemic]
//                                  a version at least S long: one long stretch repeated from a matched bar; --epidemic prints the Epidemic edit steps instead
//
// The music library (config audio.music.library) is outside the repo. Subscription tracks never become house assets.
import fs from 'node:fs';
import path from 'node:path';

import { expandHome } from '../core/lib/project.mjs';
import { withList } from '../core/lib/short.mjs';
import { isRecording } from '../../hooks/lib/context.mjs';
import { addMusic, buildMusicIndex, convertMissing, convertReady, fileMusicDownloads, loadMusicIndex, musicLibrary, musicSettings, musicSpots, rankMusic, writeMusicIndex } from './lib/music-library.mjs';
import { draftSpeechLine, musicSpeech } from './lib/speech.mjs';
import { readCut } from '../roughcut/lib/cut.mjs';
import { fmtTimeline } from '../roughcut/lib/timeline.mjs';
import { followMusic, movedCues, movedLine, readAnchors, recordAnchors } from './lib/music-follow.mjs';
import { applyMusicPicks, readMusicPicks } from './lib/music-picks.mjs';
import { RECORDING } from './sfx.mjs';
import { andList, filedStems, fileStems, makeFromStems, makeLonger } from './lib/music-make.mjs';
import { fileSeconds } from '../roughcut/lib/music.mjs';

const USAGE = 'usage: yt audio music add <file...> --id <uuid> --title "<title>" [--bpm N] [--moods a,b] [--genres a,b] [--edit-of <uuid> --target-sec S] | inbox | index | find <words...> [--bpm 80-110] [--min-sec S] [--limit N] | spots [cut.json] [--json] | apply [cut.json] [--write] | follow [cut.json] [--write | --keep] | stems <track id> [--from <bundle>] [--keep a,b] [--as <name>] | extend <track id> --sec S [--as <name>] [--epidemic]';

const refuseWhileRecording = (ctx, fail) => {
  if (isRecording(ctx.config, ctx.root)) fail(RECORDING);
};

const csv = (s) => String(s ?? '').split(',').map((x) => x.trim()).filter(Boolean);
const num = (name, v, fail) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) fail(`${name} needs a number above 0`);
  return n;
};

/** Converts what still has no ready file, measures the library into index.json and prints the summary. */
export function reindexMusic(ctx, fail) {
  refuseWhileRecording(ctx, fail);
  const lib = musicLibrary(ctx.config);
  const peakDb = musicSettings(ctx.config).peakDb;
  try {
    for (const r of convertMissing({ libraryDir: lib, peakDb })) console.log(`  converted: ${r.file} -> ${r.ready} (trim ${r.trim_db} dB)`);
  } catch (e) {
    for (const r of e.converted ?? []) console.log(`  converted: ${r.file} -> ${r.ready} (trim ${r.trim_db} dB)`);
    fail(e.message);
  }
  let index;
  try {
    index = buildMusicIndex({ libraryDir: lib, previous: loadMusicIndex(lib) });
  } catch (e) {
    fail(e.message);
  }
  writeMusicIndex(lib, index);
  console.log(`${index.entries.length} tracks offered`);
  for (const n of index.notOffered) console.log(`  not offered: ${n.file} (${n.why})`);
}

/** The `yt audio music` command. helpers: fail from audio.mjs. */
export function music(ctx, argv, { fail, readCutFile }) {
  const [sub, ...rest] = argv;
  const lib = musicLibrary(ctx.config);
  const s = musicSettings(ctx.config);
  if (sub === 'index') {
    if (rest.length) fail('usage: yt audio music index');
    return reindexMusic(ctx, fail);
  }
  if (sub === 'inbox') {
    if (rest.length) fail('usage: yt audio music inbox');
    refuseWhileRecording(ctx, fail);
    let r;
    try {
      r = fileMusicDownloads({ downloads: path.resolve(expandHome(s.downloads)), libraryDir: lib, minSec: s.minSec });
    } catch (e) {
      for (const f of e.filed ?? []) console.log(`  filed: ${path.basename(f.from)} -> ${f.record.file}`);
      return fail(e.message);
    }
    console.log(`${r.filed.length} filed, ${r.left.length} left in Downloads, ${r.duplicates.length} duplicate(s) set aside`);
    for (const f of r.filed) console.log(`  filed: ${path.basename(f.from)} -> ${f.record.file}`);
    for (const f of r.filed) console.log(`  filed without an Epidemic id: ${path.basename(f.from)}; run yt audio music add "${path.join(lib, 'inbox', f.record.file)}" --id <uuid> --title "${f.record.title}" to record it`);
    for (const l of r.left) console.log(`  left: ${l.file} (${l.why})`);
    for (const d of r.duplicates) console.log(`  duplicate: ${path.basename(d.from)} -> ${path.relative(lib, d.to)}`);
    if (r.filed.length) reindexMusic(ctx, fail);
    return undefined;
  }
  if (sub === 'add') {
    const files = [];
    const o = {};
    for (let i = 0; i < rest.length; i++) {
      const a = rest[i];
      if (['--id', '--title', '--bpm', '--moods', '--genres', '--edit-of', '--target-sec'].includes(a)) {
        if (i + 1 >= rest.length) fail(USAGE);
        o[a.slice(2)] = rest[++i];
      } else if (a.startsWith('--')) fail(USAGE);
      else files.push(a);
    }
    if (!files.length || !o.id || !o.title) fail(USAGE);
    refuseWhileRecording(ctx, fail);
    let r;
    try {
      r = addMusic({
        files: files.map((f) => path.resolve(f)),
        libraryDir: lib,
        id: o.id,
        title: o.title,
        bpm: o.bpm === undefined ? null : num('--bpm', o.bpm, fail),
        moods: csv(o.moods),
        genres: csv(o.genres),
        editOf: o['edit-of'] ?? null,
        targetSec: o['target-sec'] === undefined ? null : num('--target-sec', o['target-sec'], fail),
        peakDb: s.peakDb,
        convert: convertReady,
      });
    } catch (e) {
      for (const a of e.added ?? []) console.log(`  added: ${path.basename(a.from)} -> ${a.record.file}`);
      return fail(e.message);
    }
    console.log(`${r.added.length} added, ${r.duplicates.length} duplicate(s) set aside${r.updated.length ? `, ${r.updated.length} given an id` : ''}`);
    for (const u of r.updated) console.log(`  id recorded: ${path.basename(u.from)} -> ${u.file}`);
    for (const a of r.added) console.log(`  added: ${path.basename(a.from)} -> ${a.record.file}, ready ${a.record.ready} (trim ${a.record.trim_db} dB)`);
    for (const d of r.duplicates) console.log(`  duplicate: ${path.basename(d.from)} -> ${path.relative(lib, d.to)}`);
    console.log('Epidemic tracks are for a video published while the subscription is active, on a safelisted channel. They never join the house set.');
    if (r.added.length || r.updated.length) reindexMusic(ctx, fail);
    return undefined;
  }
  if (sub === 'find') {
    const words = [];
    let limit = s.candidates * 2;
    let bpm = null;
    let minSec = null;
    for (let i = 0; i < rest.length; i++) {
      if (rest[i] === '--limit') {
        limit = Number(rest[++i]);
        if (!Number.isInteger(limit) || limit < 1) fail('--limit needs a whole number of 1 or more');
      } else if (rest[i] === '--bpm') {
        const m = /^(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)$/.exec(rest[++i] ?? '');
        if (!m || Number(m[1]) > Number(m[2])) fail('--bpm needs a range like 80-110');
        bpm = [Number(m[1]), Number(m[2])];
      } else if (rest[i] === '--min-sec') minSec = num('--min-sec', rest[++i], fail);
      else if (rest[i].startsWith('--')) fail(USAGE);
      else words.push(rest[i]);
    }
    if (!words.length && !bpm && minSec === null) fail('usage: yt audio music find <words...> [--bpm 80-110] [--min-sec S] [--limit N]');
    const index = loadMusicIndex(lib);
    if (!index) fail('no index yet: run yt audio music index first');
    const found = rankMusic({ entries: index.entries, query: words.length ? words.join(' ') : null, limit, bpm, minSec });
    if (!found.length) console.log(`nothing in the music library matches "${words.join(' ')}"`);
    for (const e of found) console.log(`${e.id}  ${e.durSec.toFixed(1)} s  ${e.bpm ?? '?'} bpm  ${e.title}  [${[...e.moods, ...e.genres].join(', ')}]  ${e.ready}`);
    return undefined;
  }
  if (sub === 'spots') {
    const json = rest.includes('--json');
    const pos = rest.filter((a) => a !== '--json');
    if (pos.length > 1 || pos.some((a) => a.startsWith('--'))) fail('usage: yt audio music spots [cut.json] [--json]');
    const { file, raw } = readCutFile(ctx, pos[0]);
    let read;
    try {
      read = readCut(raw, { config: ctx.config });
    } catch (e) {
      fail(`the cut list ${file} has problems; run yt cut lint: ${e.message.split('\n')[0]}`);
    }
    // the timed voice when there is one; before it is timed, every beat with a voice line counts as speech
    let speech = null;
    let note = null;
    let draftNote = null;
    if (ctx.config.voice?.file || ctx.config.audio?.music?.draftSpeech) {
      try {
        speech = musicSpeech({ root: ctx.root, config: ctx.config, raw, read, onDraft: (f) => { draftNote = draftSpeechLine(f); } });
      } catch (e) {
        if (!/not timed yet/.test(e.message)) note = `the voice timing could not be read, so every beat with a voice line counts as speech: ${e.message}`;
      }
    }
    const voicedBeats = (raw.beats ?? []).map((b, i) => (typeof b?.voice === 'string' && b.voice.trim() ? i + 1 : null)).filter(Boolean);
    const spots = musicSpots(read, { speech, voicedBeats, breakSec: s.breakSec });
    const voice = speech ? (draftNote ? 'draft speech' : 'timed voice') : 'voice lines';
    if (json) return console.log(JSON.stringify({ cut: file, voice, breakSec: s.breakSec, spots }, null, 2));
    if (note) console.log(`warning: ${note}`);
    if (draftNote) console.log(draftNote);
    console.log(`${spots.length} spot(s) for music in ${path.basename(file)}, from the ${voice} (a break is ${s.breakSec} s or more, or a scene change):`);
    for (const p of spots) {
      const beats = p.from === p.to ? `beat ${p.from}` : `beats ${p.from} to ${p.to}`;
      console.log(`  ${p.kind.padEnd(5)}  ${beats.padEnd(15)}  ${fmtTimeline(p.startSec)} to ${fmtTimeline(p.startSec + p.durSec)}  ${p.durSec.toFixed(1)} s`);
    }
    console.log('Music plays under the voice only where the story brief\'s Music section asks for it.');
    return undefined;
  }
  if (sub === 'apply') {
    const write = rest.includes('--write');
    const pos = rest.filter((a) => a !== '--write');
    if (pos.length > 1 || pos.some((a) => a.startsWith('--'))) fail('usage: yt audio music apply [cut.json] [--write]');
    const { file, raw } = readCutFile(ctx, pos[0]);
    // a Short (shorts/<name>/cut.json) has its own picks, in its own output folder, as the studio writes them
    let lctx;
    try {
      lctx = withList(ctx, file);
    } catch (e) {
      fail(e.message);
    }
    let picks;
    try {
      picks = readMusicPicks(lctx.config);
    } catch (e) {
      fail(e.message);
    }
    if (!picks) fail('no music picks yet: open yt audio sfx studio');
    let r;
    try {
      r = applyMusicPicks({ config: lctx.config, root: ctx.root, cutFile: file, raw, picks, write });
    } catch (e) {
      fail(e.message);
    }
    if (!r.lines.length) return console.log('No changes. Nothing written.');
    for (const l of r.lines) console.log(l);
    for (const k of r.newKeys) console.log(`New media key: ${k.key} -> ${k.path}`);
    for (const l of r.sourceLines) console.log(`New SOURCES line: ${l}`);
    for (const c of r.kept ?? []) console.log(`Kept as it is (not in the studio picks): beat${c.to && c.to !== c.from ? `s ${c.from} to ${c.to}` : ` ${c.from}`}, ${c.src}`);
    if (!write) console.log('Nothing written. Run again with --write to apply.');
    else console.log('Written. Next: yt build. The new music SOURCES.md lines go in the next foundation commit.');
    return undefined;
  }
  if (sub === 'follow') {
    const write = rest.includes('--write');
    const keep = rest.includes('--keep');
    const pos = rest.filter((a) => a !== '--write' && a !== '--keep');
    if (pos.length > 1 || pos.some((a) => a.startsWith('--')) || (write && keep)) fail('usage: yt audio music follow [cut.json] [--write | --keep]');
    const { file, raw } = readCutFile(ctx, pos[0]);
    let config;
    try {
      config = withList(ctx, file).config;
    } catch (e) {
      fail(e.message);
    }
    if (!raw.music?.length) return console.log(`${path.basename(file)} has no music cues.`);
    const record = readAnchors(config, file);
    if (!record && !keep) return console.log(`Nothing recorded yet for ${path.basename(file)}: yt cut timeline records which beats each cue sits over.`);
    const moved = movedCues(raw, record);
    if (keep) {
      recordAnchors(raw, { config, file, keep: true });
      return console.log(`Recorded ${raw.music.length} music cue(s) as they are now.`);
    }
    if (!moved.length) return console.log('Every music cue is on its beats.');
    for (const m of moved) console.log(movedLine(m));
    if (!write) {
      console.log('Nothing written. Run again with --write to move them, or --keep when they are right as they are.');
      return undefined;
    }
    const out = followMusic(raw, moved);
    fs.writeFileSync(`${file}.part`, `${JSON.stringify(out, null, 2)}\n`);
    fs.renameSync(`${file}.part`, file);
    recordAnchors(out, { config, file });
    const gone = moved.filter((m) => m.gone);
    console.log(`Written: ${moved.length - gone.length} cue(s) moved.${gone.length ? ' Set the cues whose beats are gone by hand, or take them out.' : ''}`);
    return undefined;
  }
  if (sub === 'stems' || sub === 'extend') return make(ctx, sub, rest, { fail, lib, s });
  return fail(USAGE);
}

/** The flags of stems and extend: { id, o }. Only `flags` are allowed, `bare` take no value. */
function flagsOf(rest, flags, bare, usage, fail) {
  const o = {};
  const pos = [];
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (bare.includes(a)) o[a.slice(2)] = true;
    else if (flags.includes(a)) {
      if (i + 1 >= rest.length) fail(usage);
      o[a.slice(2)] = rest[++i];
    } else if (a.startsWith('--')) fail(usage);
    else pos.push(a);
  }
  if (pos.length !== 1) fail(usage);
  return { id: pos[0], o };
}

function entryOf(lib, id, fail) {
  const index = loadMusicIndex(lib);
  if (!index) fail('no index yet: run yt audio music index first');
  const e = index.entries.find((x) => x.id === id);
  if (e) return e;
  const byEpidemic = index.entries.filter((x) => x.epidemicId === id);
  const hint = byEpidemic.length ? `; the tracks with that Epidemic id are ${byEpidemic.map((x) => `${x.id} (${x.title})`).join(', ')}` : '; yt audio music find lists the ids';
  return fail(`no track ${id} in the music library${hint}`);
}

/** yt audio music stems and extend: new versions of a filed track, each a library entry of its own. */
function make(ctx, sub, rest, { fail, lib, s }) {
  if (sub === 'stems') {
    const usage = 'usage: yt audio music stems <track id> [--from <bundle.zip|folder>] [--keep bass,instruments,melody] [--as <name>]';
    const { id, o } = flagsOf(rest, ['--from', '--keep', '--as'], [], usage, fail);
    if (o.as !== undefined && o.keep === undefined) fail('--as names the sum: it goes with --keep');
    const entry = entryOf(lib, id, fail);
    if (o.from !== undefined || o.keep !== undefined) refuseWhileRecording(ctx, fail);
    if (o.from !== undefined) {
      let r;
      try {
        r = fileStems({ libraryDir: lib, entry, from: path.resolve(o.from), measure: fileSeconds });
      } catch (e) {
        return fail(e.message);
      }
      console.log(`${r.filed.length} stem(s) filed for ${entry.title}${r.filed.length ? `: ${andList(r.filed)}` : ''}`);
      for (const n of r.skipped) console.log(`  skipped: ${n} (not a stem, or filed already)`);
    }
    const stems = filedStems(lib, entry);
    if (o.keep === undefined) {
      console.log(stems.size ? `${entry.title} has ${stems.size} stem(s): ${andList([...stems.keys()])}` : `no stems filed for ${entry.title}: download its stem bundle and run yt audio music stems ${entry.id} --from <bundle.zip>`);
      return undefined;
    }
    let rec;
    try {
      rec = makeFromStems({ libraryDir: lib, entry, keep: csv(o.keep).map((k) => k.toLowerCase()), as: o.as ?? null, peakDb: s.peakDb });
    } catch (e) {
      return fail(e.message);
    }
    console.log(`made: ${rec.title} -> ${rec.ready} (trim ${rec.trim_db} dB), ${rec.licence_proof}`);
    return reindexMusic(ctx, fail);
  }
  const usage = 'usage: yt audio music extend <track id> --sec S [--as <name>] [--epidemic]';
  const { id, o } = flagsOf(rest, ['--sec', '--as'], ['--epidemic'], usage, fail);
  if (o.sec === undefined) fail(usage);
  const sec = num('--sec', o.sec, fail);
  const entry = entryOf(lib, id, fail);
  if (o.epidemic) {
    if (!entry.epidemicId) fail(`${entry.title} has no Epidemic id yet: record it with yt audio music add first`);
    console.log(`Ask Epidemic for an edit of ${entry.title}: EditRecording with recording ${entry.epidemicId} and a length of ${Math.round(sec)} s${sec > 300 ? ' (Epidemic edits are at most 300 s: ask for 300 and extend that)' : ''}.`);
    console.log(`Then file it: yt audio music add <the edit file> --id <the edit's id> --title "${entry.title} (edit)" --edit-of ${entry.epidemicId} --target-sec ${Math.round(Math.min(sec, 300))}`);
    return undefined;
  }
  refuseWhileRecording(ctx, fail);
  let r;
  try {
    r = makeLonger({ libraryDir: lib, entry, sec, as: o.as ?? null, settings: s.extend, peakDb: s.peakDb });
  } catch (e) {
    return fail(e.best ? `${e.message}. Try --epidemic for an edit from Epidemic.` : e.message);
  }
  const p = r.repeat;
  console.log(`made: ${r.record.title} -> ${r.record.ready}, ${r.durSec.toFixed(1)} s`);
  console.log(`  plays to ${p.to.toFixed(1)} s, then ${p.from.toFixed(1)}-${p.to.toFixed(1)} s again (${p.bars} bars, match ${p.similarity.toFixed(3)}) ${r.repeats === 1 ? 'once' : `${r.repeats} times`}, with ${s.extend.crossfadeSec} s crossfades`);
  console.log('Listen to the join before you use it: yt audio sfx studio plays the track on the music lane.');
  return reindexMusic(ctx, fail);
}
