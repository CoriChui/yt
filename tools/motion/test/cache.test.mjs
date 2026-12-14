import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { PROFILES, assetSignature, changedParts, hfSceneHash, keyFile, keyParts, pickRender, profileFile, renderKey } from '../lib/cache.mjs';

/** A tiny scenes folder: Scene imports ./helper.mjs and names _shared; Other is unrelated. A fresh tree each time (a scene's hash is kept per path for the run). */
function tree() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cache-test-'));
  const hf = path.join(dir, 'hf');
  fs.mkdirSync(path.join(hf, 'Scene'), { recursive: true });
  fs.mkdirSync(path.join(hf, 'Other'));
  fs.mkdirSync(path.join(hf, '_shared'));
  fs.writeFileSync(path.join(hf, '_shared', 'kit.mjs'), 'export const a = 1;\n');
  fs.writeFileSync(path.join(hf, 'Scene', 'helper.mjs'), 'export const p = 1;\n');
  fs.writeFileSync(path.join(hf, 'Scene', 'scene.mjs'), "import { p } from './helper.mjs';\nimport { a } from '../_shared/kit.mjs';\nexport const build = () => p + a;\n");
  fs.writeFileSync(path.join(hf, 'Other', 'scene.mjs'), 'export const build = () => 2;\n');
  return { dir, hf };
}
const key = (hf, over = {}) => renderKey({ comp: 'Scene', props: { seconds: 5, text: 'x' }, hfDir: hf, profile: 'draft', versions: { hyperframes: '1' }, ...over });
const fresh = () => tree();

test('same inputs give the same key, whatever the key order in props', () => {
  const { hf } = fresh();
  assert.equal(key(hf), key(hf));
  assert.equal(key(hf, { props: { text: 'x', seconds: 5 } }), key(hf));
});

test('a changed prop, profile, media file or engine version gives a new key', () => {
  const { hf } = fresh();
  const base = key(hf);
  assert.notEqual(key(hf, { props: { seconds: 5, text: 'y' } }), base);
  assert.notEqual(key(hf, { profile: 'final' }), base);
  assert.notEqual(key(hf, { media: ['_assets/a.mp4|10|1'] }), base);
  assert.notEqual(key(hf, { versions: { hyperframes: '2' } }), base);
  assert.notEqual(key(hf, { still: 3 }), base);
});

test('scene code: its own folder and the shared stage change the key, other scenes do not', () => {
  const t = fresh();
  const before = key(t.hf);
  assert.equal(hfSceneHash(t.hf, 'Scene'), hfSceneHash(t.hf, 'Scene'));
  const u = fresh();
  fs.writeFileSync(path.join(u.hf, 'Other', 'scene.mjs'), 'export const build = () => 3;\n');
  assert.equal(key(u.hf), before, 'another scene');
  const v = fresh();
  fs.writeFileSync(path.join(v.hf, '_shared', 'kit.mjs'), 'export const a = 2;\n');
  assert.notEqual(key(v.hf), before, 'the shared stage');
  const w = fresh();
  fs.writeFileSync(path.join(w.hf, 'Scene', 'helper.mjs'), 'export const p = 2;\n');
  assert.notEqual(key(w.hf), before, 'a file of the scene');
});

