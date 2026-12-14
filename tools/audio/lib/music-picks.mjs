// The owner's music picks from the studio, and what `yt audio music apply` does with them.
//
// The picks file is <output>/audio/music-picks.json:
//   { version: 1, cut: <absolute cut path>, stamp: <cutStampOf at studio start>, base: <cut.music as raw JSON>,
//     baseMedia: { media key: path } for the keys the base cues use,
//     proposed: [{ from, to, gain, fadeIn, fadeOut, in, underVoice, src?: media key in the cut, id?: library track, base?: index of the cut cue }], updated: ISO }
// A cue names exactly one of src and id. A cue without `base` was added.
//
// apply shows the changes by timeline time and beat. With write it adds the SOURCES.md lines for tracks not listed yet, then
// writes cut.json once: only `music` and new `media` keys change, an existing media key never does. A music cue the picks never saw
// (added to cut.json after the studio opened) is kept as written, after the others: apply appends, it never replaces the list. Every check runs before the first write.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { expandHome } from '../../core/lib/project.mjs';
import { readCut } from '../../roughcut/lib/cut.mjs';
import { readMusic } from '../../roughcut/lib/music.mjs';
import { cutStampOf } from '../../roughcut/lib/stamp.mjs';
import { fmtTimeline, timelineStarts } from '../../roughcut/lib/timeline.mjs';
import { loadMusicIndex, musicLibrary, musicSourceLine, musicSources } from './music-library.mjs';
import { recordAnchors } from './music-follow.mjs';
import { addSourceLines, localDate, retimedSince } from './sfx-picks.mjs';

export const MUSIC_PICKS_VERSION = 1;
export const musicPicksPath = (config) => path.join(config.paths.output, 'audio', 'music-picks.json');

/** The saved music picks, or null when there are none. A file that is not readable JSON throws. */
export function readMusicPicks(config) {
  const f = musicPicksPath(config);
  if (!fs.existsSync(f)) return null;
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch (e) {
    throw new Error(`could not read the music picks file ${f}: ${e.message}`);
  }
}

/** Writes the music picks atomically: a temp file, then a rename. */
export function writeMusicPicks(config, picks) {
  const f = musicPicksPath(config);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(`${f}.part`, `${JSON.stringify(picks, null, 2)}\n`);
  fs.renameSync(`${f}.part`, f);
}

/** The picks as the studio starts them: every cut cue as it is, with its media key and its index. */
export function seedMusicPicks(raw, { cut, stamp, now = new Date(), beatCount }) {
  const base = raw.music ?? [];
  const baseMedia = {};
  for (const c of base) if (c && typeof c.src === 'string' && raw.media && c.src in raw.media) baseMedia[c.src] = raw.media[c.src];
  return {
    version: MUSIC_PICKS_VERSION,
    cut,
    stamp,
    // music cues sit over beats by number, so they follow a retime: apply only needs the beat count to be the same
    ...(Number.isInteger(beatCount) ? { beatCount } : {}),
    base,
    baseMedia,
    proposed: base.map((c, i) => ({ ...c, src: c.src, base: i })),
    updated: now.toISOString(),
  };
}

const slug = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const samePath = (a, b) => path.resolve(expandHome(String(a))) === path.resolve(expandHome(String(b)));

/**
 * The media key for a library track: music-<title slug>. When that key is taken by another path, -2, -3 ... When it holds the
 * same path (file), that key is reused. media: key -> path as in cut.json.
 */
export function mediaKeyFor(title, media, file = null) {
  const stem = `music-${slug(title).slice(0, 60).replace(/-+$/, '') || 'track'}`;
  for (let n = 1; ; n++) {
    const key = n === 1 ? stem : `${stem}-${n}`;
    if (!(key in media)) return key;
    if (file !== null && samePath(media[key], file)) return key;
  }
}

