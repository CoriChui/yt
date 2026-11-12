// Files sound downloads the owner made by hand (Freesound, Mixkit) from Downloads into the library inbox,
// with a licence record each. Freesound is reached only by reading one public sound page per file.
// Nothing is deleted. Files move; an exact byte copy of a filed file goes to raw/duplicates/.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const FREESOUND = /^(\d+)__([^_].*?)__(.+)\.(wav|mp3|ogg|flac|aiff?|m4a)$/i;
const MIXKIT = /^mixkit-.+-(\d+)(?: \(\d+\))?\.(wav|mp3)$/i;

const CC0_URL = 'https://creativecommons.org/publicdomain/zero/1.0/';
const MIXKIT_LICENCE = { licence: 'Mixkit Sound Effects Free License', licence_url: 'https://mixkit.co/license/#sfxFree' };

/** What a file name in Downloads is: a Freesound or Mixkit download, or null. */
export function classifyDownload(name) {
  let m = FREESOUND.exec(name);
  if (m) return { source: 'freesound', id: m[1], user: m[2], title: m[3] };
  m = MIXKIT.exec(name);
  if (m) return { source: 'mixkit', id: m[1] };
  return null;
}

/** The Freesound website search for words, limited to CC0 sounds up to maxSec long (the site's own query syntax). */
export function freesoundSearchUrl(words, maxSec) {
  const q = new URLSearchParams({ q: words, f: `license:"Creative Commons 0" duration:[0 TO ${maxSec}]`, d0: '0', d1: String(maxSec) });
  return `https://freesound.org/search/?${q}`;
}

/** The licence a Freesound sound page names: 'CC0 1.0', 'other' (any other Creative Commons licence), or null. */
export function freesoundLicence(html) {
  const s = String(html ?? '');
  if (/Creative Commons 0|creativecommons\.org\/publicdomain\/zero/i.test(s)) return 'CC0 1.0';
  if (/Creative Commons|creativecommons\.org\/licenses|Attribution|Sampling\+/i.test(s)) return 'other';
  return null;
}

const defaultReadPage = async (url) => {
  const r = await fetch(url, { headers: { 'user-agent': 'yt-sfx-inbox (local tool)' } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.text();
};

const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');

/** rename, or copy then unlink when the folders are on different disks. Nothing else is ever deleted. */
function move(from, to) {
  try {
    fs.renameSync(from, to);
  } catch (e) {
    if (e.code !== 'EXDEV') throw e;
    fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL);
    fs.unlinkSync(from);
  }
}

/** A name free in dir: the name itself, or "name (2).ext", "name (3).ext"... */
function freeName(dir, name) {
  if (!fs.existsSync(path.join(dir, name))) return name;
  const ext = path.extname(name);
  const base = name.slice(0, name.length - ext.length);
  for (let n = 2; ; n++) if (!fs.existsSync(path.join(dir, `${base} (${n})${ext}`))) return `${base} (${n})${ext}`;
}

/** The file in dir with exactly these bytes, or null (size first, then sha256). */
function sameBytes(dir, file) {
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

/**
 * Files the Freesound and Mixkit downloads in `downloads` into <libraryDir>/inbox/<source>/ and appends their records to
 * inbox/manifest.json (written once at the end, atomically). Other files are not touched and not listed.
 * readPage(url) gives a page's text; a Freesound file is filed only when its sound page says CC0.
 * Returns { filed: [{from, to, record}], left: [{file, why}], duplicates: [{from, to}] }.
 */
export async function fileDownloads({ downloads, libraryDir, readPage = defaultReadPage, now = new Date() }) {
  const inbox = path.join(libraryDir, 'inbox');
  const dupDir = path.join(libraryDir, 'raw', 'duplicates');
  const fetched = now.toISOString().slice(0, 10);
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

  for (const name of names) {
    const c = classifyDownload(name);
    if (!c) continue;
    const from = path.join(downloads, name);
    const targetDir = path.join(inbox, c.source);

    if (sameBytes(targetDir, from)) {
      fs.mkdirSync(dupDir, { recursive: true });
      const to = path.join(dupDir, freeName(dupDir, name));
      move(from, to);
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
    } else {
      record = {
        source: 'mixkit',
        pack_or_category: 'downloads',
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
    move(from, to);
    record = { file: `${c.source}/${final}`, ...record };
    filed.push({ from, to, record });
  }

  if (filed.length) {
    const file = path.join(inbox, 'manifest.json');
    const list = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
    if (!Array.isArray(list)) throw new Error(`${file} must be a list of records`);
    list.push(...filed.map((f) => f.record));
    const tmp = `${file}.part`;
    fs.writeFileSync(tmp, `${JSON.stringify(list, null, 2)}\n`);
    fs.renameSync(tmp, file);
  }
  return { filed, left, duplicates };
}
