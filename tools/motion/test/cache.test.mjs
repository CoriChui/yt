import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { PROFILES, assetSignature, changedParts, closure, encodeOptions, keyFile, keyParts, pickRender, profileFile, renderKey, sceneFile, sceneHash } from '../lib/cache.mjs';

/** A tiny src/ tree: Scene imports ./common; Other is unrelated. */
function tree() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cache-test-'));
  const src = path.join(dir, 'src');
  fs.mkdirSync(path.join(src, 'v2'), { recursive: true });
  fs.writeFileSync(path.join(src, 'common.tsx'), 'export const a = 1;\n');
  fs.writeFileSync(path.join(src, 'v2', 'parts.tsx'), "import { a } from '../common';\nexport const p = a;\n");
  fs.writeFileSync(path.join(src, 'Scene.tsx'), "import { p } from './v2/parts';\nexport const Scene = () => p;\n");
  fs.writeFileSync(path.join(src, 'Other.tsx'), 'export const Other = () => 2;\n');
  fs.writeFileSync(path.join(src, 'Root.tsx'), "import { Scene } from './Scene';\nimport { Other } from './Other';\n");
  return { dir, src };
}
const key = (src, over = {}) => renderKey({ comp: 'Scene', props: { seconds: 5, text: 'x' }, srcDir: src, profile: 'draft', ...over });
// the hash of a scene is remembered within a process; tests that edit files need a fresh path each time
const fresh = () => tree();

test('same inputs give the same key, whatever the key order in props', () => {
  const { src } = fresh();
  assert.equal(key(src), key(src));
  assert.equal(key(src, { props: { text: 'x', seconds: 5 } }), key(src));
});

test('a changed prop, profile, media file or version gives a new key', () => {
  const { src } = fresh();
  const base = key(src);
  assert.notEqual(key(src, { props: { seconds: 5, text: 'y' } }), base);
  assert.notEqual(key(src, { profile: 'final' }), base);
  assert.notEqual(key(src, { media: ['_assets/a.mp4|10|1'] }), base);
  assert.notEqual(key(src, { remotion: '4.0.531' }), base);
});

test('scene code: its own file and its imports change the key, other scenes do not', () => {
  const t = fresh();
  assert.equal(sceneFile(t.src, 'Scene'), path.join(t.src, 'Scene.tsx'));
  assert.deepEqual(closure(path.join(t.src, 'Scene.tsx')).map((f) => path.relative(t.src, f)), ['Scene.tsx', 'common.tsx', path.join('v2', 'parts.tsx')]);
  const before = key(t.src);
  // the sources of other scenes
  fs.writeFileSync(path.join(t.src, 'Other.tsx'), 'export const Other = () => 3;\n');
  fs.writeFileSync(path.join(t.src, 'Root.tsx'), '// changed\n');
  assert.equal(sceneHash(t.src, 'Scene'), sceneHash(t.src, 'Scene'));
  // memo is per process: use a copy of the tree for the "after" checks
  const u = fresh();
  fs.writeFileSync(path.join(u.src, 'Other.tsx'), 'export const Other = () => 3;\n');
  assert.equal(key(u.src), before);
  const v = fresh();
  fs.writeFileSync(path.join(v.src, 'common.tsx'), 'export const a = 2;\n');
  assert.notEqual(key(v.src), before);
  const w = fresh();
  fs.writeFileSync(path.join(w.src, 'Scene.tsx'), "import { p } from './v2/parts';\nexport const Scene = () => p + 1;\n");
  assert.notEqual(key(w.src), before);
});

test('an unknown scene falls back to all of src/', () => {
  const a = fresh();
  const b = fresh();
  const k1 = renderKey({ comp: 'Nope', props: {}, srcDir: a.src, profile: 'final' });
  fs.writeFileSync(path.join(b.src, 'Other.tsx'), 'export const Other = () => 9;\n');
  assert.notEqual(renderKey({ comp: 'Nope', props: {}, srcDir: b.src, profile: 'final' }), k1);
});

test('asset signature follows the real file and folder contents', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'assets-test-'));
  fs.mkdirSync(path.join(dir, '_assets', 'seq'), { recursive: true });
  fs.writeFileSync(path.join(dir, '_assets', 'a.png'), 'aaa');
  fs.writeFileSync(path.join(dir, '_assets', 'seq', '1.png'), '1');
  const props = { image: '_assets/a.png', frames: '_assets/seq', text: 'HELLO', nested: [{ x: '_assets/missing.png' }] };
  const s1 = assetSignature(props, dir);
  assert.equal(s1.length, 2);
  assert.deepEqual(assetSignature(props, dir), s1);
  fs.writeFileSync(path.join(dir, '_assets', 'seq', '2.png'), '22');
  assert.equal(assetSignature(props, dir).length, 3);
  fs.writeFileSync(path.join(dir, '_assets', 'a.png'), 'aaaa');
  assert.notDeepEqual(assetSignature(props, dir)[0], s1[0]);
});

