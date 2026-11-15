// What a render depends on, and which render file a timeline should use.
//
// A render is reused when its key matches. The key covers: the shot's props as the scene gets them (media already resolved to public/ names, plus the size and
// change time of the files behind those names), the code of the scene that draws it, the Remotion version, and the render profile
// (draft or final). It is stored next to the video as `<video>.key`.
//
// "The code of the scene" = the scene's own file plus every file it imports from src/ and lib/ (followed
// through relative imports), hashed by what esbuild makes of it when it minifies whitespace and syntax: comments
// and spacing do not count, anything that changes what the code does does. Names are kept as written (esbuild picks
// short names from the file's letter counts, so a comment edit could rename them). A change to another scene
// doesn't touch it. If the scene's file can't be found, the key falls back to all of src/ plus the lib/ helpers src/ imports, which is always safe.
//
// A HyperFrames shot ("engine": "hyperframes") keys the same way with three changes: the code is its scene folder
// (hf/<Scene>/, every file), all of hf/_shared/ when the scene names it anywhere, and what its files pull in from
// elsewhere through relative imports and `new URL('..', import.meta.url)` reads; the pinned versions of the engine and its libraries stand in for the Remotion
// version; and the key names its engine. A Remotion key is exactly what it was before HyperFrames existed.

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { transformSync } from 'esbuild';

// Both profiles encode in software (x264 at a constant quality). The hardware encoder at a fixed bitrate refreshed a
// near-still picture in bursts (5 changed frames, then 7 identical), and a thin line growing across it moved every
// second frame. jpegQuality is the browser's frame capture (the renderer's default is 80); 95 cost nothing measurable.
export const PROFILES = {
  // a third of the size (1280x720 of the 3840x2160 timeline), for rough cuts and review. QA reads the cut at 1080p, so a draft is upscaled there.
  // hfQuality: the HyperFrames encoder preset nearest the crf (its standard is crf 18, its high crf 15)
  draft: { name: 'draft', scale: 1 / 3, crf: 18, preset: 'veryfast', jpegQuality: 95, suffix: '.draft', hfQuality: 'standard' },
  // full 3840x2160
  final: { name: 'final', scale: 1, crf: 14, preset: 'faster', jpegQuality: 95, suffix: '', hfQuality: 'high' },
};

/** The encoder options a render passes to renderMedia for this profile. */
export function encodeOptions(profile) {
  const p = typeof profile === 'string' ? PROFILES[profile] : profile;
  return { hardwareAcceleration: 'disable', crf: p.crf, x264Preset: p.preset, jpegQuality: p.jpegQuality };
}

const sha = (s) => crypto.createHash('sha1').update(s).digest('hex');
const EXT = ['.tsx', '.ts', '.jsx', '.js', '.mjs', '.json'];

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : EXT.includes(path.extname(p)) ? [p] : [];
  });
}

/** The file a relative import points at, or null. */
function resolveImport(from, spec) {
  const base = path.resolve(path.dirname(from), spec);
  for (const c of [base, ...EXT.map((e) => base + e), ...EXT.map((e) => path.join(base, 'index' + e))]) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  return null;
}

/** The src file that defines scene `comp` (`export const Comp` / `export function Comp`), or null. */
export function sceneFile(srcDir, comp) {
  const re = new RegExp(`export\\s+(?:const|function|class)\\s+${comp}\\b`);
  for (const f of walk(srcDir).sort()) {
    if (path.basename(f) === 'Root.tsx') continue;
    if (re.test(fs.readFileSync(f, 'utf8'))) return f;
  }
  return null;
}

/** Files a source file pulls in through relative imports, itself included. */
export function closure(entry) {
  return follow([entry], () => []);
}

// Files reached from `entries` through relative imports, plus whatever `extra(file, text)` names; code files only are read.
function follow(entries, extra) {
  const seen = new Set();
  const todo = [...entries];
  while (todo.length) {
    const f = todo.pop();
    if (seen.has(f)) continue;
    seen.add(f);
    if (!EXT.includes(path.extname(f))) continue;
    const text = fs.readFileSync(f, 'utf8');
    for (const m of text.matchAll(/(?:from|import)\s*\(?\s*['"](\.{1,2}\/[^'"]*)['"]/g)) {
      const r = resolveImport(f, m[1]);
      if (r) todo.push(r);
    }
    todo.push(...extra(f, text));
  }
  return [...seen].sort();
}

// every file under a folder, any extension; hidden files (.DS_Store) do not count
const allFiles = (dir) =>
  fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => !e.name.startsWith('.'))
    .flatMap((e) => (e.isDirectory() ? allFiles(path.join(dir, e.name)) : [path.join(dir, e.name)]));

