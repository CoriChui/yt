// yt audio sfx studio [cut.json] [--port N]   a local page to hear the cut's sound cues over the preview and swap them
//
// Plays the cut's preview with the library cues left out (made from the cached parts, <output>/preview/<cut>-nocues.mp4) and
// plays each cue itself in the page, so a swap is heard at once. Alternatives come from the local licensed library
// (config audio.sfx.library, its index.json). Every change is saved to <output>/audio/sfx-picks.json; yt audio sfx apply
// shows them by timeline time and writes them on --write. cut.json is never written here.
//
// Listens on 127.0.0.1 only, under a random token path, and stops after audio.sfx.studio.idleMinutes with no request.
// Sounds are asked for by library id or by a cue-folder name the cut uses, never by path. It refuses to start while OBS
// records (it makes the preview copy and measures levels with ffmpeg), and Check Downloads refuses while recording too.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { expandHome } from '../core/lib/project.mjs';
import { isRecording } from '../../hooks/lib/context.mjs';
import { preview } from '../roughcut/preview.mjs';
import { findPreview, serveFile } from '../roughcut/review.mjs';
import { readCut } from '../roughcut/lib/cut.mjs';
import { fileSeconds } from '../roughcut/lib/music.mjs';
import { cutStampOf } from '../roughcut/lib/stamp.mjs';
import { parseTime, timelineStarts } from '../roughcut/lib/timeline.mjs';
import { voiceFile } from '../roughcut/lib/voice-mix.mjs';
import { cueCeilingDb, peakDb, sfxDir, sfxLibrary, sfxSettings, sfxSources } from './lib/sfx.mjs';
import { fileDownloads, freesoundSearchUrl } from './lib/sfx-inbox.mjs';
import { isSubscription, loadIndex, normKind, rankAlternatives, readHouse, starHouse, wordsOf } from './lib/sfx-library.mjs';
import { PICKS_VERSION, diffPicks, matchCues, picksPath, readPicks, writePicks } from './lib/sfx-picks.mjs';
import { studioPage } from './lib/sfx-studio-page.mjs';
import { RECORDING, parseSources, reindex } from './sfx.mjs';

const TYPES = { '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.flac': 'audio/flac', '.m4a': 'audio/mp4' };
const GAIN = -6;
const round3 = (x) => Math.round(x * 1000) / 1000;
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

/** Each beat's place on the timeline and in the preview: [{ tlStart, pStart, tlLen, pLen }] (the preview's own sums). */
export function studioBeats(cut) {
  const starts = timelineStarts(cut);
  let p = 0;
  return cut.beats.map((b, i) => {
    const pLen = b.durSec / (b.speed ?? 1);
    const out = { tlStart: starts[i].start, pStart: p, tlLen: starts[i].end - starts[i].start, pLen };
    p += pLen;
    return out;
  });
}

/** The cut's cues as proposed cues: `at` in seconds, gain and pitch filled in, each with its base index. */
function seedProposed(base) {
  if (!Array.isArray(base)) throw new Error('sfx in the cut list must be a list of cues');
  return base.map((c, i) => {
    if (!c || typeof c !== 'object' || typeof c.file !== 'string') throw new Error(`sfx cue ${i + 1} has no file; fix it in cut.json first`);
    let at;
    try {
      at = parseTime(c.at, 'at');
    } catch (e) {
      throw new Error(`sfx cue ${i + 1}: ${e.message}; fix it in cut.json first`);
    }
    const cue = { at, gain: typeof c.gain === 'number' ? c.gain : GAIN, pitch: typeof c.pitch === 'number' ? c.pitch : 0, file: c.file };
    if (c.meme !== undefined) cue.meme = c.meme;
    cue.base = i;
    return cue;
  });
}

/**
 * True when the cut's cues are what these picks proposed: apply --write ran (it keeps the order and the times). The cut's cues
 * must differ from the picks' base (apply wrote something), and a library pick must have changed the file at its cue: a swap
 * keeps the time and the levels, so those alone cannot tell an applied swap from one still waiting.
 */
