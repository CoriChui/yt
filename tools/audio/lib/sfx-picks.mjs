// The owner's sound picks from the studio, and what `yt audio sfx apply` does with them.
//
// The picks file is <output>/audio/sfx-picks.json:
//   { version: 2, cut: <absolute cut path>, stamp: <cutStampOf at studio start>, base: <cut.sfx as raw JSON>, proposed: ProposedCue[], updated: ISO }
//   ProposedCue = { at: timeline seconds, gain, pitch, file?: cue-folder name, id?: library entry, meme?: vault id (then file is the meme file), sonification?: shot id (then file is in the video's audio/sonification folder),
//                   base?: index of the cut cue it came from (with version 2, a cue without it is an added one) }
//
// apply shows the changes by timeline time. With write it copies the picked library sounds into the cue folder under safe
// names, appends their licence lines to SOURCES.md and replaces only `sfx` in cut.json. Every check runs before the first write.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { memeDir } from '../../meme/lib/vault.mjs';
import { readCut } from '../../roughcut/lib/cut.mjs';
import { cutStampOf } from '../../roughcut/lib/stamp.mjs';
import { timingFile } from './retime.mjs';
import { fmtTimeline, parseTime, timelineStarts } from '../../roughcut/lib/timeline.mjs';
import { readSfx, sfxDir, sfxLibrary, sfxSources, sonificationDir } from './sfx.mjs';
import { loadIndex, sourceFields } from './sfx-library.mjs';

export const picksPath = (config) => path.join(config.paths.output, 'audio', 'sfx-picks.json');

/** The saved picks, or null when there are none. A file that is not readable JSON throws. */
export function readPicks(config) {
  const f = picksPath(config);
  if (!fs.existsSync(f)) return null;
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch (e) {
    throw new Error(`could not read the picks file ${f}: ${e.message}`);
  }
}

/** Writes the picks atomically: a temp file, then a rename. */
export function writePicks(config, picks) {
  const f = picksPath(config);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(`${f}.part`, `${JSON.stringify(picks, null, 2)}\n`);
  fs.renameSync(`${f}.part`, f);
}

const safe = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9.-]/g, '-').replace(/-+/g, '-').replace(/^[-.]+|[-.]+$/g, '');

/**
 * The cue-folder name of a library entry: <source>-<pack>-<file stem>[-take<N>]<ext>, lower case, only a-z 0-9 . and -,
 * at most 80 characters before the extension (a region is cut to .wav; N is entry.take, 1 when not known). The source is
 * written once: a pack named like the source is left out, and so is a leading "<source>-" of the stem (mixkit-pop.wav, not
 * mixkit-mixkit-mixkit-pop.wav). A name in `taken` (lower case) gets -2, -3 ... before the extension.
 */
export function promoteName(entry, taken = new Set()) {
  const ext = entry.region ? '.wav' : `.${safe(path.extname(entry.file).slice(1)) || 'wav'}`;
  const source = safe(entry.source);
  const pack = safe(entry.pack) === source ? '' : safe(entry.pack);
  let stem = safe(path.basename(entry.file, path.extname(entry.file)));
  if (source && stem.startsWith(`${source}-`)) stem = stem.slice(source.length + 1);
  const suffix = entry.region ? `-take${entry.take ?? 1}` : '';
  const body = safe([source, pack, stem].filter(Boolean).join('-') || 'sound');
  const head = body.slice(0, Math.max(1, 80 - suffix.length)).replace(/[-.]+$/, '');
  const base = `${head}${suffix}`;
  let name = `${base}${ext}`;
  for (let n = 2; taken.has(name); n++) name = `${base}-${n}${ext}`;
  return name;
}

/** True when a retime --write ran after `since` (an ISO time): the beats moved. */
export function retimedSince(config, since) {
  try {
    const t = timingFile(config);
    return JSON.parse(fs.readFileSync(t, 'utf8')).written === true && fs.statSync(t).mtimeMs >= Date.parse(since ?? 0);
  } catch {
    return false;
  }
}

