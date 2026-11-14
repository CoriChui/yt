// The shared token server of the local sound pages: path handling, the token, the root redirect, the idle stop, the error answer.
import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';

import { SOUND_TYPES, json, notFound, readBody, segmentsOf, send, startTokenServer } from '../lib/sfx-server.mjs';

const rawGet = (port, p) =>
  new Promise((resolve, reject) => {
    http
      .get({ host: '127.0.0.1', port, path: p }, (res) => {
        res.resume();
        resolve({ status: res.statusCode, location: res.headers.location });
      })
      .on('error', reject);
  });

test('segmentsOf: decoded segments after the token, null for a bad path', () => {
  assert.deepEqual(segmentsOf('/tok/', 'tok'), ['']);
  assert.deepEqual(segmentsOf('/tok', 'tok'), []);
  assert.deepEqual(segmentsOf('/tok/sound/a%20b?x=1', 'tok'), ['sound', 'a b']);
  for (const bad of ['/', '/other/', '/tok/a%2Fb', '/tok/a/../b', '/tok/..', '/tok/.', '/tok/%2e%2e', '/tok/a%00', '/tok/a%5Cb', '/tok/a\\b', '/tok/%E0%A4%A']) {
    assert.equal(segmentsOf(bad, 'tok'), null, bad);
  }
});

test('the exports: sound types and the small answer helpers', () => {
  assert.equal(SOUND_TYPES['.wav'], 'audio/wav');
  assert.equal(typeof send, 'function');
  assert.equal(typeof json, 'function');
  assert.equal(typeof notFound, 'function');
  assert.equal(typeof readBody, 'function');
});

test('startTokenServer: 127.0.0.1, 404 without the token, the root redirect, the handler gets segments and query', async () => {
  const seen = [];
  const r = await startTokenServer({
    idleMinutes: 5,
    handle: async (req, res, segs, query) => {
      seen.push([segs, query.get('q')]);
      json(res, 200, { ok: true });
    },
  });
  try {
    assert.match(r.url, /^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{32}\/$/);
    assert.equal(r.token.length, 32);
    assert.equal((await rawGet(r.port, '/')).status, 404);
    assert.equal((await rawGet(r.port, '/nottoken/')).status, 404);
    assert.equal((await rawGet(r.port, `/${r.token}/a/..`)).status, 404);
    const root = await rawGet(r.port, `/${r.token}`);
    assert.equal(root.status, 302);
    assert.equal(root.location, `/${r.token}/`);
    assert.equal((await fetch(`${r.url}x/y?q=hi`)).status, 200);
    assert.deepEqual(seen, [[['x', 'y'], 'hi']]);
  } finally {
    await r.close();
  }
});

test('startTokenServer: a handler that throws "too big" answers 413, any other throw 400', async () => {
  const r = await startTokenServer({
    idleMinutes: 5,
    handle: async (req, res, segs) => {
      throw new Error(segs[0] === 'big' ? 'too big' : 'nope');
    },
  });
  try {
    assert.equal((await fetch(`${r.url}big`)).status, 413);
    const bad = await fetch(`${r.url}other`);
    assert.equal(bad.status, 400);
    assert.deepEqual(await bad.json(), { error: 'nope' });
  } finally {
    await r.close();
  }
});

test('startTokenServer: a TypeError or a system error is the server\'s fault (500), and a handler that throws before it returns a promise is caught too', async () => {
  const r = await startTokenServer({
    idleMinutes: 5,
    handle: (req, res, segs) => {
      if (segs[0] === 'sync') throw new TypeError('broken');
      if (segs[0] === 'fs') return Promise.reject(Object.assign(new Error('ENOENT: no such file'), { code: 'ENOENT' }));
      return Promise.resolve(json(res, 200, { ok: true }));
    },
  });
  try {
    const sync = await fetch(`${r.url}sync`);
    assert.equal(sync.status, 500);
    assert.deepEqual(await sync.json(), { error: 'broken' });
    assert.equal((await fetch(`${r.url}fs`)).status, 500);
    assert.equal((await fetch(`${r.url}fine`)).status, 200, 'still running');
  } finally {
    await r.close();
  }
});

test('startTokenServer: stops after the idle time and resolves closed', async () => {
  const r = await startTokenServer({ idleMinutes: 0.0005, handle: async (req, res) => notFound(res) });
  await Promise.race([r.closed, new Promise((_, rej) => setTimeout(() => rej(new Error('did not stop')), 3000))]);
  await assert.rejects(rawGet(r.port, `/${r.token}/`));
});
