import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const ROOT = resolve(__dirname, '..');

describe('the channel banner', () => {
  it('goes to stderr, so stdout stays clean for JSON and the pack', () => {
    const data = mkdtempSync(join(tmpdir(), 'scout-banner-'));
    try {
      const r = spawnSync('npx', ['tsx', 'src/index.ts', '--channel', 'story', '--pack'], {
        cwd: ROOT,
        encoding: 'utf8',
        env: { ...process.env, DATA_DIR: data },
      });
      expect(r.stderr).toContain('scout: channel story');
      expect(r.stdout).not.toContain('scout: channel');
      expect(r.stdout.startsWith('# Scout pack')).toBe(true);
    } finally {
      rmSync(data, { recursive: true, force: true });
    }
  });
});