function wasApplied(picks, sfx) {
  const p = picks?.proposed;
  if (!Array.isArray(p) || !Array.isArray(sfx) || p.length !== sfx.length) return false;
  if (isDeepStrictEqual(picks.base ?? [], sfx)) return false;
  const { match } = matchCues(picks.base, p, picks.version);
  return p.every((c, i) => {
    const s = sfx[i];
    let at;
    try {
      at = parseTime(s?.at, 'at');
    } catch {
      return false;
    }
    if (c?.id !== undefined && match[i] && match[i].file === s.file) return false;
    return Math.abs(at - c.at) <= 0.0005 && (s.gain ?? GAIN) === (c.gain ?? GAIN) && (s.pitch ?? 0) === (c.pitch ?? 0) && s.meme === c.meme && (c.file === undefined || c.file === s.file);
  });
}

/** Picks kept from a file with no version, as version 2: each proposed cue tied by `base` to the cut cue it was matched to. */
function upgradePicks(picks) {
  const { refs } = matchCues(picks.base, picks.proposed, picks.version);
  const proposed = picks.proposed.map((c, i) => {
    if (!c || typeof c !== 'object') return c;
    const { base: _drop, ...rest } = c;
    return refs[i] === null ? rest : { ...rest, base: refs[i] };
  });
  return { ...picks, version: PICKS_VERSION, proposed };
}

const pad2 = (n) => String(n).padStart(2, '0');

/** A free name for picks moved aside: sfx-picks.old-<YYYYMMDD-HHMMSS>.json in local time, then -2, -3 ... when taken. */
export function oldPicksName(dir, now = new Date()) {
  const at = `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}-${pad2(now.getHours())}${pad2(now.getMinutes())}${pad2(now.getSeconds())}`;
  let name = path.join(dir, `sfx-picks.old-${at}.json`);
  for (let n = 2; fs.existsSync(name); n++) name = path.join(dir, `sfx-picks.old-${at}-${n}.json`);
  return name;
}

/**
 * The picks the studio opens with. Kept: a file for this cut and stamp whose base is the cut's cues now (one with no version is
 * written back as version 2 first). Otherwise seeded fresh
 * from the cut. Old picks that still hold changes not applied (apply --write has not put them in the cut), or that cannot
 * be read, are first moved to a new oldPicksName file, with one line: the owner's picks are never dropped or overwritten.
 */
function openPicks({ config, cutAbs, stamp, raw, entryOf, log, now = new Date() }) {
  const file = picksPath(config);
  let had = null;
  let why = null;
  try {
    had = readPicks(config);
  } catch (e) {
    why = 'could not be read';
  }
  const base = raw.sfx ?? [];
  if (had && had.cut === cutAbs && had.stamp === stamp && isDeepStrictEqual(had.base ?? [], base) && Array.isArray(had.proposed)) {
    if (had.version >= PICKS_VERSION) return had;
    const upgraded = upgradePicks(had);
    writePicks(config, upgraded);
    return upgraded;
  }
  // picks that apply --write already put in the cut, or that change nothing, are not worth keeping
  if (had && !why && !wasApplied(had, base)) {
    let open = 0;
    try {
      open = diffPicks(had.base ?? [], had.proposed ?? [], { entryOf, version: had.version }).length;
    } catch {
      open = 1;
    }
    if (open) {
      if (had.cut !== cutAbs) why = `were made for another cut (${had.cut})`;
      else if (had.stamp !== stamp) why = 'were made for an earlier version of this cut';
      else why = 'were made before the sound cues in cut.json were changed by hand';
    }
  }
  if (why) {
    const old = oldPicksName(path.dirname(file), now);
    fs.renameSync(file, old);
    log(`yt audio sfx studio: the saved picks ${why}; moved them to ${old} and started fresh from cut.json`);
  }
  const picks = { version: PICKS_VERSION, cut: cutAbs, stamp, base, proposed: seedProposed(base), updated: now.toISOString() };
  writePicks(config, picks);
  return picks;
}

const send = (res, code, type, body) => {
  res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  res.end(body);
};
const json = (res, code, data) => send(res, code, 'application/json', JSON.stringify(data));
const notFound = (res) => send(res, 404, 'text/plain', 'not found');

