// yt audio sfx house [--max-len S] [--fade S] [--port N]   a local page to pick the channel's house sounds by kind
//
// One tab per kind (audio.sfx.house.kinds, plus any kind already in house.json). Each tab lists that kind's house sounds in
// star order, then up to audio.sfx.house.perKind library sounds whose names share a word with the kind (or with the search).
// A star writes the (sound, kind) pair to <library>/house.json; the order of the stars is the order yt audio sfx house export
// numbers the files in. A subscription sound is listed but never starred. With --max-len the page starts by playing every
// sound the way an outside build plays it: cut at that length with a linear fade over the last --fade seconds.
//
// Listens on 127.0.0.1 only, under a random token path, and stops after audio.sfx.studio.idleMinutes with no request. Sounds
// are asked for by library id, never by path. It only reads sound files and plays them in the browser, so it runs while OBS
// records.
import fs from 'node:fs';
import path from 'node:path';

import { serveFile } from '../roughcut/review.mjs';
import { sfxLibrary, sfxSettings } from './lib/sfx.mjs';
import { INDEX_VERSION, entryNames, isSubscription, licenceProblem, loadIndex, moveHouse, normKind, rankAlternatives, readHouse, readHouseSet, starHouse, writeHouseSet } from './lib/sfx-library.mjs';
import { housePage } from './lib/sfx-house-page.mjs';
import { SOUND_TYPES, json, notFound, readBody, send, startTokenServer } from './lib/sfx-server.mjs';

const OLD_INDEX = 'the library index is from an older version; run yt audio sfx index again';
const JUNK_KIND = 'that is not a usable kind name';

/** A kind from the page: null for none (missing, null or ''), its safe name, or a throw for a word with nothing usable in it. */
function kindOf(v) {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'string') throw new Error(JUNK_KIND);
  const k = normKind(v);
  if (k === null) throw new Error(JUNK_KIND);
  return k;
}

/**
 * Starts the house picker. Resolves { url, port, token, idleMinutes, close, closed }; closed resolves when the server stops (idle
 * or close). opts: port (0 = any), idleMinutes, maxLen and fade (seconds, or null: the "Play as the build plays it" switch),
 * log. Throws a plain message when there is no index yet.
 */
