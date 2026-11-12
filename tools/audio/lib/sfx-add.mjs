// Files Epidemic Sound downloads into the library inbox with a licence record each (yt audio sfx add).
// An agent downloads by track id through the Epidemic MCP server, or the owner downloads in the browser; either way this
// copies the file into inbox/epidemic/ and appends the record. The licence clears a video only when it is published while
// the subscription is active, so the record says "subscription" and the house set never takes such a sound.
// Nothing is overwritten and nothing is deleted: the source files stay where they are.
import fs from 'node:fs';
import path from 'node:path';

import { EPIDEMIC_LICENCE, EPIDEMIC_LICENCE_URL, freeName, sameBytes } from './sfx-inbox.mjs';
import { PLAYABLE } from './sfx-library.mjs';

/**
 * The proof of an Epidemic record that has no page: neither search nor download gives a track page, so the record names the id.
 * "epidemic sfx id <uuid>", or "epidemic music id <uuid>".
 */
export const epidemicProof = (id, kind = 'sfx') => `epidemic ${kind} id ${id}`;

/** A page given with --page: https://www.epidemicsound.com/... only. */
function epidemicPageOk(page) {
  try {
    const u = new URL(page);
    return u.protocol === 'https:' && u.hostname === 'www.epidemicsound.com' && !u.username && !u.password && !u.port;
  } catch {
    return false;
  }
}

const localDate = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const copyExcl = (from, to) => fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL);

/**
 * Copies `files` into <libraryDir>/inbox/epidemic/ and appends one record each to inbox/manifest.json (written once at the end,
 * atomically). Everything is checked before the first copy: the files exist, id and title are given, kind is sfx or music, page is
 * https://www.epidemicsound.com/..., the files are sound files, and the manifest is a valid list. A file with the same bytes as one already filed is copied to raw/duplicates/
 * instead and gets no record. A name clash gets " (2)". If a copy fails part-way, the records of what was copied are still written
 * and the error carries `added` and `duplicates`.
 * A file with the bytes of one that inbox filed without an id gets that record's id, proof, page and title instead of a copy.
 * Returns { added: [{from, to, record}], duplicates: [{from, to}], updated: [{from, file}] }.
 */
export function addEpidemic({ files, libraryDir, id, title, page = null, kind = 'sfx', now = new Date(), copyFile = copyExcl }) {
  if (!Array.isArray(files) || !files.length) throw new Error('no files given');
  if (!/^[A-Za-z0-9_-]+$/.test(String(id ?? ''))) throw new Error('the Epidemic id is missing or has characters other than letters, digits, - and _');
  if (!String(title ?? '').trim()) throw new Error('the title is missing');
  if (kind !== 'sfx' && kind !== 'music') throw new Error('kind must be sfx or music');
  if (page !== null && !epidemicPageOk(page)) throw new Error('page must be an https://www.epidemicsound.com/ address');
  for (const f of files) if (!fs.existsSync(f) || !fs.statSync(f).isFile()) throw new Error(`${f} is not a file`);
  for (const f of files) if (!PLAYABLE.test(f)) throw new Error(`${path.basename(f)} is not a sound file (wav, mp3, ogg, flac or m4a)`);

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

  const proof = page ?? epidemicProof(id, kind);
  const targetDir = path.join(inbox, 'epidemic');
  const dupDir = path.join(libraryDir, 'raw', 'duplicates');
  const added = [];
  const duplicates = [];
  const updated = [];
  let failure = null;
  // a copy that fails leaves no half file under its name; only the file this call was writing is removed (EEXIST means it was not ours)
  const copyInto = (from, to) => {
    try {
      copyFile(from, to);
    } catch (e) {
      if (e.code !== 'EEXIST') fs.rmSync(to, { force: true });
      throw e;
    }
  };
  try {
    for (const from of files) {
      const name = path.basename(from);
      const same = sameBytes(targetDir, from);
      // the same bytes as a browser download that inbox filed without an id: this call gives it the id, no second copy
      const idless = same === null ? -1 : list.findIndex((r) => String(r.file).normalize('NFC') === `epidemic/${same}`.normalize('NFC') && r.source === 'epidemic' && r.epidemic_id === null);
      if (idless >= 0) {
        list = list.map((r, i) => (i === idless ? { ...r, page_url: page, licence_proof: proof, epidemic_id: id, title: String(title).trim() } : r));
        updated.push({ from, file: list[idless].file });
        continue;
      }
      if (same !== null) {
        fs.mkdirSync(dupDir, { recursive: true });
        const to = path.join(dupDir, freeName(dupDir, name));
        copyInto(from, to);
        duplicates.push({ from, to });
        continue;
      }
      fs.mkdirSync(targetDir, { recursive: true });
      const final = freeName(targetDir, name);
      const to = path.join(targetDir, final);
      copyInto(from, to);
      added.push({
        from,
        to,
        record: {
          file: `epidemic/${final}`,
          source: 'epidemic',
          pack_or_category: kind === 'music' ? 'epidemic-music' : 'epidemic',
          licence: EPIDEMIC_LICENCE,
          licence_url: EPIDEMIC_LICENCE_URL,
          page_url: page,
          licence_proof: proof,
          epidemic_id: id,
          title: String(title).trim(),
          fetched: localDate(now),
        },
      });
    }
  } catch (e) {
    failure = e;
  }
  let writeFailure = null;
  if (added.length || updated.length) {
    const tmp = `${manifestFile}.part`;
    try {
      fs.writeFileSync(tmp, `${JSON.stringify([...list, ...added.map((a) => a.record)], null, 2)}\n`);
      fs.renameSync(tmp, manifestFile);
    } catch (e) {
      writeFailure = e;
    }
  }
  if (writeFailure) {
    const names = added.map((a) => a.record.file).join(', ');
    const first = failure ? `${failure.message}; and then ` : '';
    throw Object.assign(new Error(`${first}the manifest could not be written (${writeFailure.message}); copied but not recorded: ${names}`), { added, duplicates, updated, recorded: false });
  }
  if (failure) throw Object.assign(failure, { added, duplicates, updated, recorded: true });
  return { added, duplicates, updated };
}
