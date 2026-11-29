import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const ROOT = resolve(__dirname, '..');

describe('the channel banner', () => {
  it('goes to stderr, so stdout stays clean for JSON and the pack', () => {
    const data = mkdtempSync(join(tmpdir(), 'scout-banner-'));
    try {
      const real = join(ROOT, 'data', 'story');
      const hadReal = existsSync(real);
      const r = spawnSync('npx', ['tsx', 'src/index.ts', '--channel', 'story', '--pack'], {
        cwd: ROOT,
        encoding: 'utf8',
        env: { ...process.env, DATA_DIR: data, SCOUT_DATA_ROOT: data, SCOUT_KEYCHAIN: 'off' },
      });
      expect(r.stderr).toContain('scout: channel story');
      expect(r.stdout).not.toContain('scout: channel');
      expect(r.stdout.startsWith('# Scout pack')).toBe(true);
      // DATA_DIR is dropped for a non-default channel, so only SCOUT_DATA_ROOT keeps this run out of the real scout/data.
      if (!hadReal) expect(existsSync(real)).toBe(false);
    } finally {
      rmSync(data, { recursive: true, force: true });
    }
    // a whole pack in a child process: past 5 s once the pack read charts, themes and the network
  }, 30_000);
});