// cue defaults, as readMusic reads them
const D = { gain: 0, fadeIn: 0.5, fadeOut: 1, in: 0 };
const num = (v, d) => (typeof v === 'number' ? v : d);
const shown = (n) => String(Number(Number(n).toFixed(2)));
const MOVED = 0.0005;
const norm = (c) => ({
  src: c.src,
  from: c.from,
  to: c.to ?? null,
  gain: num(c.gain, D.gain),
  fadeIn: num(c.fadeIn, D.fadeIn),
  fadeOut: num(c.fadeOut, D.fadeOut),
  in: c.in === 'continue' ? 'continue' : num(c.in, D.in),
  underVoice: c.underVoice === true,
  dynamic: typeof c.dynamic === 'boolean' ? c.dynamic : null,
});
/** A music cue with every field filled in as readMusic reads it: { src, from, to (null for none), gain, fadeIn, fadeOut, in, underVoice }. */
export const normMusicCue = norm;
const near = (a, b) => a === b || Math.abs(a - b) <= MOVED;
/** True when two normalized cues show no difference in the diff (the same precision as its lines). */
const sameCue = (o, n) => o.src === n.src && o.from === n.from && o.to === n.to && o.gain === n.gain && o.underVoice === n.underVoice && o.dynamic === n.dynamic && near(o.in, n.in) && near(o.fadeIn, n.fadeIn) && near(o.fadeOut, n.fadeOut);
const inText = (x) => (x === 'continue' ? 'where the track left off' : fmtTimeline(x));
const span = (n) => (n.to === null ? `${n.from}` : `${n.from} to ${n.to}`);
const beatsOf = (n) => (n.to === null ? `beat ${n.from}` : `beats ${n.from} to ${n.to}`);

/**
 * The changes from the cut's cues (base, raw JSON) to the proposed ones (each with `src` as a media key, and `base` when it came from the
 * cut), one line each. Each starts with the timeline time of the cue's first beat when starts (timelineStarts) is given.
 * titleOf(cue) names the cue's track. A base cue no proposed cue came from is removed.
 */
export function diffMusic(base, proposed, { titleOf = (c) => c.src, starts = null } = {}) {
  const b = base ?? [];
  const p = proposed ?? [];
  const used = new Set();
  const refs = p.map((c) => {
    const i = c?.base;
    if (!Number.isInteger(i) || i < 0 || i >= b.length || used.has(i)) return null;
    used.add(i);
    return i;
  });
  const at = (n) => {
    const s = starts?.[n.from - 1];
    return s ? `${fmtTimeline(s.start)} ` : '';
  };
  const lines = [];
  p.forEach((c, i) => {
    const n = norm(c);
    if (refs[i] === null) return lines.push(`${at(n)}${beatsOf(n)} added: ${titleOf(c)}`);
    const bc = b[refs[i]];
    const o = norm(bc);
    const parts = [];
    if (o.src !== n.src) parts.push(`${titleOf(bc)} to ${titleOf(c)}`);
    if (!near(o.in, n.in)) parts.push(`in ${inText(o.in)} to ${inText(n.in)}`);
    if (o.from !== n.from || o.to !== n.to) parts.push(`beats moved from ${span(o)} to ${span(n)}`);
    if (o.gain !== n.gain) parts.push(`gain ${shown(o.gain)} to ${shown(n.gain)} dB`);
    if (!near(o.fadeIn, n.fadeIn)) parts.push(`fade in ${shown(o.fadeIn)} to ${shown(n.fadeIn)} s`);
    if (!near(o.fadeOut, n.fadeOut)) parts.push(`fade out ${shown(o.fadeOut)} to ${shown(n.fadeOut)} s`);
    if (o.underVoice !== n.underVoice) parts.push(`under the voice ${n.underVoice ? 'on' : 'off'}`);
    if (o.dynamic !== n.dynamic) parts.push(`dynamic ${n.dynamic === null ? 'back to the default' : n.dynamic ? 'on' : 'off'}`);
    if (parts.length) lines.push(`${at(n)}${beatsOf(n)}: ${parts.join(', ')}`);
  });
  b.forEach((bc, i) => {
    if (used.has(i)) return;
    const n = norm(bc);
    lines.push(`${at(n)}${beatsOf(n)} removed: ${titleOf(bc)}`);
  });
  return lines;
}

/**
 * The cues of the cut's music (the same objects) that no cue of the picks' base matches, when every base cue is found
 * in it. When one is not found the cut changed under the picks, and none is called unseen: the caller refuses.
 */
function unseenCues(base, music) {
  const free = [...music];
  for (const b of base) {
    const i = free.findIndex((c) => isDeepStrictEqual(c, b));
    if (i < 0) return [];
    free.splice(i, 1);
  }
  return free;
}

const readyFile = (entry, library) => path.join(library, entry.ready);
/** A path as cut.json writes it: under the home folder as ~/..., else absolute. */
const written = (abs) => {
  const home = os.homedir();
  return abs.startsWith(`${home}${path.sep}`) ? `~${abs.slice(home.length)}` : abs;
};

/**
 * Checks the picks against the cut and the library, then (write) puts them in place. Returns { lines, newKeys: [{ key, path }],
 * sourceLines } (the media keys and SOURCES.md lines the write adds). Throws a plain message, before anything is written, when:
 * the picks are for another cut file, the cut changed since the studio opened (stamp, music or media), a picked track is gone
 * from the library or has no ready file, a cue is out of range, the result fails readMusic, or the music SOURCES.md cannot take
 * the new lines. Writes in order: SOURCES.md, then cut.json (a temp file, then a rename).
 */
