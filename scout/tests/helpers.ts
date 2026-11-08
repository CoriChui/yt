import { vi } from 'vitest';
import { openDb, setDbForTests, type Db } from '../src/db.js';

export function freshDb(): Db {
  const db = openDb(':memory:');
  setDbForTests(db);
  return db;
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

export function stubFetch(...responses: Array<Response | (() => Response)>) {
  const fn = vi.fn(async () => {
    const next = responses.shift();
    if (!next) throw new Error('unexpected fetch');
    return typeof next === 'function' ? next() : next;
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}