test('draft and final get different files', () => {
  assert.equal(profileFile('/o/x.mp4', 'final'), '/o/x.mp4');
  assert.equal(profileFile('/o/x.mp4', 'draft'), '/o/x.draft.mp4');
  assert.equal(profileFile('/o/x@2.png', 'draft'), '/o/x@2.draft.png');
  assert.equal(PROFILES.draft.scale, 1 / 3, '1280x720 of the 3840x2160 timeline');
});

test('both profiles encode in software at a constant quality, never the hardware encoder at a fixed bitrate', () => {
  assert.deepEqual(encodeOptions('draft'), { hardwareAcceleration: 'disable', crf: 18, x264Preset: 'veryfast', jpegQuality: 95 });
  assert.deepEqual(encodeOptions('final'), { hardwareAcceleration: 'disable', crf: 14, x264Preset: 'faster', jpegQuality: 95 });
  for (const o of [encodeOptions('draft'), encodeOptions('final')]) assert.equal('videoBitrate' in o, false);
});

test('a render made with the old encoder settings gets a new key', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'enc-key-'));
  fs.writeFileSync(path.join(dir, 'A.tsx'), 'export const A = () => null;');
  const base = { comp: 'A', props: {}, srcDir: dir };
  const old = { name: 'draft', scale: 0.5, bitrate: '12M', suffix: '.draft' };
  assert.notEqual(renderKey({ ...base, profile: 'draft' }), renderKey({ ...base, profile: old }));
  assert.notEqual(renderKey({ ...base, profile: 'draft' }), renderKey({ ...base, profile: { ...PROFILES.draft, crf: 20 } }));
});

test('pickRender: a current final, else a current draft', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pick-test-'));
  const fin = path.join(dir, 's.mp4');
  const dra = path.join(dir, 's.draft.mp4');
  const keys = { final: 'F1', draft: 'D1' };
  assert.equal(pickRender(fin, keys), null);
  fs.writeFileSync(dra, 'd');
  fs.writeFileSync(keyFile(dra), 'D1');
  assert.deepEqual(pickRender(fin, keys), { file: dra, profile: 'draft', stale: false });
  fs.writeFileSync(fin, 'f');
  fs.writeFileSync(keyFile(fin), 'F1');
  assert.deepEqual(pickRender(fin, keys), { file: fin, profile: 'final', stale: false });
  // the final goes stale (scene code changed): the current draft wins over it
  assert.equal(pickRender(fin, { final: 'F2', draft: 'D1' }).file, dra);
  // no keys known: the newest keyed render, marked stale
  assert.equal(pickRender(fin, null).file, fin);
  assert.equal(pickRender(fin, null).stale, true);
});

test('pickRender: with keys unknown, a keyless old final loses to a keyed draft', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pick-test-'));
  const fin = path.join(dir, 's.mp4');
  const dra = path.join(dir, 's.draft.mp4');
  fs.writeFileSync(fin, 'old final, no key');
  fs.writeFileSync(dra, 'd');
  fs.writeFileSync(keyFile(dra), 'D1');
  assert.equal(pickRender(fin, null).file, dra);
});

test('pickRender: an unkeyed or mismatched final never beats a current draft', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pick-test-'));
  const fin = path.join(dir, 's.mp4');
  const dra = path.join(dir, 's.draft.mp4');
  // an old final with no key file, newer on disk than the draft
  fs.writeFileSync(dra, 'd');
  fs.writeFileSync(keyFile(dra), 'D1');
  fs.writeFileSync(fin, 'f');
  const later = new Date(Date.now() + 60000);
  fs.utimesSync(fin, later, later);
  assert.deepEqual(pickRender(fin, { final: 'F1', draft: 'D1' }), { file: dra, profile: 'draft', stale: false });
  // the same with a final whose key is simply different
  fs.writeFileSync(keyFile(fin), 'OLD');
  assert.deepEqual(pickRender(fin, { final: 'F1', draft: 'D1' }), { file: dra, profile: 'draft', stale: false });
});

