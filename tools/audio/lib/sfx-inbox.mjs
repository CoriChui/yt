// Files sound downloads the owner made by hand (Freesound, Mixkit, Epidemic Sound) from Downloads into the library inbox,
// with a licence record each. Freesound is reached only by reading one public sound page per file.
// Nothing is deleted. Files move; an exact byte copy of a filed file goes to raw/duplicates/.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { fileSeconds } from '../../roughcut/lib/music.mjs';
import { localDate } from '../../core/lib/local-date.mjs';

const FREESOUND = /^(\d+)__([^_].*?)__(.+)\.(wav|mp3|ogg|flac|aiff?|m4a)$/i;
// An Epidemic Sound download, as the site names it (Content-Disposition): ES_<title> - <artist>.wav. A sound effect's artist
// is "Epidemic Sound"; a music track's is its artist, and a stem bundle names each stem ES_<title> STEMS <STEM> - <artist>.wav.
const EPIDEMIC = /^ES_(.+) - (.+?)(?: \(\d+\))?\.(wav|mp3)$/i;
const EPIDEMIC_STEM = /^(.+?) STEMS ([A-Z][A-Z ]*)$/i;
const MIXKIT = /^mixkit-.+-(\d+)(?: \(\d+\))?\.(wav|mp3)$/i;

export const EPIDEMIC_LICENCE = 'Epidemic Sound subscription';
export const EPIDEMIC_LICENCE_URL = 'https://www.epidemicsound.com/licensing/';
const CC0_URL = 'https://creativecommons.org/publicdomain/zero/1.0/';
const MIXKIT_LICENCE = { licence: 'Mixkit Sound Effects Free License', licence_url: 'https://mixkit.co/license/#sfxFree' };

/** What a file name in Downloads is: a Freesound, Mixkit or Epidemic Sound download, or null. */
export function classifyDownload(name) {
  let m = FREESOUND.exec(name);
  if (m) return { source: 'freesound', id: m[1], user: m[2], title: m[3] };
  m = EPIDEMIC.exec(name);
  if (m) {
    const artist = /^epidemic sound$/i.test(m[2]) ? {} : { artist: m[2] };
    const stem = EPIDEMIC_STEM.exec(m[1]);
    if (stem) return { source: 'epidemic', title: stem[1], ...artist, stem: stem[2].trim().toLowerCase().replace(/\s+/g, '-') };
    return { source: 'epidemic', title: m[1], ...artist };
  }
  m = MIXKIT.exec(name);
  if (m) return { source: 'mixkit', id: m[1] };
  return null;
}

/** The Freesound website search for words, limited to CC0 sounds up to maxSec long (the site's own query syntax). */
export function freesoundSearchUrl(words, maxSec) {
  const q = new URLSearchParams({ q: words, f: `license:"Creative Commons 0" duration:[0 TO ${maxSec}]`, d0: '0', d1: String(maxSec) });
  return `https://freesound.org/search/?${q}`;
}

/**
 * The licence a Freesound sound page names, read from the sound's own licence link only (an <a> titled "Go to the full license text"):
 * 'CC0 1.0', 'other' (any other licence, or two different licence links), or null (no such link). Text elsewhere on the page,
 * such as the description or comments, is never read.
 */
