import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { freshDb } from '../helpers.js';

vi.mock('../../src/collect.js', () => ({ collectAll: vi.fn(async () => []) }));
vi.mock('../../src/session/pack.js', () => ({ buildPack: vi.fn(() => '# pack\n') }));
import { collectAll } from '../../src/collect.js';
import { runScout } from '../../src/session/scout.js';

const NOW = new Date('2026-11-06T12:00:00Z');
let dir: string;

beforeEach(() => {
  freshDb();
  vi.mocked(collectAll).mockClear();
  dir = mkdtempSync(join(tmpdir(), 'scout-'));
  vi.stubEnv('DATA_DIR', dir);
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

describe('runScout', () => {
  it('collects, writes data/pack.md and returns the pack', async () => {
    expect(await runScout(NOW)).toBe('# pack\n');
    expect(collectAll).toHaveBeenCalledWith(NOW);
    expect(readFileSync(join(dir, 'pack.md'), 'utf8')).toBe('# pack\n');
  });

  it('skips collection when asked', async () => {
    await runScout(NOW, false);
    expect(collectAll).not.toHaveBeenCalled();
  });
});