export function applyMusicPicks({ config, root, cutFile, raw, picks, index = loadMusicIndex(musicLibrary(config)), write = false, now = new Date() }) {
  if (path.resolve(picks.cut ?? '') !== path.resolve(cutFile)) throw new Error(`these music picks are for ${picks.cut}`);
  // a cue the picks never saw (added to cut.json after the studio opened) is not ours to judge or drop: it is kept as written.
  // Every cue the picks did see must still be there unchanged.
  const extras = unseenCues(picks.base ?? [], raw.music ?? []);
  const seenRaw = extras.length ? { ...raw, music: (raw.music ?? []).filter((c) => !extras.includes(c)) } : raw;
  let cut;
  try {
    // the current music is not checked here, so apply can repair a broken list; the proposed list is checked below
    cut = readCut({ ...raw, music: undefined }, { config });
  } catch (e) {
    throw new Error(`cut.json does not pass its own checks: ${e.message}`);
  }
  if (cutStampOf({ raw: seenRaw, file: cutFile, root }) !== picks.stamp) {
    // a retime moves the beats, not the music cues: they name beats by number, so the picks still land on the same beats
    // while the beat count is the one the studio saw (picks from before beatCount: only after a retime --write)
    const known = Number.isInteger(picks.beatCount);
    const same = known ? picks.beatCount === cut.beats.length : retimedSince(config, picks.updated);
    if (!same) throw new Error(known ? 'beats were added or removed since the studio opened; open the studio again' : 'the cut changed since the studio opened; open the studio again');
    const gone = (picks.proposed ?? []).find((p) => [p?.from, p?.to].some((n) => Number.isInteger(n) && n >= cut.beats.length));
    if (gone) throw new Error(`a music cue names beat ${Math.max(gone.from ?? 0, gone.to ?? 0) + 1}, which is gone from the cut; open the studio again`);
  }
  if (!isDeepStrictEqual(picks.base ?? [], seenRaw.music ?? [])) throw new Error('the music cues in cut.json changed since the studio opened; open the studio again');
  for (const [k, v] of Object.entries(picks.baseMedia ?? {})) {
    if (raw.media?.[k] !== v) throw new Error(`media "${k}" in cut.json changed since the studio opened; open the studio again`);
  }
  if (!Array.isArray(picks.proposed)) throw new Error('the picks file has no list of proposed music cues');
  const starts = timelineStarts(cut);
  const library = musicLibrary(config);
  const entries = new Map((index?.entries ?? []).map((e) => [e.id, e]));
  const refs = picks.proposed.filter((p) => p?.base !== undefined).map((p) => p.base);
  if (refs.some((r, i) => !Number.isInteger(r) || r < 0 || r >= (picks.base ?? []).length || refs.indexOf(r) !== i)) throw new Error('the picks name a base cue that is not in the cut list; open the studio again');

  const media = { ...(raw.media ?? {}) };
  const newKeys = [];
  const titles = new Map(); // media key -> track title
  const byReady = (file) => (index?.entries ?? []).find((e) => samePath(readyFile(e, library), file));
  for (const [k, v] of Object.entries(media)) {
    const e = typeof v === 'string' ? byReady(v) : null;
    if (e) titles.set(k, e.title);
  }
  const picked = new Map(); // ready name -> entry, tracks picked from the library, in order of first use
  const resolved = picks.proposed.map((p, i) => {
    const where = `music cue ${i + 1}`;
    if (!p || typeof p !== 'object') throw new Error(`${where} is not an object`);
    if ((p.src === undefined) === (p.id === undefined)) throw new Error(`${where} needs exactly one of src and id`);
    if (typeof p.from === 'number' && typeof p.to === 'number' && p.to < p.from) throw new Error(`${where}: the end beat ${p.to} is before the start beat ${p.from}`);
    let src = p.src;
    let entry;
    if (p.id !== undefined) {
      entry = entries.get(p.id);
      if (!entry) throw new Error(`${where} uses ${p.id}, which is no longer in the music library`);
      const file = readyFile(entry, library);
      if (!fs.existsSync(file)) throw new Error(`${where} uses ${entry.title}, whose ready file is missing: ${file}; run yt audio music index`);
      src = mediaKeyFor(entry.title, media, file);
      if (!(src in media)) {
        media[src] = written(file);
        newKeys.push({ key: src, path: media[src] });
      }
      titles.set(src, entry.title);
      picked.set(path.basename(entry.ready), entry);
    } else {
      if (typeof src !== 'string' || !(src in media)) throw new Error(`${where}: src "${src}" is not in media`);
      if (!(src in (picks.baseMedia ?? {}))) throw new Error(`${where}: src "${src}" is not one the studio saw; open the studio again`);
      entry = typeof media[src] === 'string' ? byReady(media[src]) : null;
    }
    if (entry && typeof p.in === 'number' && p.in >= entry.durSec) throw new Error(`${where}: the in-point ${fmtTimeline(p.in)} is past the end of ${entry.title} (${fmtTimeline(entry.durSec)})`);
    const { id, ...rest } = p;
    return { ...rest, src };
  });

  // the cues as they would be written: a cue left as it was stays as written, a changed one changes only what moved
  const baseCues = picks.base ?? [];
  const music = resolved.map((p) => {
    const b = Number.isInteger(p.base) ? baseCues[p.base] : null;
    const n = norm(p);
    if (b) {
      const o = norm(b);
      if (sameCue(o, n)) return b;
      const cue = { ...b, src: p.src };
      if (o.from !== n.from) cue.from = p.from;
      if (o.gain !== n.gain) cue.gain = p.gain;
      for (const f of ['fadeIn', 'fadeOut', 'in']) if (!near(o[f], n[f])) cue[f] = p[f];
      if (o.to !== n.to) {
        if (n.to === null) delete cue.to;
        else cue.to = n.to;
      }
      if (o.underVoice !== n.underVoice) {
        if (n.underVoice) cue.underVoice = true;
        else delete cue.underVoice;
      }
      if (o.dynamic !== n.dynamic) {
        if (n.dynamic === null) delete cue.dynamic;
        else cue.dynamic = n.dynamic;
      }
      return cue;
    }
    const cue = { src: p.src, from: n.from };
    if (n.to !== null) cue.to = n.to;
    cue.gain = n.gain;
    if (n.fadeIn !== D.fadeIn) cue.fadeIn = n.fadeIn;
    if (n.fadeOut !== D.fadeOut) cue.fadeOut = n.fadeOut;
    if (n.in !== D.in) cue.in = n.in;
    if (n.underVoice) cue.underVoice = true;
    if (n.dynamic !== null) cue.dynamic = n.dynamic;
    return cue;
  });
  music.push(...extras);
  const problems = [];
  const abs = Object.fromEntries(Object.entries(media).map(([k, v]) => [k, expandHome(v)]));
  readMusic(music, abs, cut.beats.length, problems);
  if (problems.length) throw new Error(`the picks do not make a valid music list:\n  ${problems.join('\n  ')}`);

  // licence lines: one for each picked track not listed yet
  const sourcesFile = musicSources(config);
  const text = fs.existsSync(sourcesFile) ? fs.readFileSync(sourcesFile, 'utf8') : null;
  const listed = new Set();
  // only the "In the library" section counts as listed
  const all = (text ?? '').split('\n');
  const head = all.findIndex((l) => /^##\s+in the library\s*$/i.test(l.trim()));
  if (head >= 0) {
    const next = all.findIndex((l, i) => i > head && /^##\s/.test(l));
    for (const l of all.slice(head + 1, next < 0 ? all.length : next)) {
      const m = /^-\s+([^|]+?)\s*(\||$)/.exec(l);
      if (m) listed.add(m[1].toLowerCase());
    }
  }
  const date = localDate(now);
  const sourceLines = [...picked].filter(([name]) => !listed.has(name.toLowerCase())).map(([, entry]) => musicSourceLine(entry, date));
  if (sourceLines.length || write) {
    if (text === null) throw new Error(`no music SOURCES.md at ${sourcesFile}`);
    addSourceLines(text, ['x']); // refuses a file with no section
  }

  const lines = diffMusic(baseCues, resolved, { titleOf: (c) => titles.get(c.src) ?? c.src, starts });
  // nothing changes: nothing is written, not even cut.json
  if (!lines.length) return { lines, newKeys: [], sourceLines: [], kept: extras };
  if (!write) return { lines, newKeys, sourceLines, kept: extras };
  if (sourceLines.length) {
    fs.writeFileSync(`${sourcesFile}.part`, addSourceLines(text, sourceLines));
    fs.renameSync(`${sourcesFile}.part`, sourcesFile);
  }
  const out = { ...raw, music };
  if (newKeys.length) out.media = { ...(raw.media ?? {}), ...Object.fromEntries(newKeys.map((k) => [k.key, k.path])) };
  fs.writeFileSync(`${cutFile}.part`, `${JSON.stringify(out, null, 2)}\n`);
  fs.renameSync(`${cutFile}.part`, cutFile);
  recordAnchors(out, { config, file: cutFile });
  return { lines, newKeys, sourceLines, kept: extras };
}
