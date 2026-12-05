// yt audio sfx list          the sound library (config audio.sfx.dir) against its SOURCES.md (config audio.sfx.sources)
// yt audio sfx check [cut]   the cut list's sound cues: each one's file, level and the ceiling the voice sets, and the effects budget per minute
// yt audio sfx moments [cut] [--json]   the places that may earn an effect (peak beats, scene changes) and the budget left per minute
// yt audio sfx index         measure the sound library (config audio.sfx.library, its inbox/) into index.json
// yt audio sfx inbox        file Freesound, Mixkit and Epidemic Sound downloads (config audio.sfx.downloads) into the library inbox with their licence, then re-index
// yt audio sfx inbox <zip|folder> [--bundle b] [--source s --licence "<text>" --licence-url <url>]   a sound bundle (Sonniss GDC is known) into inbox/<bundle>/,
//   names fixed, a record per sound with the licence PDF as proof, the zip kept in raw/<bundle>/, then re-index
// yt audio sfx add <file...> --source epidemic --id <id> --title "<title>" [--page <url>] [--kind sfx|music]   file Epidemic Sound downloads with a subscription licence record, then re-index
// yt audio sfx gen "<prompt>" [--seconds N] [--loop] [--influence 0.5] [--name x] [--plan name]   one sound from the ElevenLabs sound generation API
//   (key in the Keychain item elevenlabs-api-key), filed into inbox/elevenlabs/ with its prompt, model, date and licence, then re-index
// yt audio sfx find <words...> [--limit N]   search the index by file and folder names
// yt audio sfx check|moments|apply|studio take a Short's list too (shorts/<name>/cut.json): its picks, plan and tones are in its own output folder; the library and cue folder are shared
// yt audio sfx apply [cut.json] [--write]   the studio's picks by timeline time; --write copies the new sounds, adds their SOURCES lines and replaces sfx in cut.json
// yt audio sfx studio [cut.json] [--port N]   a local page: the preview without its library cues, the cues played in the page, swaps saved as picks
// yt audio sfx house [--max-len S] [--fade S] [--port N]   a local page to star the channel's house sounds by kind, in order
// yt audio sfx house export <folder> [--kinds a,b] [--max-len S]   the starred sounds as <kind>-<n>.wav (48 kHz) plus SOURCES.md, for another project; never overwrites
//
// The library holds licensed files only (AGENTS.md: generated effects only through sfx gen, with a licence record (owner, 2026-12-05); no other agent-made sound, except a data-sonification tone, kept in the video's audio/sonification folder, not here). Every
// file has a SOURCES line: name | URL | licence | date.
import fs from 'node:fs';
import path from 'node:path';

import { expandHome } from '../core/lib/project.mjs';
import { isRecording } from '../../hooks/lib/context.mjs';
import { cueCeilingDb, peakDb, sfxDir, sfxLibrary, sfxSettings, sfxSources, voicePeakFor } from './lib/sfx.mjs';
import { buildIndex, loadIndex, rankAlternatives, readHouse, readHouseSet, writeIndex } from './lib/sfx-library.mjs';
import { exportHouse } from './lib/sfx-house-export.mjs';
import { addEpidemic } from './lib/sfx-add.mjs';
import { musicSettings } from './lib/music-library.mjs';
import { fileDownloads, freesoundSearchUrl } from './lib/sfx-inbox.mjs';
import { applyPicks, readPicks } from './lib/sfx-picks.mjs';
import { fileGenerated, generate, genOptions, manifestList } from './lib/sfx-gen.mjs';
import { fileBundle } from './lib/sfx-bundle.mjs';
import { readCut } from '../roughcut/lib/cut.mjs';
import { fmtTimeline, timelineStarts } from '../roughcut/lib/timeline.mjs';
import { budgetSettings, cueBudget, effectMoments, minuteCounts, planStampNote } from './lib/sfx-budget.mjs';
import { cutStampOf } from '../roughcut/lib/stamp.mjs';
import { withList } from '../core/lib/short.mjs';

/**
 * The effects budget as lines for check and moments: the whole cut against audio.sfx.budget, then one line per minute, then
 * what lint will say about it.
 */
