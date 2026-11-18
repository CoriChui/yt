import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { freshDb, jsonResponse, stubFetch } from '../helpers.js';
import { config } from '../../src/config.js';
import { loadIdeaConfig } from '../../src/idea/config.js';
import { ideaTerms } from '../../src/idea/signals.js';
import { collectEvents, loadEvents, matchEvents, upcomingEvents, eventsLine } from '../../src/events/events.js';

const FIX = join(import.meta.dirname, '..', 'fixtures');
const NOW = new Date('2026-11-17T12:00:00Z');
const cfg = loadIdeaConfig();
let dir = '';
beforeEach(() => { freshDb(); Object.assign(config, { tz: 'UTC', holidayCountry: '' }); });
afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); dir = ''; });

const write = (text: string) => { dir = mkdtempSync(join(tmpdir(), 'ev-')); const f = join(dir, 'events.yaml'); writeFileSync(f, text); return f; };

describe('loadEvents', () => {
  it('reads the yaml list', () => {
    const e = loadEvents(join(FIX, 'events.yaml'));
    expect(e.events).toHaveLength(4);
    expect(e.events[0]).toMatchObject({ name: 'Big Game Launch', date: '2026-11-19', kind: 'game', topics: ['bigtitle', 'open world'] });
  });
  it('refuses an event without a source', () => {
    expect(() => loadEvents(write('events:\n  - { name: A, date: "2026-12-01", kind: ai, topics: [] }\n'))).toThrow(/source/);
  });
  it('refuses a date that is not a real day', () => {
    expect(() => loadEvents(write('events:\n  - { name: A, date: "2026-02-31", kind: ai, topics: [], source: "https://x.test" }\n'))).toThrow(/date/);
  });
  it('refuses an unknown kind', () => {
    expect(() => loadEvents(write('events:\n  - { name: A, date: "2026-12-01", kind: party, topics: [], source: "https://x.test" }\n'))).toThrow(/kind/);
  });
  it('the shipped file loads, every event has a source, and no country is named', () => {
    const file = join(import.meta.dirname, '..', '..', '..', 'channels', 'agent-devlog', 'scout', 'events.yaml');
    const e = loadEvents(file);
    expect(e.events.length).toBeGreaterThanOrEqual(3);
    expect(e.holidayCountry).toBe('');
  });
});

describe('upcomingEvents', () => {
  const events = loadEvents(join(FIX, 'events.yaml')).events;
  it('keeps events inside the window, soonest first, with days until', () => {
    const u = upcomingEvents(events, [], NOW, 60);
    expect(u.map((x) => [x.name, x.daysUntil])).toEqual([['Big Game Launch', 2], ['AI Summit', 14]]);
  });
  it('merges feed holidays and sorts them in', () => {
    const hol = [{ name: 'Christmas Day', date: '2026-12-25', kind: 'holiday' as const, topics: [], source: 'https://date.nager.at' }];
    expect(upcomingEvents(events, hol, NOW, 60).map((x) => x.name)).toEqual(['Big Game Launch', 'AI Summit', 'Christmas Day']);
  });
  it('counts an event today as 0 days', () => {
    expect(upcomingEvents(events, [], new Date('2026-11-19T08:00:00Z'), 60)[0].daysUntil).toBe(0);
  });
});

describe('matchEvents', () => {
  const up = upcomingEvents(loadEvents(join(FIX, 'events.yaml')).events, [], NOW, 60);
  it('matches an idea that carries a topic word', () => {
    const m = matchEvents(ideaTerms('An agent plays bigtitle blind', cfg), up, cfg);
    expect(m.map((x) => x.name)).toEqual(['Big Game Launch']);
    expect(m[0].id).toBe('event:2026-11-19:big-game-launch');
  });
  it('matches a multi-word topic only when every word is there', () => {
    expect(matchEvents(ideaTerms('open sandbox', cfg), up, cfg)).toEqual([]);
    expect(matchEvents(ideaTerms('an open world from scratch', cfg), up, cfg)).toHaveLength(1);
  });
  it('does not match unrelated ideas', () => {
    expect(matchEvents(ideaTerms('rust timer', cfg), up, cfg)).toEqual([]);
  });
});

describe('collectEvents', () => {
  const holidays = JSON.parse(readFileSync(join(FIX, 'holidays.json'), 'utf8'));
  it('makes no call when no country is set', async () => {
    const f = stubFetch();
    await collectEvents(NOW);
    expect(f).not.toHaveBeenCalled();
  });
  it('fetches this year and next when the window crosses, keeps only global public holidays in the window', async () => {
    config.holidayCountry = 'XX';
    const f = stubFetch(jsonResponse(holidays), jsonResponse([]));
    const got = await collectEvents(NOW);
    expect(f.mock.calls.map((c) => (c as unknown as [string])[0])).toEqual([
      'https://date.nager.at/api/v3/PublicHolidays/2026/XX',
      'https://date.nager.at/api/v3/PublicHolidays/2027/XX',
    ]);
    expect(got.map((h) => h.name)).toEqual(['Christmas Day']);
    expect(got[0]).toMatchObject({ date: '2026-12-25', kind: 'holiday' });
  });
  it('throws when the feed fails so the run is recorded as failed', async () => {
    config.holidayCountry = 'XX';
    stubFetch(new Response('no', { status: 500 }), new Response('no', { status: 500 }));
    await expect(collectEvents(NOW)).rejects.toThrow(/holidays/i);
  });
  it('stored holidays reach upcoming and the header line', async () => {
    config.holidayCountry = 'XX';
    stubFetch(jsonResponse(holidays), jsonResponse([]));
    await collectEvents(NOW);
    const line = eventsLine(NOW, join(FIX, 'events.yaml'));
    expect(line).toBe('Upcoming (60 days): Big Game Launch in 2d, AI Summit in 14d, Christmas Day in 38d');
  });
});

describe('eventsLine', () => {
  it('says none when nothing is in the window', () => {
    expect(eventsLine(new Date('2030-01-01T00:00:00Z'), join(FIX, 'events.yaml'))).toBe('Upcoming (60 days): none');
  });
  it('caps the list at 6 events', () => {
    const lines = Array.from({ length: 8 }, (_, i) => `  - { name: E${i}, date: "2026-12-0${i + 1}", kind: ai, topics: [], source: "https://x.test" }`).join('\n');
    const f = write(`events:\n${lines}\n`);
    expect(eventsLine(NOW, f).match(/ in \d+d/g)).toHaveLength(6);
  });
});
