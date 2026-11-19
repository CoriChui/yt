// The final leak scan: what must never reach the upload, found in OCR lines of the preview's frames and in
// the text of designed shots' props. Pure functions of text, so tests feed made-up lines.
//
// Kinds. A hit in a frame is the rule privacy-final, a hit in a shot's props is privacy-props; the kind is in the
// message. Privacy rules are errors and cannot be waived.
//   home path     the machine's user name in an absolute path, or the home folder itself
//   temp path     a temp folder of the agent runtime (/private/tmp/<runtime>-<uid>/ and friends)
//   model name    a model name from config (privacy.blurWords) or a vendor name with a version number
//   leak word     a word from the leak-words file (other scripts too, lib/leak-words.mjs)
//   title bar     an app or emulator window title in the top band of footage
//   file listing  a directory listing: ls -l rows, or several bare file names
//
// Nothing private is written into code or config: the user name comes from the machine at run time, the runtime's
// name is built by runtimeName() (tools/core/lib/foundation.mjs), the rest comes from config privacy.finalScan.
// A hit never carries the private text itself, only its kind and where it sits on the screen.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { makerName, runtimeName } from '../../core/lib/foundation.mjs';
import { leakHits } from './leak-words.mjs';

export const FINAL_RULE = 'privacy-final';
export const PROPS_RULE = 'privacy-props';

const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// the characters an OCR reads in place of the slashes and dots of a path
const SEP = '[/\\\\]';

/**
 * The text patterns of one run: [{ kind, re }]. env: { username, home, uid }, from the machine (os.userInfo, os.homedir,
 * process.getuid). config is the merged config (privacy.blurWords, privacy.finalScan, packaging.vendorNames). the runtime and maker
 * names are left out of the model name lists (owner call 2026-11-20: that name is only barred from commits, not from
 * video content). Paths, accounts and every other model name are scanned as before. opts.withVendor keeps those names in:
 * the bug-report scrubber uses it, because bug reports are committed to the foundation repo.
 */
export function textPatterns(config, env, opts = {}) {
  const rt = runtimeName();
  const out = [];
  const add = (kind, src) => out.push({ kind, re: new RegExp(src, 'i') });
  const { username = '', home = '', uid = null } = env;
  // absolute paths that hold a home folder, on any machine, and the user's own name inside a path
  add('home path', `(?:${SEP}Users${SEP}|${SEP}home${SEP}|[A-Z]:\\\\Users\\\\)[^\\s/\\\\"']{2,}`);
  if (home && home.length > 3) add('home path', esc(home));
  if (username.length >= 3) add('home path', `${SEP}${esc(username)}(?:${SEP}|\\b)`);
  if (username.length >= 4) add('home path', `-Users-${esc(username)}\\b`);
  // temp folders: the runtime's, as a path, as a folder name with the user id, and the system temp roots
  add('temp path', `${SEP}(?:private${SEP})?tmp${SEP}${esc(rt)}`);
  add('temp path', `${esc(rt)}-\\d{2,}\\b`);
  if (uid !== null) add('temp path', `${esc(rt)}-${uid}\\b`);
  add('temp path', `\\.${esc(rt)}${SEP}`);
  add('temp path', `${SEP}var${SEP}folders${SEP}`);
  add('temp path', `${SEP}p[a-z]{1,3}vate${SEP}tmp\\b`);
  // model names: the config's own list, and any vendor name followed by a version number ("<name> 4.5", "<name>-5")
  const fs_ = config.privacy?.finalScan ?? {};
  const kept = (w) => opts.withVendor === true || ![runtimeName(), makerName()].some((n) => String(w).toLowerCase().includes(n));
  for (const w of (config.privacy?.blurWords ?? []).filter(kept)) add('model name', `\\b${esc(w).replace(/\s+/g, '\\s*')}\\b`);
  const vendors = [...(config.packaging?.vendorNames ?? []), ...(fs_.modelNames ?? [])].filter(Boolean).filter(kept);
  if (vendors.length) add('model name', `\\b(?:${vendors.map((v) => esc(v).replace(/\s+/g, '\\s*')).join('|')})[\\s-]*v?\\d+(?:\\.\\d+)*\\b`);
  return out;
}