test('pickRender: nothing current still returns the newest render, marked stale, never null', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pick-test-'));
  const fin = path.join(dir, 's.mp4');
  const dra = path.join(dir, 's.draft.mp4');
  // a keyed draft whose key no longer matches (the plan changed), and no final at all
  fs.writeFileSync(dra, 'd');
  fs.writeFileSync(keyFile(dra), 'D-old');
  assert.deepEqual(pickRender(fin, { final: 'F1', draft: 'D1' }), { file: dra, profile: 'draft', stale: true });
  // with an unkeyed final as well, the newer file is the one used
  fs.writeFileSync(fin, 'f');
  const later = new Date(Date.now() + 60000);
  fs.utimesSync(fin, later, later);
  assert.equal(pickRender(fin, { final: 'F1', draft: 'D1' }).file, fin);
  assert.equal(pickRender(fin, { final: 'F1', draft: 'D1' }).stale, true);
});

test('scene code: a comment or spacing edit keeps the key; a 1 px edit changes it', () => {
  const write = (src, body) => fs.writeFileSync(path.join(src, 'Scene.tsx'), body);
  const scene = (w, extra = '') => `import { p } from './v2/parts';\n${extra}export const Scene = () => {\n  const size = ${w};\n  return <div style={{ width: size, height: 20 }}>{p}</div>;\n};\n`;
  const a = fresh();
  write(a.src, scene(100));
  const base = key(a.src);
  const b = fresh();
  write(b.src, scene(100, '// a note about the scene\n/* and a block comment */\n').replace('return <div', 'return   <div'));
  assert.equal(key(b.src), base, 'comments and spacing');
  const d = fresh();
  write(d.src, scene(101));
  assert.notEqual(key(d.src), base, 'one pixel wider');
});

test('a scene file that does not parse still keys by its text', () => {
  const a = fresh();
  fs.writeFileSync(path.join(a.src, 'Scene.tsx'), 'export const Scene = () => {{{ 1');
  const k1 = key(a.src);
  const b = fresh();
  fs.writeFileSync(path.join(b.src, 'Scene.tsx'), 'export const Scene = () => {{{ 2');
  assert.notEqual(key(b.src), k1);
});

test('keyParts and changedParts name what made a render out of date', () => {
  const { src } = fresh();
  const parts = (over = {}) => keyParts({ comp: 'Scene', props: { seconds: 5, text: 'x' }, srcDir: src, profile: 'draft', ...over });
  const now = parts();
  assert.deepEqual(Object.keys(now).sort(), ['code', 'media', 'profile', 'props', 'remotion']);
  assert.deepEqual(changedParts(now, parts()), ['key only']);
  assert.deepEqual(changedParts(now, parts({ props: { seconds: 5, text: 'y' } })), ['props']);
  assert.deepEqual(changedParts(now, parts({ profile: 'final', media: ['_assets/a.mp4|1|1'] })), ['media', 'profile']);
  assert.deepEqual(changedParts(null, now), ['no saved parts']);
});

test('scene code: a helper the scene imports from outside src/ counts in its key', () => {
  // the hash is remembered per path within a process, so each helper version gets its own temp tree
  const withHelper = (body) => {
    const { dir, src } = fresh();
    fs.mkdirSync(path.join(dir, 'lib'));
    fs.writeFileSync(path.join(dir, 'lib', 'h.mjs'), body);
    fs.writeFileSync(path.join(src, 'A.tsx'), "import { h } from '../lib/h.mjs';\nexport const A = () => h;\n");
    return sceneHash(src, 'A');
  };
  assert.equal(withHelper('export const h = 1;\n'), withHelper('export const h = 1;\n'));
  assert.notEqual(withHelper('export const h = 1;\n'), withHelper('export const h = 2;\n'));
});

test('a scene file that cannot be found falls back to all of src/ and the lib files it imports', () => {
  const mk = (kit, other = 'export const o = 1;\n') => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cache-fb-'));
    fs.mkdirSync(path.join(dir, 'src'));
    fs.mkdirSync(path.join(dir, 'lib', 'kit'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'src', 'A.tsx'), "import { k } from '../lib/kit/x.mjs';\nexport const A = () => k;\n");
    fs.writeFileSync(path.join(dir, 'lib', 'kit', 'x.mjs'), kit);
    fs.writeFileSync(path.join(dir, 'lib', 'cache.mjs'), other);
    return path.join(dir, 'src');
  };
  const base = key(mk('export const k = 1;\n'), { comp: 'Missing' });
  assert.notEqual(key(mk('export const k = 2;\n'), { comp: 'Missing' }), base);
  // tooling that no scene imports does not count
  assert.equal(key(mk('export const k = 1;\n', 'export const o = 2;\n'), { comp: 'Missing' }), base);
});
