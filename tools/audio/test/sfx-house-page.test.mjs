// The house picker: its page, its local server and the command. Every sound here is a TEST FIXTURE (sine tones made with
// ffmpeg in a temp folder), never a library sound; the library is a temp folder.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

import { housePage } from '../lib/sfx-house-page.mjs';
import { INDEX_VERSION } from '../lib/sfx-library.mjs';
import { startHouse } from '../sfx-house.mjs';
import { ffFixture } from '../../core/test/ff-fixture.mjs';

const AUDIO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'audio.mjs');
const skip = spawnSync('ffmpeg', ['-version']).status !== 0 && 'no ffmpeg';
const KINDS = ['tap', 'click', 'swish', 'whoosh', 'reveal', 'fail', 'impact', 'pop'];
const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-house-page-')));
const scriptOf = (html) => /<script>([\s\S]*)<\/script>/.exec(html)[1];
const dataOf = (html) => JSON.parse(/\nvar D=(.*);\n/.exec(html)[1]);

test('the page: compiles, one tab per kind, the add-kind box, the switch on only with a max length, no token, plain text', () => {
  const html = housePage({ kinds: KINDS, perKind: 16, maxLen: 0.9, fade: 0.1 });
  assert.match(html, /^<!doctype html>/);
  assert.doesNotThrow(() => new vm.Script(scriptOf(html)), 'the inline script compiles');
  const tabs = html.match(/<button[^>]*role="tab"[^>]*>[^<]*<\/button>/g) ?? [];
  assert.deepEqual(tabs.map((t) => />([^<]*)</.exec(t)[1]), KINDS);
  assert.match(html, /<form id="addkind"/);
  assert.match(html, /<input[^>]*id="newkind"/);
  assert.match(html, /<input[^>]*id="asbuild"[^>]*checked/);
  assert.match(html, /Play as the build plays it/);
  assert.deepEqual(dataOf(html), { kinds: KINDS, perKind: 16, maxLen: 0.9, fade: 0.1 });
  const plain = housePage({ kinds: KINDS, perKind: 16, maxLen: null, fade: null });
  assert.doesNotThrow(() => new vm.Script(scriptOf(plain)));
  assert.match(plain, /<input[^>]*id="asbuild"/);
  assert.doesNotMatch(plain, /<input[^>]*id="asbuild"[^>]*checked/);
  for (const h of [html, plain]) {
    assert.ok(!/[0-9a-f]{32}/.test(h), 'no token in the page');
    assert.ok(!h.includes('\u2014'), 'no em-dash');
    assert.ok(!/cl[a]ude/i.test(h));
    assert.ok(!/(src|href)="\/|https?:\/\//.test(h), 'relative links only');
    assert.ok(!/<script[^>]*src=/.test(h) && !/<link[^>]*stylesheet/.test(h), 'no outside assets');
    assert.match(h, /prefers-color-scheme:\s*dark/);
    // the row texts the page writes
    for (const s of ['subscription: not for the house set', 'no longer in the library', 'cut at ']) assert.ok(h.includes(s), s);
  }
  // a kind with no name yet gets its own tab; names are escaped
  const odd = housePage({ kinds: ['tap', '<b>', null], perKind: 16, maxLen: null, fade: null });
  assert.match(odd, /role="tab"[^>]*>no kind yet</);
  assert.ok(!odd.includes('<b>'));
});

// a temp library: five offered sounds (one under a subscription licence, one a take of a longer file) and an index by hand
function setup() {
  const dir = tmp();
  const lib = path.join(dir, 'lib');
  fs.mkdirSync(path.join(lib, 'inbox', 'kenney'), { recursive: true });
  fs.mkdirSync(path.join(lib, 'inbox', 'epidemic'), { recursive: true });
  const sine = (f, hz, sec) => ffFixture(['-f', 'lavfi', '-i', `sine=frequency=${hz}:duration=${sec}`, f]);
  sine(path.join(lib, 'inbox', 'kenney', 'tap1.wav'), 500, 0.3);
  sine(path.join(lib, 'inbox', 'kenney', 'tap2.wav'), 600, 0.4);
  sine(path.join(lib, 'inbox', 'kenney', 'soft-tap.wav'), 700, 1.5);
  sine(path.join(lib, 'inbox', 'kenney', 'ui-click.wav'), 800, 0.2);
  sine(path.join(lib, 'inbox', 'epidemic', 'tap-sub.wav'), 900, 0.3);
  const e = (id, file, words, extra = {}) => ({ id, file, source: 'kenney', pack: 'pack', licence: 'CC0 1.0', licenceUrl: 'https://x/lic', pageUrl: `https://x/${id}`, proof: null, durSec: 0.3, peakDb: -6, words, region: null, size: 1, mtimeMs: 1, ...extra });
  const entries = [
    e('e1', 'kenney/tap1.wav', ['tap']),
    e('e2', 'kenney/tap2.wav', ['tap'], { durSec: 0.4, peakDb: -12.4 }),
    e('e3', 'kenney/soft-tap.wav', ['soft', 'tap'], { durSec: 0.5, region: { start: 0.5, end: 1 } }),
    e('e4', 'kenney/ui-click.wav', ['ui', 'click']),
    e('sub', 'epidemic/tap-sub.wav', ['tap', 'sub'], { source: 'epidemic', licence: 'Epidemic Sound subscription' }),
  ];
  const index = { version: 2, entries, notOffered: [] };
  fs.writeFileSync(path.join(lib, 'index.json'), JSON.stringify(index));
  const config = { paths: { output: path.join(dir, 'out') }, audio: { sfx: { library: lib } } };
  return { dir, lib, index, config, ctx: { root: dir, config } };
}

const post = (url, body) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const houseOf = (lib) => JSON.parse(fs.readFileSync(path.join(lib, 'house.json'), 'utf8'));
const ROW_KEYS = ['durSec', 'id', 'licence', 'name', 'peakDb', 'region', 'source', 'subscription'];

test('the server: token, kinds, star and move by kind, the subscription and missing rows, junk kinds refused', { skip, timeout: 120000 }, async () => {
  const s = setup();
  const r = await startHouse(s.ctx, { port: 0, idleMinutes: 5, maxLen: 0.9, fade: 0.1, log: () => {} });
  try {
    assert.match(r.url, /^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{32}\/$/);
    const origin = new URL(r.url).origin;
    assert.equal((await fetch(`${origin}/`)).status, 404);
    assert.equal((await fetch(`${origin}/kinds`)).status, 404);
    assert.equal((await fetch(`${origin}/${'0'.repeat(32)}/kind?k=tap`)).status, 404);

    const page = await fetch(r.url);
    assert.equal(page.status, 200);
    const html = await page.text();
    assert.equal((html.match(/role="tab"/g) ?? []).length, KINDS.length);
    assert.match(html, /<input[^>]*id="asbuild"[^>]*checked/);
    assert.ok(!html.includes(r.token));

    // a kind lists its matching sounds; the subscription sound is listed, marked
    let k = await (await fetch(`${r.url}kind?k=tap`)).json();
    assert.equal(k.kind, 'tap');
    assert.deepEqual(k.starred, []);
    assert.deepEqual(k.others.map((x) => x.id).sort(), ['e1', 'e2', 'e3', 'sub']);
    assert.deepEqual(Object.keys(k.others[0]).sort(), ROW_KEYS);
    const subRow = k.others.find((x) => x.id === 'sub');
    assert.equal(subRow.subscription, true);
    assert.equal(k.others.find((x) => x.id === 'e1').subscription, false);
    assert.equal(k.others.find((x) => x.id === 'e3').name, 'soft-tap.wav take 1');
    assert.deepEqual(k.others.find((x) => x.id === 'e3').region, { start: 0.5, end: 1 });

    // stars: kept in order, starred first; refused for a subscription sound or an unknown id
    for (const id of ['e2', 'e1']) assert.equal((await post(`${r.url}star`, { id, kind: 'tap', on: true })).status, 200);
    const refused = await post(`${r.url}star`, { id: 'sub', kind: 'tap', on: true });
    assert.equal(refused.status, 400);
    assert.equal((await refused.json()).error, 'subscription sounds never go in the house set');
    const unknown = await post(`${r.url}star`, { id: 'nope', kind: 'tap', on: true });
    assert.equal(unknown.status, 400);
    assert.equal((await unknown.json()).error, 'no such sound in the library');
    k = await (await fetch(`${r.url}kind?k=tap`)).json();
    assert.deepEqual(k.starred.map((x) => x.id), ['e2', 'e1']);
    assert.deepEqual(k.others.map((x) => x.id).sort(), ['e3', 'sub'], 'a starred sound is not listed twice');
    assert.deepEqual(Object.keys(k.starred[0]).sort(), ROW_KEYS);

    // a search inside the kind looks for other words; the starred ones stay
    k = await (await fetch(`${r.url}kind?k=tap&q=click`)).json();
    assert.deepEqual(k.starred.map((x) => x.id), ['e2', 'e1']);
    assert.deepEqual(k.others.map((x) => x.id), ['e4']);

    // a kind typed by hand is stored as a safe name
    assert.equal((await post(`${r.url}star`, { id: 'e1', kind: 'UI Click', on: true })).status, 200);
    assert.deepEqual(houseOf(s.lib).sounds, [{ id: 'e2', kind: 'tap' }, { id: 'e1', kind: 'tap' }, { id: 'e1', kind: 'ui-click' }]);
    const kinds = await (await fetch(`${r.url}kinds`)).json();
    assert.deepEqual(kinds, [...KINDS, 'ui-click']);

    // move reorders within the kind only
    assert.equal((await post(`${r.url}move`, { id: 'e1', kind: 'tap', by: -1 })).status, 200);
    assert.deepEqual((await (await fetch(`${r.url}kind?k=tap`)).json()).starred.map((x) => x.id), ['e1', 'e2']);
    assert.equal((await post(`${r.url}move`, { id: 'e1', kind: 'tap', by: 3 })).status, 400);

    // a junk kind is never "every kind": unstar with it is refused and changes nothing
    const before = houseOf(s.lib);
    for (const kind of ['!!!', '  ']) {
      const junk = await post(`${r.url}star`, { id: 'e1', kind, on: false });
      assert.equal(junk.status, 400, kind);
      assert.equal((await junk.json()).error, 'that is not a usable kind name');
    }
    assert.equal((await post(`${r.url}move`, { id: 'e1', kind: '!!!', by: 1 })).status, 400);
    assert.equal((await fetch(`${r.url}kind?k=%21%21%21`)).status, 400);
    assert.deepEqual(houseOf(s.lib), before);

    // unstar takes out that kind only
    assert.equal((await post(`${r.url}star`, { id: 'e1', kind: 'ui-click', on: false })).status, 200);
    assert.deepEqual(houseOf(s.lib).sounds, [{ id: 'e1', kind: 'tap' }, { id: 'e2', kind: 'tap' }]);

    // a starred sound gone from the index comes back as a missing row, and can still be unstarred
    const smaller = { ...s.index, entries: s.index.entries.filter((e) => e.id !== 'e2') };
    fs.writeFileSync(path.join(s.lib, 'index.json'), JSON.stringify(smaller));
    k = await (await fetch(`${r.url}kind?k=tap`)).json();
    assert.deepEqual(k.starred.map((x) => [x.id, x.missing === true]), [['e1', false], ['e2', true]]);
    assert.equal((await fetch(`${r.url}sound/e2`)).status, 404);
    assert.equal((await post(`${r.url}star`, { id: 'e2', kind: 'tap', on: false })).status, 200);
    assert.deepEqual(houseOf(s.lib).sounds, [{ id: 'e1', kind: 'tap' }]);

    // sounds by id, with ranges
    const snd = await fetch(`${r.url}sound/e1`);
    assert.equal(snd.status, 200);
    assert.match(snd.headers.get('content-type'), /audio\/wav/);
    assert.deepEqual(Buffer.from(await snd.arrayBuffer()), fs.readFileSync(path.join(s.lib, 'inbox', 'kenney', 'tap1.wav')));
    const part = await fetch(`${r.url}sound/e1`, { headers: { range: 'bytes=0-99' } });
    assert.equal(part.status, 206);
    assert.equal((await part.arrayBuffer()).byteLength, 100);
    assert.equal((await fetch(`${r.url}sound/nope`)).status, 404);
    assert.equal((await fetch(`${r.url}elsewhere`)).status, 404);
  } finally {
    await r.close();
  }
});

test('old stars with no kind: their own tab, unstarred one pair at a time, and no new star without a kind', { skip, timeout: 120000 }, async () => {
  const s = setup();
  fs.writeFileSync(path.join(s.lib, 'house.json'), JSON.stringify({ version: 2, sounds: [{ id: 'e1', kind: null }, { id: 'e1', kind: 'tap' }, { id: 'e2', kind: null }] }));
  const r = await startHouse(s.ctx, { port: 0, idleMinutes: 5, log: () => {} });
  try {
    const html = await (await fetch(r.url)).text();
    assert.match(html, /role="tab"[^>]*>no kind yet</);
    assert.doesNotMatch(html, /<input[^>]*id="asbuild"[^>]*checked/, 'no max length: the switch starts off');
    assert.deepEqual(await (await fetch(`${r.url}kinds`)).json(), [...KINDS, null]);
    const k = await (await fetch(`${r.url}kind?k=`)).json();
    assert.equal(k.kind, null);
    assert.deepEqual(k.starred.map((x) => x.id), ['e1', 'e2']);
    assert.deepEqual(k.others, []);
    // unstarring the kind-less pair keeps the same sound under tap
    assert.equal((await post(`${r.url}star`, { id: 'e1', kind: null, on: false })).status, 200);
    assert.deepEqual(houseOf(s.lib).sounds, [{ id: 'e1', kind: 'tap' }, { id: 'e2', kind: null }]);
    const noKind = await post(`${r.url}star`, { id: 'e3', on: true });
    assert.equal(noKind.status, 400);
    assert.equal((await noKind.json()).error, 'a house sound needs a kind');
  } finally {
    await r.close();
  }
});

test('the house picker needs an index and stops when idle', { skip, timeout: 120000 }, async () => {
  const s = setup();
  fs.rmSync(path.join(s.lib, 'index.json'));
  await assert.rejects(startHouse(s.ctx, { port: 0, idleMinutes: 5, log: () => {} }), /no index yet: run yt audio sfx index first/);
  fs.writeFileSync(path.join(s.lib, 'index.json'), JSON.stringify(s.index));
  const r = await startHouse(s.ctx, { port: 0, idleMinutes: 0.002, log: () => {} });
  assert.equal((await fetch(r.url)).status, 200);
  await r.closed;
  await assert.rejects(fetch(r.url));
  await r.close();
});

function cli(args) {
  const dir = tmp();
  const out = path.join(dir, 'out');
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, paths: { output: out }, audio: { sfx: { library: path.join(dir, 'lib') } } }));
  return spawnSync('node', [AUDIO, 'sfx', 'house', ...args], { cwd: dir, encoding: 'utf8', timeout: 30000, env: { ...process.env, YT_PROJECT: '' } });
}

