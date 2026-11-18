import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const BIN = resolve(__dirname, '..', 'bin', 'scout');

describe('bin/scout', () => {
  it('runs the scout recipes from any folder', () => {
    const elsewhere = mkdtempSync(join(tmpdir(), 'scout-cwd-'));
    try {
      const r = spawnSync(BIN, ['--summary'], { cwd: elsewhere, encoding: 'utf8', env: { ...process.env, SCOUT_KEYCHAIN: 'off' } });
      expect(r.status).toBe(0);
      for (const recipe of ['scout', 'find-outliers', 'add-pitches', 'verdict', 'suggest', 'made', 'shipped', 'video-detail']) {
        expect(r.stdout.split(/\s+/)).toContain(recipe);
      }
    } finally {
      rmSync(elsewhere, { recursive: true, force: true });
    }
  });

  it('works through a symlink, the way a dispatcher on PATH would reach it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'scout-link-'));
    try {
      spawnSync('ln', ['-s', BIN, join(dir, 'scout')]);
      const r = spawnSync(join(dir, 'scout'), ['--summary'], { cwd: dir, encoding: 'utf8', env: { ...process.env, SCOUT_KEYCHAIN: 'off' } });
      expect(r.status).toBe(0);
      expect(r.stdout).toContain('find-outliers');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
