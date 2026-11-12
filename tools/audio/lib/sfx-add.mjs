// Files Epidemic Sound downloads into the library inbox with a licence record each (yt audio sfx add).
// An agent downloads by track id through the Epidemic MCP server, or the owner downloads in the browser; either way this
// copies the file into inbox/epidemic/ and appends the record. The licence clears a video only when it is published while
// the subscription is active, so the record says "subscription" and the house set never takes such a sound.
// Nothing is overwritten and nothing is deleted: the source files stay where they are.
import fs from 'node:fs';
import path from 'node:path';

import { freeName, sameBytes } from './sfx-inbox.mjs';

export const EPIDEMIC_LICENCE = 'Epidemic Sound subscription';
export const EPIDEMIC_LICENCE_URL = 'https://www.epidemicsound.com/licensing/';

/** The Epidemic page of a track: sound-effects/tracks/<id>/ for sfx, track/<id>/ for music. */
export const epidemicPage = (id, kind = 'sfx') => (kind === 'music' ? `https://www.epidemicsound.com/track/${id}/` : `https://www.epidemicsound.com/sound-effects/tracks/${id}/`);

const localDate = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const copyExcl = (from, to) => fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL);

/**
 * Copies `files` into <libraryDir>/inbox/epidemic/ and appends one record each to inbox/manifest.json (written once at the end,
 * atomically). Everything is checked before the first copy: the files exist, id and title are given, kind is sfx or music, page is
 * an http(s) URL, and the manifest is a valid list. A file with the same bytes as one already filed is copied to raw/duplicates/
 * instead and gets no record. A name clash gets " (2)". If a copy fails part-way, the records of what was copied are still written
 * and the error carries `added` and `duplicates`.
 * Returns { added: [{from, to, record}], duplicates: [{from, to}] }.
 */
export function addEpidemic({ files, libraryDir, id, title, page = null, kind = 'sfx', now = new Date(), copyFile = copyExcl }) {
  if (!Array.isArray(files) || !files.length) throw new Error('no files given');
  if (!/^[A-Za-z0-9_-]+$/.test(String(id ?? ''))) throw new Error('the Epidemic id is missing or has characters other than letters, digits, - and _');
  if (!String(title ?? '').trim()) throw new Error('the title is missing');
  if (kind !== 'sfx' && kind !== 'music') throw new Error('kind must be sfx or music');
  if (page !== null && !/^https?:\/\/\S+$/.test(page)) throw new Error('page must be an http(s) URL');
  for (const f of files) if (!fs.existsSync(f) || !fs.statSync(f).isFile()) throw new Error(`${f} is not a file`);

  const inbox = path.join(libraryDir, 'inbox');
  const manifestFile = path.join(inbox, 'manifest.json');
  let list = [];
  if (fs.existsSync(manifestFile)) {
    try {
      list = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
    } catch (e) {
      throw new Error(`${manifestFile} is not valid JSON (${e.message}); nothing was copied`);
    }
    if (!Array.isArray(list)) throw new Error(`${manifestFile} must be a list of records; nothing was copied`);
  }

  const pageUrl = page ?? epidemicPage(id, kind);
  const targetDir = path.join(inbox, 'epidemic');
  const dupDir = path.join(libraryDir, 'raw', 'duplicates');
  const added = [];
  const duplicates = [];
  let failure = null;
  try {
    for (const from of files) {
      const name = path.basename(from);
      if (sameBytes(targetDir, from)) {
        fs.mkdirSync(dupDir, { recursive: true });
        const to = path.join(dupDir, freeName(dupDir, name));
        copyFile(from, to);
        duplicates.push({ from, to });
        continue;
      }
      fs.mkdirSync(targetDir, { recursive: true });
      const final = freeName(targetDir, name);
      const to = path.join(targetDir, final);
      copyFile(from, to);
      added.push({
        from,
        to,
        record: {
          file: `epidemic/${final}`,
          source: 'epidemic',
          pack_or_category: kind === 'music' ? 'epidemic-music' : 'epidemic',
          licence: EPIDEMIC_LICENCE,
          licence_url: EPIDEMIC_LICENCE_URL,
          page_url: pageUrl,
          licence_proof: pageUrl,
          epidemic_id: id,
          title: String(title).trim(),
          fetched: localDate(now),
        },
      });
    }
  } catch (e) {
    failure = e;
  } finally {
    if (added.length) {
      const tmp = `${manifestFile}.part`;
      fs.writeFileSync(tmp, `${JSON.stringify([...list, ...added.map((a) => a.record)], null, 2)}\n`);
      fs.renameSync(tmp, manifestFile);
    }
  }
  if (failure) throw Object.assign(failure, { added, duplicates });
  return { added, duplicates };
}
