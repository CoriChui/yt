import { describe, it, expect, beforeEach } from 'vitest';
import { freshDb } from '../helpers.js';
import { findPitchByPrefix, insertPitch, queryPitches } from '../../src/pitch/store.js';
import type { Pitch } from '../../src/pitch/types.js';

const base = (id: string): Pitch => ({
  id, createdAt: '2026-11-06T00:00:00.000Z', title: `T ${id}`, build: 'b', whyNow: 'w', axes: ['trendy'],
  evidence: [], effortDays: 3, trendLifeDays: 5, strength: 1, status: 'candidate', risingAgain: false,
});

beforeEach(() => {
  freshDb();
});

describe('store', () => {
  it('round-trips short, promote, scores and rank', () => {
    insertPitch({
      ...base('aaaaaaaa-1'), status: 'graded', scores: { entertaining: 4, useful: 3, trendy: 5 }, rank: 12,
      risk: 'r', short: 's', promote: ['itch.io'],
    });
    const p = queryPitches('1=1')[0];
    expect(p.scores).toEqual({ entertaining: 4, useful: 3, trendy: 5 });
    expect(p.rank).toBe(12);
    expect(p.risk).toBe('r');
    expect(p.short).toBe('s');
    expect(p.promote).toEqual(['itch.io']);
  });

  it('finds a pitch by an 8+ character prefix', () => {
    insertPitch(base('12345678-abcd'));
    expect(findPitchByPrefix('12345678').id).toBe('12345678-abcd');
  });

  it('rejects a prefix shorter than 8', () => {
    insertPitch(base('12345678-abcd'));
    expect(() => findPitchByPrefix('1234567')).toThrow('id prefix needs at least 8 characters');
  });

  it('rejects an unknown prefix', () => {
    expect(() => findPitchByPrefix('ffffffff')).toThrow('no pitch with id ffffffff');
  });

  it('rejects an ambiguous prefix', () => {
    insertPitch(base('12345678-aaaa'));
    insertPitch(base('12345678-bbbb'));
    expect(() => findPitchByPrefix('12345678')).toThrow('id 12345678 matches several pitches');
  });
});
