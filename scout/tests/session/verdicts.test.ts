import { describe, it, expect, beforeEach } from 'vitest';
import { freshDb } from '../helpers.js';
import { insertPitch } from '../../src/pitch/store.js';
import { addVerdict, latestVerdicts, undoVerdict, verdictUndoHint } from '../../src/session/verdicts.js';
import { getDb } from '../../src/db.js';
import type { Pitch } from '../../src/pitch/types.js';

const NOW = new Date('2026-11-06T12:00:00Z');
const p = (id: string): Pitch => ({
  id, createdAt: NOW.toISOString(), title: 't', build: 'b', whyNow: 'w', axes: ['trendy'], evidence: [],
  effortDays: 1, trendLifeDays: 1, strength: 1, status: 'graded', risingAgain: false,
});

beforeEach(() => {
  freshDb();
  insertPitch(p('aaaaaaaa-1111'));
  insertPitch(p('cccccccc-3333'));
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

  const at = (s: number) => new Date(NOW.getTime() + s * 1000);
  const rows = () => (getDb().prepare('SELECT COUNT(*) AS n FROM verdicts').get() as { n: number }).n;

  it('undo voids the newest verdict, so the one before counts again', () => {
    addVerdict('aaaaaaaa', 'liked', 'fun', at(0));
    addVerdict('aaaaaaaa', 'taken', 'go', at(1));
    const u = undoVerdict('aaaaaaaa', at(2));
    expect(u.voided).toEqual({ verdict: 'taken', reason: 'go', at: at(1).toISOString() });
    expect(latestVerdicts().get('aaaaaaaa-1111')?.verdict).toBe('liked');
  });

  it('two undos void two verdicts; then the pitch has none', () => {
    addVerdict('aaaaaaaa', 'liked', '', at(0));
    addVerdict('aaaaaaaa', 'skipped', '', at(1));
    undoVerdict('aaaaaaaa', at(2));
    undoVerdict('aaaaaaaa', at(3));
    expect(latestVerdicts().has('aaaaaaaa-1111')).toBe(false);
  });

  it('undo with nothing to undo throws and writes nothing', () => {
    addVerdict('cccccccc', 'liked', '', at(0));
    const before = rows();
    expect(() => undoVerdict('aaaaaaaa', at(1))).toThrow('no verdict to undo');
    expect(rows()).toBe(before);
  });

  it("undo never touches another pitch's verdict", () => {
    addVerdict('cccccccc', 'taken', 'mine', at(0));
    addVerdict('aaaaaaaa', 'liked', '', at(1));
    undoVerdict('aaaaaaaa', at(2));
    expect(latestVerdicts().get('cccccccc-3333')?.verdict).toBe('taken');
  });

  it('every verdict names its undo command', () => {
    expect(verdictUndoHint('aaaaaaaa-1111')).toBe('undo: yt scout verdict-undo aaaaaaaa');
  });
});