// files a module reads next to itself: new URL('./x', import.meta.url); a folder counts with everything in it
function urlRefs(file, text) {
  const out = [];
  for (const m of text.matchAll(/new\s+URL\(\s*['"](\.{1,2}\/[^'"]*)['"]\s*,\s*import\.meta\.url\s*\)/g)) {
    const p = path.resolve(path.dirname(file), m[1]);
    if (!fs.existsSync(p)) continue;
    out.push(...(fs.statSync(p).isDirectory() ? allFiles(p) : [p]));
  }
  return out;
}

const contentOf = (f) => (EXT.includes(path.extname(f)) ? codeOf(f) : sha(fs.readFileSync(f)));

/**
 * The files that draw HyperFrames scene `scene`, absolute and sorted: every file in hfDir/<scene>/; all of
 * hfDir/_shared/ when any of those files says `_shared` (a plain text match, so an import the patterns below would
 * miss still counts the folder); and anything else they pull in through relative imports and
 * new URL(..., import.meta.url) reads, followed file to file (so _shared/kit.mjs naming kit-browser.mjs reaches what
 * that imports from lib/). If the scene folder is missing, all of hfDir counts.
 */
export function hfSceneFiles(hfDir, scene) {
  const root = path.resolve(hfDir);
  const dir = path.join(root, scene);
  const shared = path.join(root, '_shared');
  if (!(fs.existsSync(dir) && fs.statSync(dir).isDirectory())) return allFiles(root).sort();
  const own = allFiles(dir);
  const names = own.some((f) => fs.readFileSync(f).includes('_shared')) && fs.existsSync(shared);
  return [...new Set([...follow(own, urlRefs), ...(names ? allFiles(shared) : [])])].sort();
}

const hfMemo = new Map();
/**
 * Hash of what draws HyperFrames scene `scene` (exactly the files of hfSceneFiles), by content: code as esbuild
 * minifies it, so a comment edit does not count. A scene that never names _shared does not change when a shared file
 * does. Kept for the run, like sceneHash.
 */
export function hfSceneHash(hfDir, scene) {
  const k = `${hfDir}|${scene}`;
  if (hfMemo.has(k)) return hfMemo.get(k);
  const files = hfSceneFiles(hfDir, scene);
  const root = path.resolve(hfDir);
  const h = sha(files.map((f) => `${path.relative(root, f)}\n${contentOf(f)}`).join('\0'));
  hfMemo.set(k, h);
  return h;
}

const LOADERS = { '.tsx': 'tsx', '.ts': 'ts', '.jsx': 'jsx', '.js': 'js', '.mjs': 'js', '.json': 'json' };
const minified = new Map();
/** A source file as esbuild minifies it (the same text after a comment or spacing edit); the raw text if it does not parse. */
export function codeOf(file) {
  const text = fs.readFileSync(file, 'utf8');
  const k = `${file}\0${sha(text)}`;
  if (!minified.has(k)) {
    let out;
    try {
      out = transformSync(text, { loader: LOADERS[path.extname(file)] ?? 'tsx', minifyWhitespace: true, minifySyntax: true, jsx: 'preserve', legalComments: 'none' }).code;
    } catch {
      out = text; // a file esbuild cannot read keys by its raw text: still safe
    }
    minified.set(k, out);
  }
  return minified.get(k);
}

const memo = new Map();
/** Hash of the code that draws scene `comp`. */
export function sceneHash(srcDir, comp) {
  const k = `${srcDir}|${comp}`;
  if (memo.has(k)) return memo.get(k);
  const entry = sceneFile(srcDir, comp);
  // fallback: every src file plus the lib/ helpers they import (not lib/ tooling no scene reaches)
  const files = entry ? closure(entry) : follow(walk(srcDir), () => []);
  const h = sha(files.map((f) => `${path.relative(srcDir, f)}\n${codeOf(f)}`).join('\0'));
  memo.set(k, h);
  return h;
}

/**
 * Size and change time of every media file the (resolved) props point at: any string that names a
 * file or folder under public/ (the "_assets/..." names media() hands out). Hard-linked clips share
 * the source's inode, so this sees the real file's change.
 */
export function assetSignature(props, publicDir) {
  const sigs = [];
  const sig = (p, rel) => {
    const st = fs.statSync(p);
    if (st.isDirectory()) fs.readdirSync(p).sort().forEach((n) => sig(path.join(p, n), `${rel}/${n}`));
    else sigs.push(`${rel}|${st.size}|${st.mtimeMs}`);
  };
  const walkv = (v) => {
    if (typeof v === 'string') {
      if (!v || v.length > 300 || v.includes('\n') || path.isAbsolute(v) || v.includes('..')) return;
      const p = path.join(publicDir, v);
      if (fs.existsSync(p)) sig(p, v);
    } else if (Array.isArray(v)) v.forEach(walkv);
    else if (v && typeof v === 'object') Object.values(v).forEach(walkv);
  };
  walkv(props);
  return sigs.sort();
}

/** Props with object keys sorted, so key order in a shot list never changes the key. */
export const stable = (v) =>
  Array.isArray(v) ? v.map(stable) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, stable(v[k])])) : v;