/**
 * The picks after the beats moved: each proposed cue keeps its beat and its offset into it (the old beat starts are
 * picks.beatStarts, the new ones `starts`), and base becomes the cut's cues now (the retime moved them the same way).
 * Returns { picks } or { error } (a plain reason): no record of the old beats, a different number of beats (one is gone or
 * new, so a beat's number no longer names the same beat), or a different number of cut cues.
 */
export function carryToBeats(picks, starts, nowSfx) {
  const old = picks.beatStarts;
  if (!Array.isArray(old) || !old.length) return { error: 'the picks do not record where the beats were' };
  if (old.length !== starts.length) return { error: `the cut had ${old.length} beats and has ${starts.length}, so a beat is gone or new` };
  if ((picks.base ?? []).length !== nowSfx.length) return { error: 'the sound cues in cut.json were added or removed since the studio opened' };
  const round3 = (n) => Math.round(n * 1000) / 1000;
  const proposed = (picks.proposed ?? []).map((c) => {
    if (typeof c?.at !== 'number') return c;
    let i = old.length - 1;
    while (i > 0 && old[i] > c.at + 1e-9) i--;
    const shift = starts[i] - old[i];
    return Math.abs(shift) < 0.0005 ? c : { ...c, at: round3(c.at + shift) };
  });
  return { picks: { ...picks, base: nowSfx, proposed } };
}

/** Seconds as a cut list time, the form the docs use: m:ss with up to three decimals ("0:07.5"). */
export function fmtAt(sec) {
  const ms = Math.round(sec * 1000);
  const m = Math.floor(ms / 60000);
  const [whole, frac = ''] = ((ms - m * 60000) / 1000).toFixed(3).split('.');
  const dec = frac.replace(/0+$/, '');
  return `${m}:${whole.padStart(2, '0')}${dec ? `.${dec}` : ''}`;
}

const GAIN = -6;
const num = (v, d) => (typeof v === 'number' ? v : d);
const shown = (n) => String(Number(Number(n).toFixed(2)));
const timeOf = (at) => {
  try {
    return parseTime(at, 'at');
  } catch {
    return null;
  }
};
const when = (at) => {
  const t = timeOf(at);
  return t === null ? String(at) : fmtTimeline(t);
};

// one threshold for "this cue moved": the precision the cut list is written in (milliseconds)
const MOVED = 0.0005;

/** The picks file format the studio writes. 2: a proposed cue that came from the cut always carries `base`; one without it was added. */
export const PICKS_VERSION = 2;

/**
 * Which base cue each proposed cue came from. With version 2 or later: by its `base` index only. With no version (old picks files):
 * by `base` when any proposed cue carries one, else by position.
 * Returns { match: (baseCue|null)[] and refs: (base index|null)[] (both parallel to proposed), removed: the base cues no proposed cue came from }.
 */
export function matchCues(base, proposed, version) {
  const b = base ?? [];
  const p = proposed ?? [];
  const byRef = version >= PICKS_VERSION || p.some((c) => Number.isInteger(c?.base));
  const used = new Set();
  const refs = p.map((c, i) => {
    const bi = byRef ? c?.base : i;
    if (!Number.isInteger(bi) || bi < 0 || bi >= b.length || used.has(bi)) return null;
    used.add(bi);
    return bi;
  });
  return { match: refs.map((bi) => (bi === null ? null : b[bi])), refs, removed: b.filter((_, i) => !used.has(i)) };
}

/**
 * The changes from the cut's cues (base, raw JSON) to the proposed ones, one line each in timeline time. Proposed cues are matched to base
 * cues as matchCues does (version: the picks file's); one with no base cue is added, a base cue no proposed cue came from is removed.
 * entryOf(id) names a library pick that has no file yet.
 */