function budgetLines(list, cut, config, head = 'budget') {
  const b = budgetSettings(config);
  const totalSec = timelineStarts(cut).at(-1)?.end ?? 0;
  const minutes = minuteCounts(list, { totalSec, settings: b });
  const effects = minutes.reduce((n, m) => n + m.effects, 0);
  const allowed = Math.floor((b.avgPerMin * Math.max(totalSec, 60)) / 60 + 1e-9);
  const out = [`${head}: ${effects} of ${allowed} effects in ${fmtTimeline(totalSec)} (${b.avgPerMin} a minute on average, at most ${b.maxInAnyMin} in any minute, ${b.maxFirstMin} in the first)`];
  for (const m of minutes) {
    const extra = [m.memes ? `${m.memes} meme` : '', m.waived ? `${m.waived} waived` : ''].filter(Boolean).join(', ');
    const cap = m.minute === 0 ? Math.min(b.maxFirstMin, b.maxInAnyMin) : b.maxInAnyMin;
    out.push(`  ${fmtTimeline(m.minute * 60)}  ${m.effects} effect(s)${extra ? ` (${extra})` : ''}, ${Math.max(0, cap - m.effects)} left`);
  }
  const r = cueBudget(list, { totalSec, settings: b });
  for (const x of r.problems) out.push(`problem: sfx cue ${x.cue} at ${fmtTimeline(x.at)}: ${x.text}`);
  for (const x of r.warnings) out.push(`warning: sfx cue ${x.cue} at ${fmtTimeline(x.at)}: ${x.text}`);
  if (r.problems.length) out.push('yt cut lint fails on these problems.');
  return out;
}

/**
 * The cues of <output>/audio/sfx-proposal.json as cues for the budget ({ at, file, moment }), or null with no file or a broken one.
 * A cue outside the cut (0 to totalSec) is left out, as the studio leaves it out, so both count the same cues. The array carries
 * the plan's cut stamp as `stamp` (undefined when it has none).
 */
function readProposedCues(config, totalSec = Infinity) {
  const file = config?.paths?.output ? path.join(config.paths.output, 'audio', 'sfx-proposal.json') : null;
  if (!file || !fs.existsSync(file)) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    const cues = (Array.isArray(raw?.cues) ? raw.cues : []).filter((c) => typeof c?.at === 'number' && c.at >= 0 && c.at <= totalSec).map((c) => ({ at: c.at, file: 'proposed', moment: typeof c.moment === 'string' ? c.moment : '' }));
    return Object.assign(cues, { stamp: raw?.stamp });
  } catch {
    return null;
  }
}

const SOUND = /\.(wav|mp3|ogg|flac|aif|aiff|m4a)$/i;

/**
 * The lines of the "In the library" section of SOURCES.md: "- file | URL | licence | date". The "To fetch" section is
 * a shopping list for the owner, not the library, and is not read.
 */
export function parseSources(text) {
  const out = [];
  let inLibrary = false;
  for (const line of String(text).split('\n')) {
    const h = /^##\s+(.*)$/.exec(line);
    if (h) {
      inLibrary = /^in the library/i.test(h[1].trim());
      continue;
    }
    if (!inLibrary) continue;
    const m = /^-\s+(.+)$/.exec(line);
    if (!m) continue;
    const [file, url = '', licence = '', date = ''] = m[1].split('|').map((x) => x.trim());
    out.push({ file, url, licence, date });
  }
  return out;
}

