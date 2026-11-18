import { describe, it, expect } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addUnits, readUsed, ledgerDir, projectId } from '../../../tools/youtube/lib/quota.mjs';
import { ledgerAdd, ledgerUsed, ledgerDirFor, projectName } from '../../src/yt/ledger.js';

const NOW = new Date('2026-11-16T12:00:00Z');
const tmp = () => join(mkdtempSync(join(tmpdir(), 'scout-ledger-')), 'quota');

describe('the scout ledger is the yt youtube ledger', () => {
  it('names a project the same way', () => {
    for (const item of [{ service: 'youtube-api-key', account: 'agentdevlog' }, { service: 'a/b c', account: '../x' }]) {
      expect(projectName(item)).toBe(projectId(item));
    }
  });

  it('puts the project folder under the cache root', () => {
    const root = tmp();
    expect(ledgerDirFor({ service: 'youtube-api-key', account: 'story' }, root)).toBe(join(root, 'youtube-api-key.story'));
    expect(ledgerDir('p', '/h')).toBe(join('/h', 'Library', 'Caches', 'yt', 'youtube', 'quota', 'p'));
  });

  it('one total from both writers', () => {
    const dir = join(tmp(), 'p');
    ledgerAdd(dir, 'search', 100, NOW);
    expect(addUnits(dir, 'videos.update', 50, NOW)).toBe(150);
    expect(ledgerUsed(dir, NOW)).toBe(150);
    expect(readUsed(dir, NOW)).toBe(150);
    expect(ledgerUsed(dir, new Date('2026-11-17T12:00:00Z'))).toBe(0);
  });

  it('skips a broken line', async () => {
    const { writeFileSync, mkdirSync } = await import('node:fs');
    const dir = join(tmp(), 'p');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, '2026-11-16.jsonl'), 'junk\n{"units":7}\n');
    expect(ledgerUsed(dir, NOW)).toBe(7);
  });
});