const pct = (v) => `${Math.round(v * 100)}%`;
const at = (box) => (box ? ` at x ${pct(box[0])}, y ${pct(box[1])}` : '');

/** Does a line look like an ls -l row (mode string, link count, owner, size, date)? */
export const isLongListingRow = (t) => /^[-dlcbps][-rwxsStT@+.]{8,10}\s+\d+\s+\S+\s+\S+\s+\d+\s+[A-Za-z]{3}\s+\d{1,2}\b/.test(t.trim());

/** The file-like words of a line when the whole line is file names (tree glyphs and ls -F marks aside), else []. */
export function fileNames(text, exts) {
  const t = text.replace(/[├└│─┬┼|`+\\]|--/g, ' ').trim();
  if (!t) return [];
  const names = t.split(/\s+/);
  const re = new RegExp(`^[\\w.@%+~-]+\\.(?:${exts.map(esc).join('|')})[*@=]?$|^[\\w.@-]+/$`, 'i');
  return names.every((n) => re.test(n)) ? names : [];
}

/** Lines that list files: { n: names found, box } or null. Needs `min` names in the frame, or one ls -l row. */
export function fileListing(lines, { fileExts = [], listingMin = 3 } = {}) {
  let n = 0;
  let first = null;
  for (const l of lines) {
    const t = String(l.text ?? '');
    if (isLongListingRow(t)) return { n: 1, box: l.box ?? null, long: true };
    const names = fileNames(t, fileExts);
    if (names.length) {
      n += names.length;
      first ??= l.box ?? null;
    }
  }
  return n >= listingMin ? { n, box: first, long: false } : null;
}

/** App and emulator title bars: a line in the top band holding an app name from config, or matching a title pattern. */
export function titleBars(lines, { titleBand = 0.07, appNames = [], titlePatterns = [] } = {}) {
  const apps = appNames.map((a) => new RegExp(`(?:^|[^\\p{L}\\p{N}])${esc(a)}(?:$|[^\\p{L}\\p{N}])`, 'iu'));
  const pats = titlePatterns.map((p) => new RegExp(p, 'i'));
  const out = [];
  for (const l of lines) {
    const t = String(l.text ?? '');
    if (pats.some((re) => re.test(t))) out.push({ kind: 'title bar', box: l.box ?? null, len: t.length });
    else if (l.box && l.box[1] + l.box[3] / 2 <= titleBand && apps.some((re) => re.test(t))) out.push({ kind: 'title bar', box: l.box, len: t.length });
  }
  return out;
}

/**
 * Everything the scan can see in one frame's OCR lines ({ text, box }). opts: { patterns (from textPatterns), leak (leak words),
 * final (config privacy.finalScan), titles (look for title bars: footage only) }. Returns [{ kind, rule, len, box, where }],
 * one per kind and line; `where` is the redacted message, never the private text.
 */
export function scanLines(lines, { patterns, leak = [], final = {}, titles = false } = {}) {
  const hits = [];
  const push = (kind, box, len, extra = '') => hits.push({ kind, rule: FINAL_RULE, len, box, where: `${kind} on screen${at(box)}${extra}` });
  for (const l of lines) {
    const t = String(l.text ?? '');
    if (!t.trim()) continue;
    const kinds = new Set();
    for (const p of patterns) {
      const m = p.re.exec(t);
      if (m && !kinds.has(p.kind)) {
        kinds.add(p.kind);
        push(p.kind, l.box ?? null, m[0].length);
      }
    }
    if (leakHits(t, leak).length) push('leak word', l.box ?? null, t.length);
  }
  const list = fileListing(lines, final);
  if (list) push('file listing', list.box, list.n, `, ${list.long ? 'a long-format row' : `${list.n} file names`}`);
  if (titles) for (const b of titleBars(lines, final)) push('title bar', b.box, b.len);
  return hits;
}

/** Text of a motion shot's props that is shown on screen: every string, but not the file references that are only read. */
export function propStrings(props, path = '') {
  if (typeof props === 'string') return /^file:/i.test(props) ? [] : [{ path, text: props }];
  if (Array.isArray(props)) return props.flatMap((v, i) => propStrings(v, `${path}[${i}]`));
  if (props && typeof props === 'object') return Object.entries(props).flatMap(([k, v]) => (/^(src|image|video|poster|file|font|audio|asset)$/i.test(k) ? [] : propStrings(v, path ? `${path}.${k}` : k)));
  return [];
}

/**
 * The text check of a shot's props, cheap enough for every build. Returns [{ kind, rule, where }]: the kind and which
 * prop (its path), never the text.
 */
export function scanProps(props, { patterns, leak = [], final = {} } = {}) {
  const out = [];
  const strings = propStrings(props);
  for (const s of strings) {
    for (const h of scanLines(s.text.split('\n').map((text) => ({ text })), { patterns, leak, final })) {
      if (h.kind !== 'file listing') out.push({ kind: h.kind, rule: PROPS_RULE, where: `${h.kind} in the props (${s.path || 'text'})` });
    }
  }
  // a listing can span several props (one name per line item): read all the strings together
  const all = scanLines(strings.flatMap((s) => s.text.split('\n').map((text) => ({ text }))), { patterns: [], final });
  for (const h of all) if (h.kind === 'file listing') out.push({ kind: h.kind, rule: PROPS_RULE, where: `${h.kind} in the props (${h.where.split(', ').slice(1).join(', ')})` });
  const seen = new Set();
  return out.filter((o) => !seen.has(o.where) && seen.add(o.where));
}

/**
 * Hits of many frames merged into runs: one entry per kind per stretch of consecutive frames. frames: [{ t, hits }] in time
 * order; gap: the most seconds between two frames of one run. Returns [{ kind, rule, from, to, frames, where }].
 */
export function mergeRuns(frames, gap) {
  const open = new Map();
  const out = [];
  for (const f of frames) {
    const now = new Set();
    for (const h of f.hits) {
      now.add(h.kind);
      const cur = open.get(h.kind);
      if (cur && f.t - cur.to <= gap + 1e-9) {
        cur.to = f.t;
        cur.frames++;
      } else {
        const run = { kind: h.kind, rule: h.rule, from: f.t, to: f.t, frames: 1, where: h.where };
        open.set(h.kind, run);
        out.push(run);
      }
    }
  }
  return out;
}

/**
 * The frames of the preview to read: [{ file, t }], t in preview seconds. fps is a number (a frame every 1/fps s) or
 * "all": every frame the picture changed in. mpdecimate drops a frame only when no block of it differs from the last
 * kept one by more than a few pixels of text, so a new line of text always keeps its frame, and a still picture costs one.
 */
export function leakFrames(video, dir, fps = 10) {
  fs.mkdirSync(dir, { recursive: true });
  const all = fps === 'all';
  const vf = all ? 'mpdecimate,showinfo' : `fps=${fps},showinfo`;
  const r = spawnSync('ffmpeg', ['-nostdin', '-hide_banner', '-nostats', '-i', video, '-an', '-vf', vf, '-fps_mode', 'vfr', '-q:v', '3', '-y', path.join(dir, '%06d.jpg')], { encoding: 'utf8', maxBuffer: 1024 * 1024 * 512 });
  if (r.error) throw new Error(`ffmpeg not found: ${r.error.message}`);
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${String(r.stderr).trim().split('\n').slice(-3).join('\n')}`);
  const times = [...String(r.stderr).matchAll(/Parsed_showinfo.*?pts_time:([\d.]+)/g)].map((m) => Number(m[1]));
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.jpg')).sort();
  return files.map((f, i) => ({ file: path.join(dir, f), t: times[i] ?? i / (all ? 30 : fps) }));
}
