import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { freshDb, jsonResponse, stubFetch } from '../helpers.js';
import type { Db } from '../../src/db.js';
import { collectSuggestions, newSuggestions, parseSuggest, suggestFor } from '../../src/hooks/suggest.js';
import { resolveRef } from '../../src/session/evidence.js';

const T0 = new Date('2026-11-01T06:00:00Z');
const DAY = 86400_000;
const at = (days: number) => new Date(T0.getTime() + days * DAY);
const reply = (q: string, s: string[]) => jsonResponse([q, s, [], {}]);
let db: Db;

beforeEach(() => {
  db = freshDb();
});
afterEach(() => vi.unstubAllGlobals());

describe('parseSuggest', () => {
  it('reads the suggestion list', () => {
    expect(parseSuggest(['ai builds', ['ai builds game', 'ai builds pc'], [], {}])).toEqual(['ai builds game', 'ai builds pc']);
  });
  it('returns [] for anything else', () => {
    expect(parseSuggest('<html>')).toEqual([]);
    expect(parseSuggest(null)).toEqual([]);
    expect(parseSuggest(['q', [1, 2]])).toEqual([]);
  });
});

describe('collectSuggestions', () => {
  it('marks nothing new on the first fetch of a query', async () => {
    stubFetch(reply('q', ['a', 'b']));
    await collectSuggestions(T0, ['q'], 0);
    expect(newSuggestions(T0)).toEqual([]);
  });

  it('marks a suggestion new when it appears later', async () => {
    stubFetch(reply('q', ['a']), reply('q', ['a', 'b']));
    await collectSuggestions(T0, ['q'], 0);
    await collectSuggestions(at(1), ['q'], 0);
    expect(newSuggestions(at(1))).toEqual([{ query: 'q', suggestion: 'b', firstSeen: at(1).toISOString() }]);
  });

  it('drops new suggestions older than 7 days', async () => {
    stubFetch(reply('q', ['a']), reply('q', ['a', 'b']));
    await collectSuggestions(T0, ['q'], 0);
    await collectSuggestions(at(1), ['q'], 0);
    expect(newSuggestions(at(9))).toEqual([]);
  });

  it('skips a query that answers 429 or HTML', async () => {
    stubFetch(new Response('<html>', { status: 429 }), reply('q2', ['x']));
    await expect(collectSuggestions(T0, ['q1', 'q2'], 0)).resolves.toBe(1);
    const rows = db.prepare('SELECT query, suggestion FROM suggestions').all();
    expect(rows).toEqual([{ query: 'q2', suggestion: 'x' }]);
  });

  it('fails when every query got no answer', async () => {
    stubFetch(new Response('<html>', { status: 429 }), new Response('<html>', { status: 429 }));
    await expect(collectSuggestions(T0, ['q1', 'q2'], 0)).rejects.toThrow('no suggestions for any query');
  });

  it('keeps first_seen when a suggestion repeats', async () => {
    stubFetch(reply('q', ['a']), reply('q', ['a']));
    await collectSuggestions(T0, ['q'], 0);
    await collectSuggestions(at(2), ['q'], 0);
    expect(db.prepare('SELECT first_seen, last_seen FROM suggestions').get()).toEqual({
      first_seen: T0.toISOString(), last_seen: at(2).toISOString(),
    });
  });
});

describe('suggestFor', () => {
  it('stores a topic check so its suggestions resolve as q: refs, without marking them new', async () => {
    stubFetch(reply('ai horror game', ['ai horror game', 'ai horror game mimic']));
    expect(await suggestFor('ai horror game', T0)).toEqual(['ai horror game', 'ai horror game mimic']);
    expect(resolveRef('q:ai horror game mimic', T0)).toMatchObject({ kind: 'search', label: 'search: ai horror game mimic' });
    expect(newSuggestions(at(1))).toEqual([]);
  });

  it('marks a suggestion new when a later check of the same topic finds it', async () => {
    stubFetch(reply('t', ['a']), reply('t', ['a', 'b']));
    await suggestFor('t', T0);
    await suggestFor('t', at(2));
    expect(newSuggestions(at(2)).map((s) => s.suggestion)).toEqual(['b']);
    expect(db.prepare(`SELECT first_seen FROM suggestions WHERE suggestion = 'a'`).get()).toEqual({ first_seen: T0.toISOString() });
  });

  it('stores nothing when the endpoint gives nothing', async () => {
    stubFetch(jsonResponse('<html>'));
    expect(await suggestFor('t', T0)).toEqual([]);
    expect(db.prepare('SELECT COUNT(*) n FROM suggestions').get()).toEqual({ n: 0 });
  });
});
