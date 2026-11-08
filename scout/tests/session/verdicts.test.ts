import { describe, it, expect, beforeEach } from 'vitest';
import { freshDb } from '../helpers.js';
import { insertPitch } from '../../src/pitch/store.js';
import { addVerdict, latestVerdicts } from '../../src/session/verdicts.js';
import type { Pitch } from '../../src/pitch/types.js';

const NOW = new Date('2026-11-06T12:00:00Z');
const p = (id: string): Pitch => ({
  id, createdAt: NOW.toISOString(), title: 't', build: 'b', whyNow: 'w', axes: ['trendy'], evidence: [],
  effortDays: 1, trendLifeDays: 1, strength: 1, status: 'graded', risingAgain: false,
});

beforeEach(() => {
  freshDb();
  insertPitch(p('aaaaaaaa-1111'));
});

describe('verdicts', () => {
  it('keeps the latest verdict per pitch', () => {
    addVerdict('aaaaaaaa', 'liked', 'fun', NOW);
    addVerdict('aaaaaaaa', 'skipped', 'too long', new Date(NOW.getTime() + 1000));
    expect(latestVerdicts().get('aaaaaaaa-1111')).toEqual({ verdict: 'skipped', reason: 'too long', at: new Date(NOW.getTime() + 1000).toISOString() });
  });

  it('rejects an unknown verdict word', () => {
    expect(() => addVerdict('aaaaaaaa', 'love', '', NOW)).toThrow('verdict must be taken, skipped or liked');
  });

  it('rejects an unknown pitch prefix', () => {
    expect(() => addVerdict('bbbbbbbb', 'liked', '', NOW)).toThrow('no pitch with id bbbbbbbb');
  });
});