export function diffPicks(base, proposed, { entryOf = () => null, version } = {}) {
  const lines = [];
  const nameOf = (c) => (c.file ?? (c.id ? (entryOf(c.id) ? promoteName(entryOf(c.id)) : c.id) : '?'));
  const { match, removed } = matchCues(base, proposed, version);
  (proposed ?? []).forEach((p, i) => {
    const b = match[i];
    if (!b) return lines.push(`${fmtTimeline(p.at)} added: ${nameOf(p)}`);
    const from = nameOf(b);
    const to = nameOf(p);
    const parts = [];
    const bt = timeOf(b.at);
    if (bt === null || Math.abs(bt - p.at) > MOVED) parts.push(bt !== null && Math.abs(bt - p.at) < 0.1 ? `moved from ${fmtAt(bt)} to ${fmtAt(p.at)}` : `moved from ${when(b.at)}`);
    if (from !== to) parts.push(`${from} to ${to}`);
    if (num(b.gain, GAIN) !== num(p.gain, GAIN)) parts.push(`gain ${shown(num(b.gain, GAIN))} to ${shown(num(p.gain, GAIN))} dB`);
    if (num(b.pitch, 0) !== num(p.pitch, 0)) parts.push(`pitch ${shown(num(b.pitch, 0))} to ${shown(num(p.pitch, 0))}`);
    // what the cue is for (the effects budget, audio.sfx.budget): a moment or a role written in the studio
    if (p.moment !== undefined && p.moment !== b.moment) parts.push(`moment "${p.moment}"`);
    if (p.role !== undefined && p.role !== b.role) parts.push(`role ${p.role}`);
    if (!parts.length) return;
    const head = from !== to ? parts.filter((x) => / to /.test(x) && !/^(gain|pitch|moved)/.test(x)) : [];
    const rest = parts.filter((x) => !head.includes(x));
    lines.push(`${fmtTimeline(p.at)} ${head.length ? [...head, ...rest].join(', ') : `${to}: ${rest.join(', ')}`}`);
  });
  for (const b of removed) lines.push(`${when(b.at)} removed: ${nameOf(b)}`);
  return lines;
}

const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
/** True when dir is inside a git repo. The walk starts from the real path of the nearest existing ancestor, so a symlink into a repo counts. */
/** A date as YYYY-MM-DD on this machine's clock (not UTC). */
export const localDate = (now) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
/** A SOURCES.md field on one line: no "|" and no line breaks. */
export const clean = (s) => String(s ?? '').replace(/[|\r\n]+/g, ' ').trim();

export const inGitRepo = (dir) => {
  let d = path.resolve(dir);
  while (!fs.existsSync(d) && path.dirname(d) !== d) d = path.dirname(d);
  try {
    d = fs.realpathSync(d);
  } catch {
    /* keep the lexical path */
  }
  for (; ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, '.git'))) return true;
    if (path.dirname(d) === d) return false;
  }
};

/**
 * Cuts src (to region { start, end } when given) into a 48 kHz wav at out, with the deterministic flags the cue copies and the
 * house export share. With overwrite false an existing out is refused: ffmpeg -n alone exits 0 without writing, so out is checked
 * before the run and an "already exists" message in stderr also turns into a non-zero status. Returns the run result.
 */
export function cutToWav48({ run = spawnSync, src, region = null, out, overwrite = true }) {
  if (!overwrite) {
    try {
      fs.lstatSync(out);
      return { status: 1, stderr: `File '${out}' already exists. Exiting.` };
    } catch {
      /* free to write */
    }
  }
  const cut = region ? ['-ss', String(region.start), '-to', String(region.end)] : [];
  const r = run('ffmpeg', ['-v', 'error', overwrite ? '-y' : '-n', '-i', src, ...cut, '-ar', '48000', '-map_metadata', '-1', '-fflags', '+bitexact', '-flags:a', '+bitexact', out], { encoding: 'utf8' });
  if (!overwrite && r && r.status === 0 && /already exists/.test(String(r.stderr ?? ''))) return { ...r, status: 1 };
  return r;
}