export function freesoundLicence(html) {
  const hrefs = [];
  for (const [tag] of String(html ?? '').matchAll(/<a\b[^>]*>/gi)) {
    if (!/\btitle\s*=\s*["']Go to the full license text["']/i.test(tag)) continue;
    const h = /\bhref\s*=\s*["']([^"']*)["']/i.exec(tag);
    hrefs.push(h ? h[1] : '');
  }
  if (!hrefs.length) return null;
  const zero = (h) => /^https?:\/\/creativecommons\.org\/publicdomain\/zero\//i.test(h);
  return hrefs.every(zero) ? 'CC0 1.0' : 'other';
}

const defaultReadPage = async (url) => {
  const r = await fetch(url, { headers: { 'user-agent': 'yt-sfx-inbox (local tool)' } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.text();
};

const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');

/** rename, or copy then unlink when the folders are on different disks. Nothing else is ever deleted. */
export function move(from, to) {
  try {
    fs.renameSync(from, to);
  } catch (e) {
    if (e.code !== 'EXDEV') throw e;
    fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL);
    fs.unlinkSync(from);
  }
}

/** A name free in dir: the name itself, or "name (2).ext", "name (3).ext"... */
export function freeName(dir, name) {
  if (!fs.existsSync(path.join(dir, name))) return name;
  const ext = path.extname(name);
  const base = name.slice(0, name.length - ext.length);
  for (let n = 2; ; n++) if (!fs.existsSync(path.join(dir, `${base} (${n})${ext}`))) return `${base} (${n})${ext}`;
}

/** The file in dir with exactly these bytes, or null (size first, then sha256). */
export function sameBytes(dir, file) {
  if (!fs.existsSync(dir)) return null;
  const size = fs.statSync(file).size;
  let h = null;
  for (const n of fs.readdirSync(dir)) {
    const f = path.join(dir, n);
    const st = fs.statSync(f);
    if (!st.isFile() || st.size !== size) continue;
    h ??= sha(file);
    if (sha(f) === h) return n;
  }
  return null;
}

/** True when ffprobe reads the file and it lasts `minSec` or more; a file it cannot read is not long. */
function isLong(file, minSec, measure) {
  try {
    return measure(file) >= minSec;
  } catch {
    return false;
  }
}

/**
 * Files the Freesound, Mixkit and Epidemic Sound downloads in `downloads` into <libraryDir>/inbox/<source>/ and appends their records to
 * inbox/manifest.json (written once at the end, atomically). Other files are not touched and not listed.
 * readPage(url) gives a page's text; a Freesound file is filed only when its sound page says CC0.
 * A corrupt manifest.json refuses before anything moves. If a move fails part-way, the records of what already moved are
 * still written, and the error thrown carries `filed`, `left` and `duplicates`.
 * Returns { filed: [{from, to, record}], left: [{file, why}], duplicates: [{from, to}] }.
 */
export async function fileDownloads({ downloads, libraryDir, readPage = defaultReadPage, now = new Date(), moveFile = move, musicMinSec = null, measure = fileSeconds }) {
  const inbox = path.join(libraryDir, 'inbox');
  const dupDir = path.join(libraryDir, 'raw', 'duplicates');
  const fetched = localDate(now);
  const filed = [];
  const left = [];
  const duplicates = [];
  if (!fs.existsSync(downloads)) return { filed, left, duplicates };

  // plain names before their " (1)" copies, so the copy is the one set aside
  const key = (n) => n.replace(/ \(\d+\)(?=\.[^.]+$)/, '');
  const rank = (n) => [key(n), n === key(n) ? 0 : 1, n];
  const names = fs.readdirSync(downloads).filter((n) => fs.statSync(path.join(downloads, n)).isFile()).sort((a, b) => {
    const [x, y] = [rank(a), rank(b)];
    return x[0] === y[0] ? x[1] - y[1] || (x[2] < y[2] ? -1 : 1) : x[0] < y[0] ? -1 : 1;
  });

  const manifestFile = path.join(inbox, 'manifest.json');
  let list = [];
  if (fs.existsSync(manifestFile)) {
    try {
      list = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
    } catch (e) {
      throw new Error(`${manifestFile} is not valid JSON (${e.message}); nothing was moved`);
    }
    if (!Array.isArray(list)) throw new Error(`${manifestFile} must be a list of records; nothing was moved`);
  }

  let failure = null;
  try {
    for (const name of names) {
      const c = classifyDownload(name);
      if (!c) continue;
      const from = path.join(downloads, name);
      const targetDir = path.join(inbox, c.source);

      // a stem of a music track belongs to that track: it is filed with yt audio music stems
      if (c.stem) {
        left.push({ file: name, why: `the ${c.stem} stem of ${c.title}: run yt audio music stems <track id> --from <folder>` });
        continue;
      }
      // an Epidemic download of musicMinSec or more is music: it is left for yt audio music inbox
      if (c.source === 'epidemic' && musicMinSec !== null && isLong(from, musicMinSec, measure)) {
        left.push({ file: name, why: 'music: run yt audio music inbox' });
        continue;
      }

      if (sameBytes(targetDir, from)) {
        fs.mkdirSync(dupDir, { recursive: true });
        const to = path.join(dupDir, freeName(dupDir, name));
        moveFile(from, to);
        duplicates.push({ from, to });
        continue;
      }

      let record;
      if (c.source === 'freesound') {
        const page = `https://freesound.org/s/${c.id}/`;
        let html;
        try {
          html = await readPage(page);
        } catch {
          left.push({ file: name, why: 'could not read the Freesound page' });
          continue;
        }
        const lic = freesoundLicence(html);
        if (lic === null) {
          left.push({ file: name, why: 'the Freesound page names no licence' });
          continue;
        }
        if (lic !== 'CC0 1.0') {
          left.push({ file: name, why: 'licence is not CC0' });
          continue;
        }
        record = { source: 'freesound', pack_or_category: c.user, author: c.user, page_url: page, licence: 'CC0 1.0', licence_url: CC0_URL, licence_proof: page, fetched };
      } else if (c.source === 'epidemic') {
        // a browser download carries no id: it is filed with a note, and yt audio sfx add can record the id later
        record = {
          source: 'epidemic',
          pack_or_category: 'epidemic',
          licence: EPIDEMIC_LICENCE,
          licence_url: EPIDEMIC_LICENCE_URL,
          page_url: null,
          licence_proof: `epidemic download, id unknown: ${name}`,
          epidemic_id: null,
          title: c.title,
          fetched,
        };
      } else {
        record = {
          source: 'mixkit',
          pack_or_category: 'mixkit',
          mixkit_id: c.id,
          page_url: 'https://mixkit.co/free-sound-effects/',
          preview_url: `https://assets.mixkit.co/active_storage/sfx/${c.id}/${c.id}-preview.mp3`,
          ...MIXKIT_LICENCE,
          licence_proof: MIXKIT_LICENCE.licence_url,
          fetched,
        };
      }

      fs.mkdirSync(targetDir, { recursive: true });
      const final = freeName(targetDir, name);
      const to = path.join(targetDir, final);
      moveFile(from, to);
      record = { file: `${c.source}/${final}`, ...record };
      filed.push({ from, to, record });
    }
  } catch (e) {
    failure = e;
  } finally {
    if (filed.length) {
      const tmp = `${manifestFile}.part`;
      fs.writeFileSync(tmp, `${JSON.stringify([...list, ...filed.map((f) => f.record)], null, 2)}\n`);
      fs.renameSync(tmp, manifestFile);
    }
  }
  if (failure) throw Object.assign(failure, { filed, left, duplicates });
  return { filed, left, duplicates };
}