/**
 * The key of one render. `props` is the shot's final props (length included, media unresolved);
 * `media` from assetSignature; `remotion` the pinned version.
 */
/** What of a profile changes the picture. */
const profileParts = (p) => [p.name, p.scale, p.bitrate ?? null, p.crf ?? null, p.preset ?? null, p.jpegQuality ?? null];

// engine: 'hyperframes', or 'remotion' (also what no engine here means: render.mjs names the engine only for a HyperFrames key, and a
// shot with no engine of its own is a HyperFrames shot, see lib/engine.mjs). A HyperFrames key also takes hfDir (the scenes folder) and
// versions (hfVersions(): the installed engine, libraries and esbuild); its profile part adds the encoder preset.
const isHf = (engine) => {
  if (engine === 'hyperframes') return true;
  if (engine === 'remotion' || engine === undefined) return false;
  throw new Error(`unknown engine ${engine}`);
};
const versionText = (versions) => Object.keys(versions).sort().map((k) => `${k}@${versions[k]}`).join(' ');

export function renderKey({ comp, props, srcDir, profile, media = [], remotion = '', still = null, engine, hfDir, versions = {} }) {
  const p = typeof profile === 'string' ? PROFILES[profile] : profile;
  if (isHf(engine)) {
    return sha(JSON.stringify({ engine, comp, props: stable(props), code: hfSceneHash(hfDir, comp), profile: [...profileParts(p), p.hfQuality ?? null], media, versions: versionText(versions), still }));
  }
  return sha(JSON.stringify({ comp, props: stable(props), code: sceneHash(srcDir, comp), profile: profileParts(p), media, remotion, still }));
}

/** The parts of a key, each hashed: which one changed tells why a shot was rendered again. */
export function keyParts({ comp, props, srcDir, profile, media = [], remotion = '', still = null, engine, hfDir, versions = {} }) {
  const p = typeof profile === 'string' ? PROFILES[profile] : profile;
  const h = (v) => sha(JSON.stringify(v)).slice(0, 10);
  if (isHf(engine)) {
    return { engine, props: h(stable(props)), code: h(hfSceneHash(hfDir, comp)), media: h(media), profile: h([...profileParts(p), p.hfQuality ?? null, still]), versions: versionText(versions) };
  }
  return { props: h(stable(props)), code: h(sceneHash(srcDir, comp)), media: h(media), profile: h([...profileParts(p), still]), remotion };
}

/** Why a render is out of date: the parts that differ from the ones saved with it. */
export function changedParts(old, now) {
  if (!old) return ['no saved parts'];
  const d = Object.keys(now).filter((k) => old[k] !== now[k]);
  return d.length ? d : ['key only'];
}

/** Where a render's key parts are kept, next to it. */
export const partsFile = (file) => `${file}.parts.json`;

export const keyFile = (file) => `${file}.key`;
export const readKey = (file) => (fs.existsSync(keyFile(file)) ? fs.readFileSync(keyFile(file), 'utf8').trim() : null);

/** The path of a profile's render for a final-named file (`x.mp4` -> `x.draft.mp4` for a draft). */
export const profileFile = (finalFile, profile) => {
  const p = typeof profile === 'string' ? PROFILES[profile] : profile;
  const ext = path.extname(finalFile);
  return finalFile.slice(0, -ext.length) + p.suffix + ext;
};

/**
 * Which render of a shot a timeline should use. `finalFile` is the final's path; `keys` the current
 * key per profile ({final, draft}) or null when unknown (then the final if it exists, else the draft).
 * A current final wins, then a current draft. A render whose key differs, or that has no key (made
 * before keys existed), never beats a current one. When nothing is current, the newest existing
 * render is still better than the raw clip (its name already ties it to the right clip), so it is
 * returned as { file, stale: true } and the caller says so.
 */
export function pickRender(finalFile, keys = null) {
  const order = ['final', 'draft'].map((n) => ({ n, file: profileFile(finalFile, n) })).filter((c) => fs.existsSync(c.file));
  // keys unknown: the newest render made by this pipeline (it writes a key), else the newest at all;
  // never a keyless older final just for being a final. Marked stale, since it can't be checked.
  if (!keys) {
    const byAge = [...order].sort((x, y) => Number(readKey(y.file) !== null) - Number(readKey(x.file) !== null) || fs.statSync(y.file).mtimeMs - fs.statSync(x.file).mtimeMs);
    return byAge.length ? { file: byAge[0].file, profile: byAge[0].n, stale: true } : null;
  }
  for (const c of order) if (keys[c.n] && readKey(c.file) === keys[c.n]) return { file: c.file, profile: c.n, stale: false };
  const newest = [...order].sort((x, y) => fs.statSync(y.file).mtimeMs - fs.statSync(x.file).mtimeMs)[0];
  return newest ? { file: newest.file, profile: newest.n, stale: true } : null;
}

/** The scratch dir for a bundle. */
export const bundleDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'motion-bundle-'));
