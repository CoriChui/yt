// Writes the house set (the channel's regular sounds, starred by kind) into a folder as <kind>-<n>.wav files with a
// SOURCES.md, for a project outside this one. Never overwrites, and a failed render leaves the folder as it was.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { INDEX_VERSION, isSubscription, licenceProblem, normKind, sourceFields } from './sfx-library.mjs';
import { clean, cutToWav48, inGitRepo, localDate } from './sfx-picks.mjs';

function sampleRate(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=sample_rate', '-of', 'csv=p=0', file], { encoding: 'utf8' });
  return r.status === 0 ? Number(r.stdout.trim()) : null;
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const NO_LINK = new Set(['EXDEV', 'ENOTSUP', 'EPERM', 'EMLINK']);
const exists = (p) => {
  try {
    fs.lstatSync(p);
    return true;
  } catch {
    return false;
  }
};

/**
 * Checks, then writes. Returns { files: [{ name, id, kind, durSec, overMax }], sources }. Throws a plain message, writing
 * nothing, when a check fails. Every part (.<name>.part.wav) is rendered first; a failed render removes the parts (and the
 * folder, when this call made it) and nothing else is left. Only when all parts exist are they linked to their names (a link
 * fails rather than replaces; a drive without links gets a copy that fails rather than replaces), the parts removed, and
 * SOURCES.md written last with flag wx. A failure after some names are written removes the remaining parts and names what
 * was written. maxLen only marks the sounds longer than it; nothing is trimmed.
 */
export function exportHouse({ libraryDir, index, house, folder, kinds = null, maxLen = null, run = spawnSync, link = fs.linkSync, copy = fs.copyFileSync, now = new Date() }) {
  const asked = kinds ? kinds.map((k) => normKind(k)) : null;
  if (asked) asked.forEach((k, i) => { if (!k) throw new Error(`"${kinds[i]}" is not a safe kind name`); });
  if (index?.version !== INDEX_VERSION) throw new Error('the library index is from an older version; run yt audio sfx index again');
  const byId = new Map((index?.entries ?? []).map((e) => [e.id, e]));

  // readHouseSet does not re-normalise kinds: a hand-edited file could hold a path or an empty name
  for (const s of house.sounds) {
    if (s.kind === null) continue;
    const n = normKind(s.kind);
    if (n === null || n !== s.kind) throw new Error(`house.json has a kind "${s.kind}" that is not a safe name; fix it in ${path.join(libraryDir, 'house.json')}`);
  }
  if (!asked) {
    const none = house.sounds.filter((s) => s.kind === null).length;
    if (none) throw new Error(`${none} starred sounds have no kind yet; give them one in yt audio sfx house`);
  }
  const groups = new Map();
  for (const s of house.sounds) {
    if (s.kind === null || (asked && !asked.includes(s.kind))) continue;
    if (!groups.has(s.kind)) groups.set(s.kind, []);
    groups.get(s.kind).push(s);
  }
  if (!groups.size) throw new Error(`nothing starred for ${asked ? asked.join(', ') : 'any kind'}`);
  for (const k of asked ?? []) if (!groups.has(k)) throw new Error(`no house sounds of kind ${k}`);

  const plan = [];
  for (const [kind, sounds] of groups) {
    sounds.forEach((s, i) => {
      const entry = byId.get(s.id);
      if (!entry) throw new Error(`${kind}: ${s.id} is no longer in the library; unstar it in yt audio sfx house`);
      const bad = licenceProblem(entry);
      if (bad) throw new Error(`${kind}: ${path.basename(entry.file)} has an incomplete licence record (${bad}); run yt audio sfx index again`);
      if (!fs.existsSync(path.join(libraryDir, 'inbox', entry.file))) throw new Error(`${kind}: ${path.basename(entry.file)} has no file in the library right now (${entry.file}); check the library drive, or unstar it in yt audio sfx house`);
      if (isSubscription(entry)) throw new Error(`${kind}: ${path.basename(entry.file)} is a subscription sound; the house set stays forever-licensed`);
      plan.push({ name: `${kind}-${i + 1}.wav`, kind, entry });
    });
  }

  const dest = path.resolve(folder);
  if (inGitRepo(dest)) throw new Error(`${dest} is inside a git repo; the sounds are not exported there`);
  if (fs.existsSync(dest)) {
    if (!fs.statSync(dest).isDirectory()) throw new Error(`${dest} is not a folder`);
    const taken = [...groups.keys()].map((k) => new RegExp(`^${escapeRe(k)}-\\d+\\.`, 'i'));
    const clash = fs.readdirSync(dest).filter((f) => f.toLowerCase() === 'sources.md' || taken.some((re) => re.test(f)));
    if (clash.length) throw new Error(`${dest} already holds ${clash.join(', ')}; nothing is overwritten`);
    const stray = plan.map((p) => `.${p.name}.part.wav`).filter((n) => exists(path.join(dest, n)));
    if (stray.length) throw new Error(`${dest} already holds ${stray.join(', ')}; remove it first, nothing is overwritten`);
  }

  const created = !fs.existsSync(dest);
  fs.mkdirSync(dest, { recursive: true });
  const partOf = (p) => path.join(dest, `.${p.name}.part.wav`);
  const made = [];
  const dropParts = () => {
    for (const part of made) fs.rmSync(part, { force: true });
    made.length = 0;
  };
  const renderFailed = (name, why) => {
    dropParts();
    if (created) fs.rmSync(dest, { recursive: true, force: true });
    throw new Error(`could not write ${name}: ${why}; nothing was written`);
  };
  for (const p of plan) {
    const e = p.entry;
    const src = path.join(libraryDir, 'inbox', e.file);
    const part = partOf(p);
    made.push(part); // a part ffmpeg half wrote is removed too; none existed before (checked above)
    try {
      if (!e.region && /\.wav$/i.test(e.file) && sampleRate(src) === 48000) fs.copyFileSync(src, part, fs.constants.COPYFILE_EXCL);
      else {
        const r = cutToWav48({ run, src, region: e.region, out: part, overwrite: false });
        if (r.error || r.status !== 0) throw new Error((r.stderr || String(r.error)).trim().split('\n').slice(-2).join(' '));
      }
    } catch (err) {
      renderFailed(p.name, err.message);
    }
  }

  const linked = [];
  const stop = (what, why) => {
    dropParts();
    throw new Error(`could not write ${what}: ${why}${linked.length ? `; already written and left in ${dest}: ${linked.join(', ')}` : ''}`);
  };
  for (const p of plan) {
    const target = path.join(dest, p.name);
    try {
      try {
        link(partOf(p), target);
      } catch (err) {
        if (!NO_LINK.has(err.code)) throw err;
        try {
          copy(partOf(p), target, fs.constants.COPYFILE_EXCL);
        } catch (e) {
          if (e.code !== 'EEXIST') fs.rmSync(target, { force: true }); // never leave half a file under the real name
          throw e;
        }
      }
    } catch (err) {
      stop(p.name, err.message);
    }
    linked.push(p.name);
  }
  dropParts();

  const date = localDate(now);
  const lines = plan.map((p) => `- ${p.name} | ${clean(sourceFields(p.entry).url)} | ${clean(sourceFields(p.entry).licence)} | ${date} | library ${p.entry.id} (${clean(p.entry.file)})`);
  const sources = `${lines.join('\n')}\n`;
  try {
    fs.writeFileSync(path.join(dest, 'SOURCES.md'), sources, { flag: 'wx' });
  } catch (err) {
    stop('SOURCES.md', err.message);
  }
  const files = plan.map((p) => ({ name: p.name, id: p.entry.id, kind: p.kind, durSec: p.entry.durSec, overMax: maxLen !== null && p.entry.durSec > maxLen }));
  return { files, sources };
}