export async function startHouse(ctx, opts = {}) {
  const { config } = ctx;
  const s = sfxSettings(config);
  const { maxLen = null, fade = null } = opts;
  const port = opts.port ?? s.studio.port;
  const idleMinutes = opts.idleMinutes ?? s.studio.idleMinutes;
  const perKind = s.house.perKind;
  const lib = sfxLibrary(config);
  const indexFile = path.join(lib, 'index.json');
  const first = loadIndex(lib);
  if (!first) throw new Error('no index yet: run yt audio sfx index first');
  if (first.version !== INDEX_VERSION) throw new Error(OLD_INDEX);

  // the index, read again when yt audio sfx index rewrote it while the page runs
  let seen = null;
  let entries;
  let byId;
  let names;
  const fresh = () => {
    let st;
    try {
      st = fs.statSync(indexFile);
    } catch {
      return; // gone for a moment (being rewritten): keep the last one
    }
    const stamp = `${st.size}:${st.mtimeMs}`;
    if (stamp === seen) return;
    const index = loadIndex(lib);
    if (!index) return;
    if (index.version !== INDEX_VERSION) throw new Error(OLD_INDEX);
    seen = stamp;
    entries = index.entries;
    byId = new Map(entries.map((e) => [e.id, e]));
    names = entryNames(entries);
  };
  fresh();

  const rowOf = (e) => ({ id: e.id, name: names.get(e.id), source: e.source, licence: e.licence, durSec: e.durSec, peakDb: e.peakDb, region: e.region ?? null, subscription: isSubscription(e) });
  // the house set, with a broken file named by its path; such an error answers 500 (the page itself still loads)
  const setNow = () => {
    try {
      return readHouseSet(lib);
    } catch (e) {
      const file = path.join(lib, 'house.json');
      throw Object.assign(new Error(e.message.includes(file) ? e.message : `${file} could not be read: ${e.message}`), { status: 500 });
    }
  };
  const kindsNow = () => {
    const out = [...new Set(s.house.kinds.map(normKind).filter(Boolean))];
    let none = false;
    for (const x of setNow().sounds) {
      if (x.kind === null) none = true;
      else if (!out.includes(x.kind)) out.push(x.kind);
    }
    return none ? [...out, null] : out;
  };

  const page = () => {
    try {
      return housePage({ kinds: kindsNow(), perKind, maxLen, fade });
    } catch (e) {
      if (e.status !== 500) throw e;
      return housePage({ kinds: [...new Set(s.house.kinds.map(normKind).filter(Boolean))], perKind, maxLen, fade, error: e.message });
    }
  };

  const handle = (req, res, segs, query) =>
    route(req, res, segs, query).catch((e) => {
      if (e.status === 500 && !res.headersSent) return json(res, 500, { error: e.message });
      throw e;
    });
  const route = async (req, res, segs, query) => {
    const [head, ...more] = segs;
    const get = req.method === 'GET';
    const postTo = req.method === 'POST';
    if (get && segs.length === 1 && head === '') return send(res, 200, 'text/html; charset=utf-8', page());
    fresh();
    if (get && head === 'sound' && more.length === 1) {
      const e = byId.get(more[0]);
      const abs = e && path.join(lib, 'inbox', e.file);
      if (!e || !fs.existsSync(abs)) return notFound(res);
      return serveFile(req, res, abs, SOUND_TYPES[path.extname(e.file).toLowerCase()] ?? 'application/octet-stream');
    }
    if (more.length) return notFound(res);
    if (get && head === 'kinds') return json(res, 200, kindsNow());
    if (get && head === 'kind') {
      const kind = kindOf(query.get('k'));
      const q = (query.get('q') ?? '').trim();
      const set = setNow();
      const ids = set.sounds.filter((x) => x.kind === kind).map((x) => x.id);
      const starred = ids.map((id) => (byId.has(id) ? rowOf(byId.get(id)) : { id, name: id, missing: true }));
      // kind-less stars are only there to be given a kind: that tab lists no other sounds
      const words = q || kind;
      const found = words ? rankAlternatives({ entries, house: readHouse(lib), current: null, query: words, limit: perKind + ids.length }) : [];
      const others = found.filter((e) => !ids.includes(e.id)).slice(0, perKind).map(rowOf);
      return json(res, 200, { kind, starred, others });
    }
    if (postTo && head === 'star') {
      const body = await readBody(req);
      setNow();
      const kind = kindOf(body?.kind);
      const id = body?.id;
      if (typeof id !== 'string') return json(res, 400, { error: 'no such sound in the library' });
      if (body.on === true) {
        if (!byId.has(id)) return json(res, 400, { error: 'no such sound in the library' });
        const bad = licenceProblem(byId.get(id));
        if (bad) return json(res, 400, { error: `${names.get(id)} has an incomplete licence record (${bad}); run yt audio sfx index again` });
        if (isSubscription(byId.get(id))) return json(res, 400, { error: 'subscription sounds never go in the house set' });
        if (kind === null) return json(res, 400, { error: 'a house sound needs a kind' });
        starHouse(lib, { id, kind, on: true });
      } else {
        // only this pair: a sound gone from the index, or starred before kinds, can still be taken out
        const set = setNow();
        if (!set.sounds.some((x) => x.id === id && x.kind === kind)) {
          if (!byId.has(id)) return json(res, 400, { error: 'no such sound in the library' });
        } else if (kind === null) writeHouseSet(lib, { sounds: set.sounds.filter((x) => !(x.id === id && x.kind === null)) });
        else starHouse(lib, { id, kind, on: false });
      }
      return json(res, 200, { ok: true });
    }
    if (postTo && head === 'move') {
      const body = await readBody(req);
      const kind = kindOf(body?.kind);
      if (typeof body?.id !== 'string') return json(res, 400, { error: 'no such sound in the house set' });
      if (body.by !== -1 && body.by !== 1) return json(res, 400, { error: 'by must be -1 (up) or 1 (down)' });
      setNow();
      moveHouse(lib, { id: body.id, kind, by: body.by });
      return json(res, 200, { ok: true });
    }
    return notFound(res);
  };

  const server = await startTokenServer({ port, idleMinutes, handle });
  return { ...server, idleMinutes };
}

/** The command: starts the picker, prints the link, and runs until Ctrl-C or the idle stop. Throws a plain message on a refusal. */
export async function runHouse(ctx, { port, maxLen = null, fade = null }) {
  const r = await startHouse(ctx, { port, maxLen, fade });
  console.log(`yt audio sfx house: open this in the browser on this Mac (Ctrl-C stops it)\n  ${r.url}`);
  console.log(`Stars are saved to ${path.join(sfxLibrary(ctx.config), 'house.json')}; yt audio sfx house export writes them out.`);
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