test('yt audio sfx house without an index says to index first; bad flags print the usage', () => {
  const r = cli([]);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /run yt audio sfx index first/);
  for (const args of [['--max-len', '0'], ['--fade', '-1', '--max-len', '1'], ['--fade', '0.1'], ['--max-len', '1', '--fade', '2'], ['--port', 'x'], ['extra']]) {
    const b = cli(args);
    assert.notEqual(b.status, 0, args.join(' '));
    assert.match(b.stderr, /--max-len|--fade|--port|usage: yt audio sfx house/, args.join(' '));
  }
});

test('a broken house.json still serves the page, with the message; the routes that read it answer 500', { skip, timeout: 120000 }, async () => {
  for (const bad of ['{"sounds": 5}', '{ nope']) {
    const s = setup();
    fs.writeFileSync(path.join(s.lib, 'house.json'), bad);
    const r = await startHouse(s.ctx, { port: 0, idleMinutes: 5, log: () => {} });
    try {
      const res = await fetch(r.url);
      assert.equal(res.status, 200);
      assert.match(res.headers.get('content-type'), /text\/html/);
      const html = await res.text();
      assert.match(html, /role="alert"[^>]*>[^<]*house\.json/);
      assert.equal((html.match(/role="tab"/g) ?? []).length, KINDS.length);
      for (const [m, u, b] of [['GET', 'kinds'], ['GET', 'kind?k=tap'], ['POST', 'star', { id: 'e1', kind: 'tap', on: true }], ['POST', 'move', { id: 'e1', kind: 'tap', by: 1 }]]) {
        const x = await fetch(`${r.url}${u}`, m === 'POST' ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) } : {});
        assert.equal(x.status, 500, u);
        assert.match((await x.json()).error, /house\.json/, u);
      }
      assert.equal(fs.readFileSync(path.join(s.lib, 'house.json'), 'utf8'), bad, 'left as it was');
    } finally {
      await r.close();
    }
  }
});