/** Problems of a library: files is the folder's listing, lines what SOURCES.md says. */
export function libraryProblems(files, lines) {
  const sounds = files.filter((f) => SOUND.test(f));
  const out = [];
  for (const f of sounds) if (!lines.some((l) => l.file === f)) out.push(`${f} has no line in SOURCES.md`);
  for (const l of lines) {
    if (!sounds.includes(l.file)) out.push(`${l.file} is in SOURCES.md but not in the folder`);
    if (!/^https?:\/\//.test(l.url)) out.push(`${l.file}: the URL is missing`);
    if (!l.licence) out.push(`${l.file}: the licence is missing`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(l.date)) out.push(`${l.file}: the date must be YYYY-MM-DD`);
  }
  // a line for a file that is not in the folder was already named above; a bad line has no file to name
  return [...new Set(out)];
}

function listing(config) {
  const dir = sfxDir(config);
  const files = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
  const srcFile = sfxSources(config);
  const lines = fs.existsSync(srcFile) ? parseSources(fs.readFileSync(srcFile, 'utf8')) : [];
  return { dir, files, lines, problems: fs.existsSync(srcFile) ? libraryProblems(files, lines) : [`no SOURCES.md at ${srcFile}`] };
}

/** The refusal every sound command that runs ffmpeg gives while OBS records. */
export const RECORDING = 'OBS is recording; this measures sound with ffmpeg and would make the recording stutter. Run it after yt rec stop.';

const refuseWhileRecording = (ctx, fail) => {
  if (isRecording(ctx.config, ctx.root)) fail(RECORDING);
};

/** Measures the library into index.json and prints the summary. fail(message) must not return (it exits or throws). */
export function reindex(ctx, fail) {
  refuseWhileRecording(ctx, fail);
  const lib = sfxLibrary(ctx.config);
  let index;
  try {
    index = buildIndex({ libraryDir: lib, previous: loadIndex(lib) });
  } catch (e) {
    fail(e.message);
  }
  writeIndex(lib, index);
  const counts = {};
  for (const e of index.entries) counts[e.source] = (counts[e.source] ?? 0) + 1;
  const summary = Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(', ');
  console.log(`${index.entries.length} sounds offered (${summary})`);
  for (const n of index.notOffered) console.log(`  not offered: ${n.file} (${n.why})`);
}

/** The `yt audio sfx` command. helpers: fail, readCutFile, voiceFile from audio.mjs. */
export function sfx(baseCtx, argv, { fail, readCutFile, voiceFile }) {
  const [sub, ...rest] = argv;
  let ctx = baseCtx;
  // a Short (shorts/<name>/cut.json) keeps its picks, plan, tones and memes in its own output folder, and its voice is its own;
  // the library and the cue folder (audio.sfx.dir) stay shared, as the cues a Short names are files of that folder
  const forList = (file) => {
    try {
      return withList(baseCtx, file);
    } catch (e) {
      return fail(e.message);
    }
  };
  if (sub === 'list') {
    const l = listing(ctx.config);
    const sounds = l.files.filter((f) => SOUND.test(f));
    console.log(`${sounds.length} sound(s) in ${l.dir}`);
    for (const f of sounds) {
      const line = l.lines.find((x) => x.file === f);
      console.log(`  ${f}  ${line ? `${line.licence}, ${line.date}` : 'NO SOURCES LINE'}`);
    }
    for (const p of l.problems) console.log(`problem: ${p}`);
    if (l.problems.length) fail(`${l.problems.length} problem(s) in the sound library`);
    return;
  }
  if (sub === 'check') {
    if (rest.length > 1) fail('usage: yt audio sfx check [cut.json]');
    const { file: checkFile, raw } = readCutFile(ctx, rest[0]);
    ctx = forList(checkFile);
    let cut;
    try {
      cut = readCut(raw, { config: ctx.config });
    } catch (e) {
      fail(e.message);
    }
    const l = listing(ctx.config);
    const s = sfxSettings(ctx.config);
    const { peak: voicePeak, assumed } = voicePeakFor(voiceFile(ctx), ctx.config);
    const ceiling = cueCeilingDb(voicePeak, s.maxBelowVoiceDb);
    console.log(`${cut.sfx.length} cue(s); ${assumed ? `no voice recording yet, so cues are held under ${ceiling.toFixed(1)} dB, as under a voice brought to its usual peak of ${voicePeak.toFixed(1)} dB` : `voice peak ${voicePeak.toFixed(1)} dB, cues held under ${ceiling.toFixed(1)} dB`}`);
    let bad = 0;
    for (const c of cut.sfx) {
      const peak = peakDb(path.join(l.dir, c.file));
      const at = peak + c.gain;
      const turn = ceiling !== null && at > ceiling ? `, the mix turns it down ${(at - ceiling).toFixed(1)} dB` : '';
      const lic = l.lines.find((x) => x.file === c.file);
      if (!lic) bad++;
      console.log(`  ${c.at.toFixed(2)} s  ${c.file}  peak ${at.toFixed(1)} dB${turn}${lic ? '' : '  NO SOURCES LINE'}`);
    }
    budgetLines(raw.sfx, cut, ctx.config).forEach((x) => console.log(x));
    if (bad) fail(`${bad} cue(s) use a file with no SOURCES line`);
    return;
  }
  if (sub === 'moments') {
    const json = rest.includes('--json');
    const pos = rest.filter((a) => a !== '--json');
    if (pos.length > 1 || pos.some((a) => a.startsWith('--'))) fail('usage: yt audio sfx moments [cut.json] [--json]');
    const { file, raw } = readCutFile(ctx, pos[0]);
    ctx = forList(file);
    let cut;
    try {
      cut = readCut(raw, { config: ctx.config });
    } catch (e) {
      fail(`the cut list ${file} has problems; run yt cut lint: ${e.message.split('\n')[0]}`);
    }
    const starts = timelineStarts(cut);
    const totalSec = starts.at(-1)?.end ?? 0;
    const moments = effectMoments(cut, starts);
    const b = budgetSettings(ctx.config);
    const minutes = minuteCounts(raw.sfx, { totalSec, settings: b });
    // the sound plan's proposed cues (/yt:sfx), counted with the cut's own, so a plan can be checked before the owner sees it
    const planned = readProposedCues(ctx.config, totalSec);
    const both = planned ? [...(raw.sfx ?? []), ...planned] : null;
    // the cut's stamp: /yt:sfx writes it into the plan, so a plan made before a retime is caught here and in the studio
    const stamp = cutStampOf({ raw, file, root: ctx.root });
    const stale = planned ? planStampNote(planned.stamp, stamp) : null;
    if (json) return console.log(JSON.stringify({ cut: file, stamp, totalSec, budget: { avgPerMin: b.avgPerMin, maxInAnyMin: b.maxInAnyMin, maxFirstMin: b.maxFirstMin, minGapSec: b.minGapSec, total: Math.floor(b.avgPerMin * Math.max(totalSec, 60) / 60 + 1e-9) }, moments, minutes, ...(both ? { proposed: planned.length, ...(stale ? { stale } : {}), withProposal: minuteCounts(both, { totalSec, settings: b }), withProposalProblems: cueBudget(both, { totalSec, settings: b }).problems } : {}) }, null, 2));
    console.log(`${moments.length} moment(s) that may earn an effect in ${path.basename(file)} (a peak beat or a scene change); effects go on story moments only:`);
    for (const m of moments) console.log(`  ${fmtTimeline(m.startSec)}  beat ${String(m.beat).padEnd(3)}  ${m.kind.padEnd(10)}  ${m.label}`);
    budgetLines(raw.sfx, cut, ctx.config).forEach((x) => console.log(x));
    if (stale) console.log(`warning: ${stale}`);
    if (both) budgetLines(both, cut, ctx.config, `with the sound plan (${planned.length} proposed)`).forEach((x) => console.log(x));
    return undefined;
  }
  if (sub === 'index') {
    if (rest.length) fail('usage: yt audio sfx index');
    return reindex(ctx, fail);
  }
  if (sub === 'inbox' && rest.length) {
    const usage = 'usage: yt audio sfx inbox <bundle.zip|folder> [--bundle <name>] [--source <name> --licence "<text>" --licence-url <url> [--page <url>]]';
    const pos = [];
    const flags = {};
    const names = { '--bundle': 'bundle', '--source': 'source', '--licence': 'licence', '--licence-url': 'licenceUrl', '--page': 'pageUrl' };
    for (let i = 0; i < rest.length; i++) {
      if (names[rest[i]]) {
        if (i + 1 >= rest.length) fail(usage);
        flags[names[rest[i]]] = rest[++i];
      } else if (rest[i].startsWith('--')) fail(usage);
      else pos.push(rest[i]);
    }
    if (pos.length !== 1) fail(usage);
    refuseWhileRecording(ctx, fail);
    let r;
    try {
      r = fileBundle({ src: path.resolve(pos[0]), libraryDir: sfxLibrary(ctx.config), flags });
    } catch (e) {
      fail(e.message);
    }
    console.log(`${r.info.bundle}: ${r.added.length} sound(s) recorded, ${r.skipped.length} already there at the same size, licence proof ${r.proof}`);
    for (const c of r.conflicts) console.log(`  conflict, left alone: ${c} (a file of that name with another size is already in the inbox)`);
    for (const u of r.unsafe) console.log(`  refused, unsafe path: ${u}`);
    if (r.zip) console.log(r.zip.moved ? `  zip kept in ${path.dirname(r.zip.to)}` : `  zip left at ${r.zip.from}${r.zip.why ? ` (${r.zip.why})` : ''}`);
    return reindex(ctx, fail);
  }
  if (sub === 'inbox') {
    if (rest.length) fail('usage: yt audio sfx inbox');
    refuseWhileRecording(ctx, fail);
    const lib = sfxLibrary(ctx.config);
    return fileDownloads({ downloads: path.resolve(expandHome(sfxSettings(ctx.config).downloads)), libraryDir: lib, musicMinSec: musicSettings(ctx.config).minSec }).then(
      (r) => {
        console.log(`${r.filed.length} filed, ${r.left.length} left in Downloads, ${r.duplicates.length} duplicate(s) set aside`);
        for (const f of r.filed) console.log(`  filed: ${path.basename(f.from)} -> ${f.record.file}`);
        for (const f of r.filed) if (f.record.source === 'epidemic' && f.record.epidemic_id === null) console.log(`  filed without an Epidemic id: ${path.basename(f.from)}; run yt audio sfx add "${path.join(lib, 'inbox', f.record.file)}" --source epidemic --id <uuid> --title "${f.record.title}" to record it`);
        for (const l of r.left) console.log(`  left: ${l.file} (${l.why})`);
        for (const d of r.duplicates) console.log(`  duplicate: ${path.basename(d.from)} -> ${path.relative(lib, d.to)}`);
        if (r.filed.length) reindex(ctx, fail);
      },
      (e) => {
        // a failed move part-way: say what did move (its records are written), then fail
        for (const f of e.filed ?? []) console.log(`  filed: ${path.basename(f.from)} -> ${f.record.file}`);
        fail(e.message);
      },
    );
  }
  if (sub === 'add') {
    const usage = 'usage: yt audio sfx add <file...> --source epidemic --id <epidemic id> --title "<title>" [--page <url>] [--kind sfx|music]';
    const files = [];
    const o = {};
    for (let i = 0; i < rest.length; i++) {
      const a = rest[i];
      if (['--source', '--id', '--title', '--page', '--kind'].includes(a)) {
        if (i + 1 >= rest.length) fail(usage);
        o[a.slice(2)] = rest[++i];
      } else if (a.startsWith('--')) fail(usage);
      else files.push(a);
    }
    if (!files.length || !o.source || !o.id || !o.title) fail(usage);
    if (o.kind === 'music') fail('--kind music no longer files into the sound library: use yt audio music add <file> --id <uuid> --title "<title>" [--bpm N] [--moods a,b] [--genres a,b]');
    if (o.source !== 'epidemic') fail(`--source ${o.source} is not supported: only epidemic (Freesound and Mixkit go through yt audio sfx inbox)`);
    refuseWhileRecording(ctx, fail);
    let r;
    try {
      r = addEpidemic({ files: files.map((f) => path.resolve(f)), libraryDir: sfxLibrary(ctx.config), id: o.id, title: o.title, page: o.page ?? null, kind: o.kind ?? 'sfx' });
    } catch (e) {
      for (const a of e.added ?? []) console.log(`  added: ${path.basename(a.from)} -> ${a.record.file}`);
      // what was copied and recorded is in the library now: measure it, then fail with the original error
      if (e.recorded && e.added?.length) reindex(ctx, fail);
      fail(e.message);
    }
    console.log(`${r.added.length} added, ${r.duplicates.length} duplicate(s) set aside${r.updated.length ? `, ${r.updated.length} given an id` : ''}`);
    for (const u of r.updated) console.log(`  id recorded: ${path.basename(u.from)} -> ${u.file}`);
    for (const a of r.added) console.log(`  added: ${path.basename(a.from)} -> ${a.record.file}`);
    for (const d of r.duplicates) console.log(`  duplicate: ${path.basename(d.from)} -> ${path.relative(sfxLibrary(ctx.config), d.to)}`);
    console.log('Epidemic sounds are for a video published while the subscription is active, on a safelisted channel. They never join the house set.');
    if (r.added.length || r.updated.length) reindex(ctx, fail);
    return;
  }
  if (sub === 'gen') {
    const usage = 'usage: yt audio sfx gen "<prompt>" [--seconds N] [--loop] [--influence 0.5] [--name x] [--plan name]';
    const words = [];
    const o = {};
    for (let i = 0; i < rest.length; i++) {
      const a = rest[i];
      if (a === '--loop') o.loop = true;
      else if (['--seconds', '--influence', '--name', '--plan'].includes(a)) {
        if (i + 1 >= rest.length) fail(usage);
        o[a.slice(2)] = rest[++i];
      } else if (a.startsWith('--')) fail(usage);
      else words.push(a);
    }
    if (words.length !== 1) fail(`${usage}\n(put the prompt in quotes)`);
    let opts;
    try {
      opts = genOptions({ prompt: words[0], seconds: o.seconds === undefined ? null : Number(o.seconds), loop: o.loop, influence: o.influence === undefined ? 0.5 : Number(o.influence), name: o.name ?? null, plan: o.plan ?? sfxSettings(ctx.config).genPlan ?? null });
    } catch (e) {
      fail(e.message);
    }
    refuseWhileRecording(ctx, fail);
    const lib = sfxLibrary(ctx.config);
    try {
      manifestList(lib);
    } catch (e) {
      fail(e.message);
    }
    return generate(opts, ctx.sfxGen ?? {}).then(
      ({ bytes, format }) => {
        let r;
        try {
          r = fileGenerated({ libraryDir: lib, bytes, format, o: opts });
        } catch (e) {
          fail(e.message);
        }
        console.log(`generated: ${r.record.file} (${format}, ${(bytes.length / 1024).toFixed(0)} KB)`);
        console.log(`licence: ${r.record.licence}, ${r.record.licence_url}`);
        reindex(ctx, fail);
      },
      (e) => fail(e.message),
    );
  }
  if (sub === 'find') {
    const words = [];
    let limit = sfxSettings(ctx.config).alternatives;
    for (let i = 0; i < rest.length; i++) {
      if (rest[i] === '--limit') {
        limit = Number(rest[++i]);
        if (!Number.isInteger(limit) || limit < 1) fail('--limit needs a whole number of 1 or more');
      } else words.push(rest[i]);
    }
    if (!words.length) fail('usage: yt audio sfx find <words...> [--limit N]');
    const lib = sfxLibrary(ctx.config);
    const index = loadIndex(lib);
    if (!index) fail('no index yet: run yt audio sfx index first');
    const found = rankAlternatives({ entries: index.entries, house: readHouse(lib), current: null, query: words.join(' '), limit });
    if (!found.length) console.log(`nothing in the library matches "${words.join(' ')}"`);
    for (const e of found) console.log(`${e.id}  ${e.durSec.toFixed(2)} s  ${e.source}  ${e.licence}  ${e.file}`);
    console.log(`Freesound: ${freesoundSearchUrl(words.join(' '), sfxSettings(ctx.config).freesound.maxSec)}`);
    return;
  }
  if (sub === 'apply') {
    const write = rest.includes('--write');
    const pos = rest.filter((a) => a !== '--write');
    if (pos.length > 1 || pos.some((a) => a.startsWith('--'))) fail('usage: yt audio sfx apply [cut.json] [--write]');
    const { file, raw } = readCutFile(ctx, pos[0]);
    ctx = forList(file);
    let picks;
    try {
      picks = readPicks(ctx.config);
    } catch (e) {
      fail(e.message);
    }
    if (!picks) fail('no picks yet: open yt audio sfx studio');
    if (write) refuseWhileRecording(ctx, fail);
    let r;
    try {
      r = applyPicks({ config: ctx.config, root: ctx.root, cutFile: file, raw, picks, write });
    } catch (e) {
      fail(e.message);
    }
    if (!r.lines.length) return console.log('No changes. Nothing written.');
    for (const l of r.lines) console.log(l);
    for (const c of r.copies) console.log(`New sounds: ${c.name} (${c.licence})${c.pending ? ' (a file with this name is already in the cue folder; compared on --write)' : ''}`);
    if (!write) console.log('Nothing written. Run again with --write to apply.');
    else console.log('Written. Next: yt build. The new SOURCES.md lines go in the next foundation commit.');
    return;
  }
  if (sub === 'studio') {
    const pos = [];
    let port;
    for (let i = 0; i < rest.length; i++) {
      if (rest[i] === '--port') {
        port = Number(rest[++i]);
        if (!Number.isInteger(port) || port < 0 || port > 65535) fail('--port needs a port number (0 picks a free one)');
      } else pos.push(rest[i]);
    }
    if (pos.length > 1 || pos.some((a) => a.startsWith('--'))) fail('usage: yt audio sfx studio [cut.json] [--port N]');
    refuseWhileRecording(ctx, fail);
    const { file } = readCutFile(ctx, pos[0]);
    ctx = forList(file);
    // loaded here, not at the top: the studio pulls in the preview and server code the other subcommands do not need
    return import('./sfx-studio.mjs').then(({ runStudio }) => runStudio(ctx, { cutFile: file, port })).catch((e) => fail(e.message));
  }
  if (sub === 'house' && rest[0] !== 'export') {
    const usage = 'usage: yt audio sfx house [--max-len S] [--fade S] [--port N]';
    let port;
    let maxLen = null;
    let fade = null;
    for (let i = 0; i < rest.length; i++) {
      if (rest[i] === '--port') {
        port = Number(rest[++i]);
        if (!Number.isInteger(port) || port < 0 || port > 65535) fail('--port needs a port number (0 picks a free one)');
      } else if (rest[i] === '--max-len') {
        maxLen = Number(rest[++i]);
        if (!(maxLen > 0) || !Number.isFinite(maxLen)) fail('--max-len needs a length in seconds, like --max-len 0.9');
      } else if (rest[i] === '--fade') {
        fade = Number(rest[++i]);
        if (!(fade >= 0) || !Number.isFinite(fade)) fail('--fade needs a length in seconds, like --fade 0.1');
      } else fail(usage);
    }
    if (fade !== null && maxLen === null) fail('--fade goes with --max-len, like --max-len 0.9 --fade 0.1');
    if (fade !== null && fade > maxLen) fail('--fade must not be longer than --max-len');
    // loaded here, not at the top: the page and its server are not needed by the other subcommands
    return import('./sfx-house.mjs').then(({ runHouse }) => runHouse(ctx, { port, maxLen, fade })).catch((e) => fail(e.message));
  }
  if (sub === 'house') {
    const pos = [];
    let kinds = null;
    let maxLen = null;
    const args = rest.slice(1);
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '--kinds') {
        kinds = String(args[++i] ?? '').split(',').map((k) => k.trim()).filter(Boolean);
        if (!kinds.length) fail('--kinds needs kind names, like --kinds tap,click');
      } else if (args[i] === '--max-len') {
        maxLen = Number(args[++i]);
        if (!(maxLen > 0)) fail('--max-len needs a length in seconds, like --max-len 0.9');
      } else pos.push(args[i]);
    }
    if (pos.length !== 1 || pos[0].startsWith('--')) fail('usage: yt audio sfx house export <folder> [--kinds a,b] [--max-len S]');
    refuseWhileRecording(ctx, fail);
    const lib = sfxLibrary(ctx.config);
    const index = loadIndex(lib);
    if (!index) fail('no index yet: run yt audio sfx index first');
    let r;
    try {
      r = exportHouse({ libraryDir: lib, index, house: readHouseSet(lib), folder: path.resolve(pos[0]), kinds, maxLen });
    } catch (e) {
      fail(e.message);
    }
    const byId = new Map(index.entries.map((e) => [e.id, e]));
    for (const f of r.files) {
      const e = byId.get(f.id);
      console.log(`${f.name}  ${f.durSec.toFixed(2)} s  ${e.source}  ${e.licence}${f.overMax ? `  longer than ${maxLen} s: the outside build cuts it` : ''}`);
    }
    console.log(`Wrote ${r.files.length} files and SOURCES.md to ${path.resolve(pos[0])}.`);
    return;
  }
  fail('usage: yt audio sfx list | check [cut.json] | moments [cut.json] [--json] | index | inbox [<zip|folder>] | gen "<prompt>" [--seconds N] [--loop] [--influence 0.5] [--name x] [--plan name] | add <file...> --source epidemic --id <id> --title <title> | find <words...> [--limit N] | apply [cut.json] [--write] | studio [cut.json] [--port N] | house [--max-len S] [--fade S] [--port N] | house export <folder> [--kinds a,b] [--max-len S]');
}