test('an unknown scene falls back to all of the scenes folder', () => {
  const a = fresh();
  const b = fresh();
  const k1 = renderKey({ comp: 'Nope', props: {}, hfDir: a.hf, profile: 'final' });
  fs.writeFileSync(path.join(b.hf, 'Other', 'scene.mjs'), 'export const build = () => 9;\n');
  assert.notEqual(renderKey({ comp: 'Nope', props: {}, hfDir: b.hf, profile: 'final' }), k1);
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

test('a render made with the old encoder settings gets a new key', () => {
  const { hf } = fresh();
  const base = { comp: 'Scene', props: {}, hfDir: hf };
  const old = { name: 'draft', scale: 0.5, bitrate: '12M', suffix: '.draft' };
  assert.notEqual(renderKey({ ...base, profile: 'draft' }), renderKey({ ...base, profile: old }));
  assert.notEqual(renderKey({ ...base, profile: 'draft' }), renderKey({ ...base, profile: { ...PROFILES.draft, crf: 20 } }));
  assert.notEqual(renderKey({ ...base, profile: 'draft' }), renderKey({ ...base, profile: { ...PROFILES.draft, hfQuality: 'high' } }));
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
  const write = (hf, body) => fs.writeFileSync(path.join(hf, 'Scene', 'scene.mjs'), body);
  const scene = (w, extra = '') => "import { p } from './helper.mjs';\n" + extra + 'export const build = () => {\n  const size = ' + w + ';\n  return "<div style=width:" + size + "px>" + p + "</div>";\n};\n';
  const a = fresh();
  write(a.hf, scene(100));
  const base = key(a.hf);
  const b = fresh();
  write(b.hf, scene(100, '// a note about the scene\n/* and a block comment */\n').replace('return "', 'return   "'));
  assert.equal(key(b.hf), base, 'comments and spacing');
  const d = fresh();
  write(d.hf, scene(101));
  assert.notEqual(key(d.hf), base, 'one pixel wider');
});

test('a scene file that does not parse still keys by its text', () => {
  const a = fresh();
  fs.writeFileSync(path.join(a.hf, 'Scene', 'scene.mjs'), 'export const build = () => {{{ 1');
  const k1 = key(a.hf);
  const b = fresh();
  fs.writeFileSync(path.join(b.hf, 'Scene', 'scene.mjs'), 'export const build = () => {{{ 2');
  assert.notEqual(key(b.hf), k1);
});

test('keyParts and changedParts name what made a render out of date', () => {
  const { hf } = fresh();
  const parts = (over = {}) => keyParts({ comp: 'Scene', props: { seconds: 5, text: 'x' }, hfDir: hf, profile: 'draft', versions: { hyperframes: '1' }, ...over });
  const now = parts();
  assert.deepEqual(Object.keys(now).sort(), ['code', 'engine', 'media', 'profile', 'props', 'versions']);
  assert.deepEqual(changedParts(now, parts()), ['key only']);
  assert.deepEqual(changedParts(now, parts({ props: { seconds: 5, text: 'y' } })), ['props']);
  assert.deepEqual(changedParts(now, parts({ profile: 'final', media: ['_assets/a.mp4|1|1'] })), ['media', 'profile']);
  assert.deepEqual(changedParts(now, parts({ versions: { hyperframes: '2' } })), ['versions']);
  assert.deepEqual(changedParts(null, now), ['no saved parts']);
});

test('scene code: a helper the scene imports from outside its folder counts in its key', () => {
  // the hash is remembered per path within a process, so each helper version gets its own temp tree
  const withHelper = (body) => {
    const { dir, hf } = fresh();
    fs.mkdirSync(path.join(dir, 'lib'));
    fs.writeFileSync(path.join(dir, 'lib', 'h.mjs'), body);
    fs.writeFileSync(path.join(hf, 'Scene', 'scene.mjs'), "import { h } from '../../lib/h.mjs';\nexport const build = () => h;\n");
    return hfSceneHash(hf, 'Scene');
  };
  assert.equal(withHelper('export const h = 1;\n'), withHelper('export const h = 1;\n'));
  assert.notEqual(withHelper('export const h = 1;\n'), withHelper('export const h = 2;\n'));
});

test('a change to a file the scene does not import keeps its key, a change to one it imports changes it', () => {
  // the hash is kept per path for the run, so each variant is its own fresh tree
  const a = fresh();
  fs.mkdirSync(path.join(a.dir, 'tools', 'doctor'), { recursive: true });
  fs.writeFileSync(path.join(a.dir, 'tools', 'doctor', 'checks.mjs'), 'export const x = 1;\n');
  const b = fresh();
  fs.mkdirSync(path.join(b.dir, 'tools', 'doctor'), { recursive: true });
  fs.writeFileSync(path.join(b.dir, 'tools', 'doctor', 'checks.mjs'), 'export const x = 2;\n');
  fs.writeFileSync(path.join(b.hf, 'Other', 'scene.mjs'), 'export const build = () => 3;\n');
  assert.equal(key(b.hf), key(a.hf));
  const c = fresh();
  fs.writeFileSync(path.join(c.hf, 'Scene', 'helper.mjs'), 'export const p = 9;\n');
  assert.notEqual(key(c.hf), key(a.hf));
});

test('the real Focus scene is keyed by motion and core code only, never by the doctor, audio or roughcut tools', async () => {
  const { hfSceneFiles } = await import('../lib/cache.mjs');
  const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..', '..');
  const hfDir = path.join(repo, 'tools', 'motion', 'hf');
  for (const scene of fs.readdirSync(hfDir).filter((n) => fs.statSync(path.join(hfDir, n)).isDirectory())) {
    const outside = hfSceneFiles(hfDir, scene).map((f) => path.relative(repo, f)).filter((f) => !/^(tools\/(motion|core)\/|config\/)/.test(f));
    assert.deepEqual(outside, [], `${scene} reaches code outside tools/motion and tools/core: ${outside.join(', ')}`);
  }
});