test('the page checks the licence record on a star and the index version at the start', { skip, timeout: 120000 }, async () => {
  const s = setup();
  s.index.entries[0].licence = '';
  s.index.entries[1] = { ...s.index.entries[1], source: 'freesound', licence: 'CC BY 4.0' };
  fs.writeFileSync(path.join(s.lib, 'index.json'), JSON.stringify(s.index));
  const r = await startHouse(s.ctx, { port: 0, idleMinutes: 5, log: () => {} });
  try {
    for (const [id, why] of [['e1', 'licence record incomplete'], ['e2', 'Freesound sound is not CC0']]) {
      const x = await post(`${r.url}star`, { id, kind: 'tap', on: true });
      assert.equal(x.status, 400, id);
      assert.match((await x.json()).error, new RegExp(`has an incomplete licence record \\(${why}\\); run yt audio sfx index again`));
    }
    assert.equal(fs.existsSync(path.join(s.lib, 'house.json')), false);
  } finally {
    await r.close();
  }
  fs.writeFileSync(path.join(s.lib, 'index.json'), JSON.stringify({ ...s.index, version: INDEX_VERSION - 1 }));
  await assert.rejects(startHouse(s.ctx, { port: 0, idleMinutes: 5, log: () => {} }), /the library index is from an older version; run yt audio sfx index again/);
});

test('"on" must be exactly true to star, and the switch text has no fade wording without --fade', { skip, timeout: 120000 }, async () => {
  const s = setup();
  const r = await startHouse(s.ctx, { port: 0, idleMinutes: 5, maxLen: 0.9, log: () => {} });
  try {
    for (const on of ['false', 'true', 1, 'yes']) await post(`${r.url}star`, { id: 'e1', kind: 'tap', on });
    assert.equal(fs.existsSync(path.join(s.lib, 'house.json')), false, 'nothing starred');
    const html = await (await fetch(r.url)).text();
    assert.match(html, /<small>cut at 0\.9 s<\/small>/);
    assert.ok(!/fading/.test(html));
    assert.match(housePage({ kinds: KINDS, perKind: 16, maxLen: 0.9, fade: 0.1 }), /cut at 0\.9 s, fading over the last 0\.1 s/);
    assert.match(html, /qs=Object\.create\(null\)/);
  } finally {
    await r.close();
  }
});