/** The request path as decoded segments after the token, or null for a bad path (a segment holding "/", "\" or a dot segment). */
function segmentsOf(reqUrl, token) {
  const raw = String(reqUrl).split('?')[0].split('/');
  if (raw[0] !== '' || raw[1] !== token) return null;
  const segs = [];
  for (const s of raw.slice(2)) {
    let d;
    try {
      d = decodeURIComponent(s);
    } catch {
      return null;
    }
    if (d.includes('/') || d.includes('\\') || d === '.' || d === '..' || d.includes('\0')) return null;
    segs.push(d);
  }
  return segs;
}

function readBody(req, limit = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (c) => {
      body += c;
      if (body.length > limit) {
        reject(new Error('too big'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(new Error('the body must be JSON'));
      }
    });
    req.on('error', reject);
  });
}

/**
 * The cue-free copy of the cut's preview, in the flavour of the stamped preview found, made from the parts yt build cached.
 * Refuses (run yt build first) when the preview is missing or stale, or when a beat's part would have to be rendered again:
 * the studio never re-renders the picture. preview() gets the cut with only its meme cues, so a library cue file missing from
 * the cue folder does not stop it (the cut stamp does not count sfx).
 */
function cueFreePreview({ root, config, cutAbs, raw, recording, log }) {
  let found;
  try {
    found = findPreview({ root, config, file: cutAbs, raw });
  } catch (e) {
    throw new Error(`${e.message} first`);
  }
  if (!found) throw new Error('there is no preview of this cut yet: run yt build first');
  const out = path.join(config.paths.output, 'preview', `${path.basename(cutAbs, '.json')}-nocues.mp4`);
  const parts = path.join(config.paths.output, 'preview', 'parts');
  const memesOnly = { ...raw, sfx: (raw.sfx ?? []).filter((c) => c?.meme !== undefined) };
  log('Making the preview without library cues...');
  const run = (args) => {
    // a beat's part is <parts>/<16 hex>.mp4; being asked for one means the cache yt build left is gone or old
    const dest = args.at(-1);
    if (path.dirname(dest) === parts && /^[0-9a-f]{16}\.mp4$/.test(path.basename(dest))) throw new Error("the preview's cached parts are missing or old: run yt build first");
    const r = spawnSync('ffmpeg', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    if (r.error) throw new Error(`ffmpeg not found: ${r.error.message}`);
    if (r.status !== 0) throw new Error(`ffmpeg failed: ${String(r.stderr).trim().split('\n').slice(-3).join('\n')}`);
  };
  preview({ root, config, file: cutAbs, raw: memesOnly }, { out, useFocus: found.endsWith('-focus.mp4'), libraryCues: false, recording, run });
  return out;
}

/**
 * Starts the studio. Resolves { url, port, token, idleMinutes, picksFile, closed, close }. closed resolves when the server stops
 * (idle or close). opts: cutFile (absolute, as readCutFile gives it), port (0 = any), idleMinutes, previewFile (tests give a ready
 * one; a run makes the cue-free copy), recording, readPage (for Check Downloads), log.
 */
export async function startStudio(ctx, opts = {}) {
  const { root, config } = ctx;
  const s = sfxSettings(config);
  const { cutFile, previewFile = null, recording = () => isRecording(config, root), readPage, log = (l) => console.log(l) } = opts;
  const port = opts.port ?? s.studio.port;
  const idleMinutes = opts.idleMinutes ?? s.studio.idleMinutes;
  if (recording()) throw new Error(RECORDING);
  const lib = sfxLibrary(config);
  const dir = sfxDir(config);
  let index = loadIndex(lib);
  if (!index) throw new Error('no index yet: run yt audio sfx index first');

  const cutAbs = path.resolve(cutFile);
  const raw = JSON.parse(fs.readFileSync(cutAbs, 'utf8'));
  // the cue list is not checked here (a cue file may be missing; the studio is where it gets replaced); the beats are
  const cut = readCut({ ...raw, sfx: undefined }, { config });
  const beats = studioBeats(cut);
  const total = beats.length ? beats[beats.length - 1].tlStart + beats[beats.length - 1].tlLen : 0;
  const stamp = cutStampOf({ raw, file: cutAbs, root });
  const base = raw.sfx ?? [];
  seedProposed(base); // a broken time refuses before anything is made

  const video = previewFile ?? cueFreePreview({ root, config, cutAbs, raw, recording, log });

  // the library: entries by id, and each take's number among the takes of its file
  let entries;
  let names;
  const loadEntries = () => {
    entries = new Map(index.entries.map((e) => [e.id, e]));
    names = new Map();
    const byFile = new Map();
    for (const e of index.entries) if (e.region) byFile.set(e.file, [...(byFile.get(e.file) ?? []), e]);
    for (const e of index.entries) names.set(e.id, path.basename(e.file));
    for (const takes of byFile.values()) takes.sort((a, b) => a.region.start - b.region.start).forEach((e, i) => names.set(e.id, `${path.basename(e.file)} take ${i + 1}`));
  };
  loadEntries();
  const entryOf = (id) => entries.get(id) ?? null;

  // levels, measured once: the voice, and each cue-folder sound the cut uses
  const vf = voiceFile({ root, config });
  let voicePeak = null;
  if (vf && fs.existsSync(vf)) voicePeak = peakDb(vf);
  else if (vf) log(`yt audio sfx studio: the voice file ${vf} is missing, so levels are not checked`);
  const ceilingDb = cueCeilingDb(voicePeak, s.maxBelowVoiceDb);
  const srcFile = sfxSources(config);
  const sourceLines = fs.existsSync(srcFile) ? parseSources(fs.readFileSync(srcFile, 'utf8')) : [];
  const cueFiles = new Map();
  for (const c of base) {
    if (c?.meme !== undefined || typeof c?.file !== 'string' || c.file !== path.basename(c.file) || cueFiles.has(c.file)) continue;
    const abs = path.join(dir, c.file);
    const licence = sourceLines.find((l) => l.file === c.file)?.licence ?? 'no SOURCES line';
    cueFiles.set(c.file, fs.existsSync(abs) ? { abs, peakDb: peakDb(abs), durSec: fileSeconds(abs), licence } : { abs: null, peakDb: null, durSec: null, licence, missing: true });
  }

  const altOf = (e, house) => ({ id: e.id, name: names.get(e.id), source: e.source, licence: e.licence, durSec: e.durSec, peakDb: e.peakDb, region: e.region ?? null, house: house.includes(e.id) });
  const soundOf = (c) => {
    if (c.meme !== undefined) return { name: c.file, source: 'meme', licence: '', durSec: null, peakDb: null, region: null, src: null };
    if (c.id !== undefined) {
      const e = entries.get(c.id);
      if (!e) return { name: c.id, source: '', licence: '', durSec: null, peakDb: null, region: null, src: null, missing: true };
      return { name: names.get(e.id), source: e.source, licence: e.licence, durSec: e.durSec, peakDb: e.peakDb, region: e.region ?? null, src: `sound/${encodeURIComponent(e.id)}` };
    }
    const f = cueFiles.get(c.file);
    return { name: c.file, source: 'cue folder', licence: f?.licence ?? '', durSec: f?.durSec ?? null, peakDb: f?.peakDb ?? null, region: null, src: f && !f.missing ? `cue/${encodeURIComponent(c.file)}` : null, ...(f?.missing || !f ? { missing: true } : {}) };
  };

  let picks = openPicks({ config, cutAbs, stamp, raw, entryOf, log });
  const changes = () => diffPicks(picks.base ?? [], picks.proposed, { entryOf, version: picks.version }).length;
  const memeSeeds = new Map(seedProposed(base).filter((c) => c.meme !== undefined).map((c) => [c.base, c]));

  /** The page's proposed list, checked and clamped; meme cues come back exactly as the cut has them. Throws a plain message. */
  const cleanProposed = (list) => {
    if (!Array.isArray(list)) throw new Error('proposed must be a list of cues');
    if (list.length > 5000) throw new Error('too many cues');
    const used = new Set();
    const out = [];
    list.forEach((c, i) => {
      const where = `cue ${i + 1}`;
      if (!c || typeof c !== 'object' || Array.isArray(c)) throw new Error(`${where} must be an object`);
      if (c.meme !== undefined) {
        const seed = memeSeeds.get(c.base);
        if (seed && !used.has(c.base)) {
          used.add(c.base);
          out.push({ ...seed });
        }
        return;
      }
      if (typeof c.at !== 'number' || !Number.isFinite(c.at)) throw new Error(`${where} needs a time in seconds`);
      const num = (v, d, lo, hi) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : d);
      const cue = { at: round3(clamp(c.at, 0, total)), gain: num(c.gain, GAIN, -60, 0), pitch: num(c.pitch, 0, -12, 12) };
      if ((c.id === undefined) === (c.file === undefined)) throw new Error(`${where} needs a library sound or a cue-folder sound`);
      if (c.id !== undefined) {
        if (typeof c.id !== 'string' || !entries.has(c.id)) throw new Error(`${where}: there is no sound ${String(c.id).slice(0, 40)} in the library`);
        cue.id = c.id;
      } else if (typeof c.file === 'string' && cueFiles.has(c.file)) cue.file = c.file;
      else throw new Error(`${where}: ${String(c.file).slice(0, 80)} is not a cue-folder sound this cut uses`);
      if (Number.isInteger(c.base) && c.base >= 0 && c.base < base.length && !used.has(c.base) && base[c.base]?.meme === undefined) {
        used.add(c.base);
        cue.base = c.base;
      }
      out.push(cue);
    });
    for (const [bi, seed] of memeSeeds) if (!used.has(bi)) out.push({ ...seed });
    return out;
  };

  const page = () =>
    studioPage({
      title: 'Sound studio',
      cutName: cut.name ?? path.basename(cutAbs),
      beats,
      total,
      cues: picks.proposed.map((c) => ({ ...c, sound: soundOf(c) })),
      // each cut cue with its own sound, so the page can go back to it after a swap
      base: seedProposed(base).map(({ at, gain, pitch, file, meme }) => ({ at, gain, pitch, file, meme, sound: meme === undefined ? soundOf({ file }) : null })),
      changes: changes(),
      voicePeak,
      ceilingDb,
      tailMs: s.tailMs,
      frameSec: 1 / cut.fps,
      alternatives: s.alternatives,
      freesoundMaxSec: s.freesound.maxSec,
    });

  const token = crypto.randomBytes(16).toString('hex');
  let idle;
  let stopped;
  const closed = new Promise((r) => {
    stopped = r;
  });

  const handle = async (req, res, segs, query) => {
    const [head, ...more] = segs;
    const get = req.method === 'GET';
    const postTo = req.method === 'POST';
    if (get && segs.length === 1 && head === '') return send(res, 200, 'text/html; charset=utf-8', page());
    if (segs.length === 0 && get) {
      // the page's links are relative to the token folder
      res.writeHead(302, { location: `/${token}/`, 'cache-control': 'no-store' });
      return res.end();
    }
    if (get && head === 'preview.mp4' && !more.length) return serveFile(req, res, video, 'video/mp4');
    if (get && head === 'sound' && more.length === 1) {
      const e = entries.get(more[0]);
      const abs = e && path.join(lib, 'inbox', e.file);
      if (!e || !fs.existsSync(abs)) return notFound(res);
      return serveFile(req, res, abs, TYPES[path.extname(e.file).toLowerCase()] ?? 'application/octet-stream');
    }
    if (get && head === 'cue' && more.length === 1) {
      const f = cueFiles.get(more[0]);
      if (!f || f.missing || !fs.existsSync(f.abs)) return notFound(res);
      return serveFile(req, res, f.abs, TYPES[path.extname(more[0]).toLowerCase()] ?? 'application/octet-stream');
    }
    if (more.length) return notFound(res);
    if (get && head === 'alternatives') {
      const id = query.get('id');
      const file = query.get('file');
      const q = (query.get('q') ?? '').trim();
      let current = null;
      if (id) {
        current = entries.get(id);
        if (!current) return json(res, 404, { error: 'no such sound in the library' });
      } else if (file) {
        const f = cueFiles.get(file);
        current = { id: null, words: wordsOf(file), durSec: f?.durSec ?? 0 };
      }
      if (!current && !q) return json(res, 200, []);
      const house = readHouse(lib);
      const found = rankAlternatives({ entries: index.entries, house, current, query: q || null, limit: s.alternatives });
      return json(res, 200, found.map((e) => altOf(e, house)));
    }
    if (get && head === 'freesound') return json(res, 200, { url: freesoundSearchUrl((query.get('q') ?? '').trim(), s.freesound.maxSec) });
    if (postTo && head === 'picks') {
      const body = await readBody(req);
      const proposed = cleanProposed(body?.proposed);
      picks = { ...picks, version: PICKS_VERSION, proposed, updated: new Date().toISOString() };
      writePicks(config, picks);
      return json(res, 200, { ok: true, changes: changes() });
    }
    if (postTo && head === 'house') {
      const body = await readBody(req);
      if (typeof body?.id !== 'string' || !entries.has(body.id)) return json(res, 400, { error: 'no such sound in the library' });
      if (body.on && isSubscription(entries.get(body.id))) return json(res, 400, { error: 'subscription sounds never go in the house set' });
      const kind = body.kind === undefined || body.kind === null ? null : normKind(body.kind);
      starHouse(lib, { id: body.id, kind, on: Boolean(body.on) });
      return json(res, 200, { ok: true, house: readHouse(lib) });
    }
    if (postTo && head === 'inbox') {
      if (recording()) return json(res, 409, { error: RECORDING });
      let r;
      let failed = null;
      try {
        r = await fileDownloads({ downloads: path.resolve(expandHome(s.downloads)), libraryDir: lib, readPage });
      } catch (e) {
        failed = e.message;
        r = { filed: e.filed ?? [], left: e.left ?? [], duplicates: e.duplicates ?? [] };
      }
      const before = new Set(entries.keys());
      if (r.filed.length) {
        reindex(ctx, (m) => {
          throw new Error(m);
        });
        index = loadIndex(lib) ?? index;
        loadEntries();
      }
      const house = readHouse(lib);
      const added = index.entries.filter((e) => !before.has(e.id) && r.filed.some((f) => f.record.file === e.file)).map((e) => altOf(e, house));
      const out = { ok: !failed, filed: r.filed.map((f) => ({ name: path.basename(f.record.file) })), left: r.left, duplicates: r.duplicates.length, added };
      return failed ? json(res, 500, { ...out, error: failed }) : json(res, 200, out);
    }
    return notFound(res);
  };

  const server = http.createServer((req, res) => {
    touch();
    const segs = segmentsOf(req.url, token);
    if (!segs) return notFound(res);
    const query = new URL(req.url, 'http://127.0.0.1').searchParams;
    handle(req, res, segs, query).catch((e) => {
      if (!res.headersSent) json(res, e.message === 'too big' ? 413 : 400, { error: e.message });
    });
  });
  const stop = () => {
    clearTimeout(idle);
    server.close();
    server.closeIdleConnections?.();
  };
  function touch() {
    clearTimeout(idle);
    idle = setTimeout(stop, idleMinutes * 60000).unref();
  }
  server.on('close', () => stopped());
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  touch();
  const bound = server.address().port;
  return {
    url: `http://127.0.0.1:${bound}/${token}/`,
    port: bound,
    token,
    idleMinutes,
    picksFile: picksPath(config),
    closed,
    close: () =>
      new Promise((r) => {
        clearTimeout(idle);
        if (!server.listening) return r();
        server.close(() => r());
        server.closeAllConnections?.();
      }),
  };
}

/** The command: starts the studio, prints the link, and runs until Ctrl-C or the idle stop. Throws a plain message on a refusal. */
export async function runStudio(ctx, { cutFile, port }) {
  const r = await startStudio(ctx, { cutFile, port });
  console.log(`yt audio sfx studio: open this in the browser on this Mac (Ctrl-C stops it)\n  ${r.url}`);
  console.log(`Picks are saved to ${r.picksFile}; yt audio sfx apply shows them.`);
  console.log(`Leave this running; it stops after ${r.idleMinutes} minutes with no use.`);
  let onInt;
  const interrupted = new Promise((resolve) => {
    onInt = resolve;
    process.once('SIGINT', onInt);
  });
  await Promise.race([r.closed, interrupted]);
  process.removeListener('SIGINT', onInt);
  await r.close();
}