/** SOURCES.md text with `lines` added at the end of the "In the library" list. */
export function addSourceLines(text, lines) {
  const all = text.split('\n');
  const h = all.findIndex((l) => /^##\s+in the library\s*$/i.test(l.trim()));
  if (h < 0) throw new Error('SOURCES.md has no "## In the library" section to add the new sounds to');
  let end = all.findIndex((l, i) => i > h && /^##\s/.test(l));
  if (end < 0) end = all.length;
  let last = -1;
  for (let i = h + 1; i < end; i++) if (all[i].trim()) last = i;
  if (last >= 0) all.splice(last + 1, 0, ...lines);
  else all.splice(h + 1, 0, '', ...lines);
  return all.join('\n');
}

/**
 * Checks the picks against the cut and the library, then (write) puts them in place. Returns { lines, copies: [{ id, name, licence }] }
 * (copies: the sounds newly put in the cue folder). Throws a plain message, before anything is written, when:
 * the picks are for another cut file, the cut changed since the studio opened, a picked sound is gone from the library,
 * the result fails readSfx, or a name cannot be placed. Writes in order: copies, SOURCES.md, cut.json (a temp file, then a rename).
 */
export function applyPicks({ config, root, cutFile, raw, picks: given, index = loadIndex(sfxLibrary(config)), write = false, run = spawnSync, now = new Date() }) {
  let picks = given;
  if (path.resolve(picks.cut ?? '') !== path.resolve(cutFile)) throw new Error(`these picks are for ${picks.cut}`);
  let cut;
  try {
    // the current cue list is not checked here, so apply can repair a broken one; the proposed list is checked below
    cut = readCut({ ...raw, sfx: undefined }, { config });
  } catch (e) {
    throw new Error(`cut.json does not pass its own checks: ${e.message}`);
  }
  const starts = timelineStarts(cut);
  if (cutStampOf({ raw, file: cutFile, root }) !== picks.stamp) {
    // the beats moved (a retime --write): a pick keeps its beat and its offset into it, so it is carried to the new times
    // and the cue list in cut.json (moved by the retime itself) is the new base. Only when the beats are the same beats.
    const carried = carryToBeats(picks, starts.map((x) => x.start), raw.sfx ?? []);
    if (carried.error) throw new Error(`${retimedSince(config, picks.updated) ? 'the cut was retimed' : 'the cut changed since the studio opened'}; open the studio again (${carried.error})`);
    picks = carried.picks;
  }
  if (!isDeepStrictEqual(picks.base ?? [], raw.sfx ?? [])) throw new Error('the sound cues in cut.json changed since the studio opened; open the studio again');
  if (!Array.isArray(picks.proposed)) throw new Error('the picks file has no list of proposed cues');
  const totalSec = starts.length ? starts[starts.length - 1].end : 0;

  const library = sfxLibrary(config);
  const dir = sfxDir(config);
  const sourcesFile = sfxSources(config);
  const entries = new Map((index?.entries ?? []).map((e) => [e.id, e]));
  const siblings = (e) => (index?.entries ?? []).filter((x) => x.file === e.file && x.region).sort((a, b) => a.region.start - b.region.start);

  const refs = picks.proposed.filter((p) => p?.base !== undefined).map((p) => p.base);
  if (refs.some((r, i) => !Number.isInteger(r) || r < 0 || r >= (picks.base ?? []).length || refs.indexOf(r) !== i)) throw new Error('the picks name a base cue that is not in the cut list; open the studio again');

  // which library entries are picked, in order of first use
  const picked = new Map();
  picks.proposed.forEach((p, i) => {
    if (!p || typeof p !== 'object' || typeof p.at !== 'number' || !Number.isFinite(p.at) || p.at < 0) throw new Error(`picked cue ${i + 1} has no valid timeline time (0 or more seconds)`);
    if ((p.file === undefined) === (p.id === undefined)) throw new Error(`picked cue ${i + 1} at ${fmtTimeline(p.at)} needs exactly one of file and id`);
    if (p.id === undefined || picked.has(p.id)) return;
    const e = entries.get(p.id);
    if (!e || !fs.existsSync(path.join(library, 'inbox', e.file))) throw new Error(`cue at ${fmtTimeline(p.at)} uses ${p.id}, which is no longer in the library`);
    picked.set(p.id, e);
  });

  // destination names: reuse a byte-identical file already in the cue folder, never overwrite another
  const present = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
  const srcLines = fs.existsSync(sourcesFile) ? fs.readFileSync(sourcesFile, 'utf8') : null;
  const listed = new Set();
  for (const l of (srcLines ?? '').split('\n')) {
    const m = /^-\s+([^|]+?)\s*(\||$)/.exec(l);
    if (m) listed.add(m[1].toLowerCase());
  }
  const taken = new Set([...present.map((f) => f.toLowerCase()), ...listed]);
  const planned = new Set();
  const plan = new Map(); // id -> { entry, name, copy, needsLine }
  for (const [id, e0] of picked) {
    const sib = e0.region ? siblings(e0) : [];
    const entry = e0.region ? { ...e0, take: Math.max(1, sib.findIndex((x) => x.id === e0.id) + 1) } : e0;
    const srcAbs = path.join(library, 'inbox', entry.file);
    const tried = new Set();
    let name = promoteName(entry, tried);
    let copy = true;
    let needsLine = true;
    let pending = false;
    while (taken.has(name)) {
      const exists = present.find((f) => f.toLowerCase() === name);
      if (exists && !planned.has(name) && entry.region) {
        // a cut region can only be compared once it is cut: that happens on write
        pending = true;
        break;
      }
      if (exists && !planned.has(name) && sha(path.join(dir, exists)) === sha(srcAbs)) {
        name = exists;
        copy = false;
        needsLine = !listed.has(exists.toLowerCase());
        break;
      }
      tried.add(name);
      name = promoteName(entry, tried);
    }
    if (!pending) planned.add(name.toLowerCase());
    taken.add(name.toLowerCase());
    plan.set(id, { id, entry, name, copy, needsLine, srcAbs, pending });
  }

  // the cues as they would be written
  const memeOk = config?.paths?.output ? memeDir(config) : null;
  const sonOk = config?.paths?.output ? sonificationDir(config) : null;
  // new cues are written in the form the cut's own cues use: numbers or "m:ss" strings, and pitch only where the cues carry it
  const baseCues = picks.base ?? [];
  const numeric = typeof baseCues.find((c) => c?.at !== undefined)?.at === 'number';
  const carryPitch = baseCues.some((c) => c && 'pitch' in c);
  const { match } = matchCues(picks.base, picks.proposed, picks.version);
  const buildSfx = () =>
    picks.proposed.map((p, i) => {
      const b = match[i];
      const file = p.id !== undefined ? plan.get(p.id).name : p.file;
      const gain = num(p.gain, GAIN);
      const pitch = num(p.pitch, 0);
      // a cue left as it was stays as written, so a tidy-up never reformats the owner's list (same test as the diff)
      if (b && b.file === file && timeOf(b.at) !== null && Math.abs(timeOf(b.at) - p.at) <= MOVED && num(b.gain, GAIN) === gain && num(b.pitch, 0) === pitch && b.meme === p.meme && b.sonification === p.sonification && (p.moment ?? b.moment) === b.moment && (p.role ?? b.role) === b.role) return b;
      // only the moment or role changed: the cue keeps its own text and gets the new words
      if (b && b.file === file && timeOf(b.at) !== null && Math.abs(timeOf(b.at) - p.at) <= MOVED && num(b.gain, GAIN) === gain && num(b.pitch, 0) === pitch && b.meme === p.meme && b.sonification === p.sonification) return { ...b, ...(p.moment !== undefined ? { moment: p.moment } : {}), ...(p.role !== undefined ? { role: p.role } : {}) };
      const cue = { at: numeric ? Math.round(p.at * 1000) / 1000 : fmtAt(p.at), file, gain };
      if (pitch || carryPitch) cue.pitch = pitch;
      if (p.meme !== undefined) cue.meme = p.meme;
      if (p.sonification !== undefined) cue.sonification = p.sonification;
      // what the cue is for stays with it through a swap: the moment, the role and a waiver (the budget, audio.sfx.budget)
      for (const k of ['moment', 'role', 'qa']) if ((p[k] ?? b?.[k]) !== undefined) cue[k] = p[k] ?? b[k];
      return cue;
    });
  let sfx = buildSfx();
  const incoming = new Set([...plan.values()].map((x) => x.name));
  const problems = [];
  readSfx(sfx, { config, dir, has: (f) => incoming.has(f) || fs.existsSync(path.join(dir, f)), memeDir: memeOk, sonificationDir: sonOk, totalSec, fps: cut.fps, problems });
  if (problems.length) throw new Error(`the picks do not make a valid sound list:\n  ${problems.join('\n  ')}`);
  const toCopy = [...plan.values()].filter((x) => x.copy);
  const toList = [...plan.values()].filter((x) => x.needsLine);
  if (write) {
    if (toCopy.length && inGitRepo(dir)) throw new Error(`the cue folder ${dir} is inside a git repo; sound files never go there`);
    const mayList = toList.length || toCopy.some((x) => x.pending);
    if (mayList && srcLines === null) throw new Error(`no SOURCES.md at ${sourcesFile}`);
    if (mayList) addSourceLines(srcLines, ['x']); // refuses a SOURCES.md with no section, before any copy
  }

  const resolvedLines = () => diffPicks(picks.base ?? [], picks.proposed.map((p) => (p.id !== undefined ? { ...p, file: plan.get(p.id).name } : p)), { version: picks.version });
  let lines = resolvedLines();
  // nothing changes: nothing is written, not even cut.json
  if (!lines.length) return { lines, copies: [] };
  const copies = toCopy.map((x) => ({ id: x.id, name: x.name, licence: x.entry.licence, ...(x.pending ? { pending: true } : {}) }));
  if (!write) return { lines, copies };

  // writes: copies, then SOURCES.md, then cut.json
  const done = [];
  const stop = (name, why) => {
    throw new Error(`could not copy ${name}: ${why}${done.length ? `; already copied and left in ${dir}: ${done.join(', ')}` : ''}`);
  };
  if (toCopy.length) fs.mkdirSync(dir, { recursive: true });
  for (const x of toCopy) {
    if (x.entry.region) {
      // cut deterministically to a part file; a same-named file with the same bytes is the same take, so it is reused
      const part = path.join(dir, `.${x.name}.part.wav`);
      const r = cutToWav48({ run, src: x.srcAbs, region: x.entry.region, out: part });
      if (r.error || r.status !== 0) {
        fs.rmSync(part, { force: true });
        stop(x.name, (r.stderr || String(r.error)).trim().split('\n').slice(-2).join(' '));
      }
      if (x.pending) {
        const mine = sha(part);
        const tried = new Set();
        let name = promoteName(x.entry, tried);
        let reused = false;
        while (taken.has(name)) {
          const exists = present.find((f) => f.toLowerCase() === name);
          if (exists && !planned.has(name) && sha(path.join(dir, exists)) === mine) {
            reused = exists;
            break;
          }
          tried.add(name);
          name = promoteName(x.entry, tried);
        }
        if (reused) {
          fs.rmSync(part, { force: true });
          x.name = reused;
          x.copy = false;
          x.needsLine = !listed.has(reused.toLowerCase());
          planned.add(reused.toLowerCase());
          continue;
        }
        x.name = name;
        taken.add(name);
        planned.add(name);
      }
      try {
        fs.linkSync(part, path.join(dir, x.name));
      } catch (e) {
        fs.rmSync(part, { force: true });
        stop(x.name, e.message);
      }
      fs.rmSync(part, { force: true });
    } else {
      try {
        fs.copyFileSync(x.srcAbs, path.join(dir, x.name), fs.constants.COPYFILE_EXCL);
      } catch (e) {
        if (e.code !== 'EEXIST') fs.rmSync(path.join(dir, x.name), { force: true });
        stop(x.name, e.message);
      }
    }
    done.push(x.name);
  }
  sfx = buildSfx();
  lines = resolvedLines();
  const listNow = [...plan.values()].filter((x) => x.needsLine);
  const date = localDate(now);
  try {
    if (listNow.length) {
      const add = listNow.map((x) => {
        const f = sourceFields(x.entry);
        return `- ${x.name} | ${clean(f.url)} | ${clean(f.licence)} | ${date}`;
      });
      fs.writeFileSync(`${sourcesFile}.part`, addSourceLines(srcLines, add));
      fs.renameSync(`${sourcesFile}.part`, sourcesFile);
    }
    fs.writeFileSync(`${cutFile}.part`, `${JSON.stringify({ ...raw, sfx }, null, 2)}\n`);
    fs.renameSync(`${cutFile}.part`, cutFile);
  } catch (e) {
    throw new Error(`${e.message}${done.length ? `; already copied and left in ${dir}: ${done.join(', ')}` : ''}`);
  }
  return { lines, copies: toCopy.filter((x) => x.copy).map((x) => ({ id: x.id, name: x.name, licence: x.entry.licence })) };
}
