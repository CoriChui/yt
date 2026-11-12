// Writes the house set (the channel's regular sounds, starred by kind) into a folder as <kind>-<n>.wav files with a
// SOURCES.md, for a project outside this one. Never overwrites, and leaves no part file behind.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { isSubscription, normKind } from './sfx-library.mjs';
import { inGitRepo } from './sfx-picks.mjs';

function sampleRate(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=sample_rate', '-of', 'csv=p=0', file], { encoding: 'utf8' });
  return r.status === 0 ? Number(r.stdout.trim()) : null;
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Checks, then writes. Returns { files: [{ name, id, kind, durSec, overMax }], sources }. Throws a plain message, writing
 * nothing, when a check fails. Each file is made as .<name>.part.wav, linked to its name (which fails rather than replaces)
 * and the part removed; SOURCES.md goes last with flag wx. A failure removes every part file and names the files already
 * linked. maxLen only marks the sounds longer than it; nothing is trimmed.
 */
export function exportHouse({ libraryDir, index, house, folder, kinds = null, maxLen = null, run = spawnSync, now = new Date() }) {
  const asked = kinds ? kinds.map((k) => normKind(k)) : null;
  if (asked) asked.forEach((k, i) => { if (!k) throw new Error(`"${kinds[i]}" is not a safe kind name`); });
  const byId = new Map((index?.entries ?? []).map((e) => [e.id, e]));

  // readHouseSet does not re-normalise kinds: a hand-edited file could hold a path or an empty name
  for (const s of house.sounds) {
    if (s.kind === null) continue;
    const n = normKind(s.kind);
    if (n === null || n !== s.kind) throw new Error(`house.json has a kind "${s.kind}" that is not a safe name; fix it in yt audio sfx house`);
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
  }

  const created = !fs.existsSync(dest);
  fs.mkdirSync(dest, { recursive: true });
  const parts = [];
  const linked = [];
  const date = now.toISOString().slice(0, 10);
  const lines = [];
  const files = [];
  const fail = (what, why) => {
    for (const p of parts) fs.rmSync(p, { force: true });
    if (created && !linked.length) fs.rmSync(dest, { recursive: true, force: true });
    throw new Error(`could not write ${what}: ${why}${linked.length ? `; already written and left in ${dest}: ${linked.join(', ')}` : ''}`);
  };
  for (const p of plan) {
    const e = p.entry;
    const src = path.join(libraryDir, 'inbox', e.file);
    const part = path.join(dest, `.${p.name}.part.wav`);
    parts.push(part);
    try {
      if (!e.region && /\.wav$/i.test(e.file) && sampleRate(src) === 48000) fs.copyFileSync(src, part, fs.constants.COPYFILE_EXCL);
      else {
        const cut = e.region ? ['-ss', String(e.region.start), '-to', String(e.region.end)] : [];
        const r = run('ffmpeg', ['-v', 'error', '-y', '-i', src, ...cut, '-ar', '48000', '-map_metadata', '-1', '-fflags', '+bitexact', '-flags:a', '+bitexact', part], { encoding: 'utf8' });
        if (r.error || r.status !== 0) throw new Error((r.stderr || String(r.error)).trim().split('\n').slice(-2).join(' '));
      }
      fs.linkSync(part, path.join(dest, p.name));
    } catch (err) {
      fail(p.name, err.message);
    }
    linked.push(p.name);
    fs.rmSync(part, { force: true });
    parts.pop();
    lines.push(`- ${p.name} | ${e.pageUrl || e.licenceUrl} | ${e.licence} | ${date} | library ${e.id} (${e.file})`);
    files.push({ name: p.name, id: e.id, kind: p.kind, durSec: e.durSec, overMax: maxLen !== null && e.durSec > maxLen });
  }
  const sources = `${lines.join('\n')}\n`;
  try {
    fs.writeFileSync(path.join(dest, 'SOURCES.md'), sources, { flag: 'wx' });
  } catch (err) {
    fail('SOURCES.md', err.message);
  }
  return { files, sources };
}
