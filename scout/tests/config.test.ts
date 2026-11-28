import { describe, it, expect } from 'vitest';
import { vi } from 'vitest';
import { readConfig, loadSources, loadChannels, OPTIONAL_COLLECTORS, loadOAuthClient, needOAuthClient, type Config } from '../src/config.js';
import { resetEnvWarnings } from '../src/secrets.js';

describe('readConfig', () => {
  it('takes TZ_SCOUT when set', () => {
    expect(readConfig({ TZ_SCOUT: 'Etc/GMT-5' }, [], 'Etc/GMT+3').tz).toBe('Etc/GMT-5');
    expect(readConfig({}, [], 'UTC').holidayCountry).toBe('');
    expect(readConfig({ EVENTS_HOLIDAY_COUNTRY: ' xx ' }, [], 'UTC').holidayCountry).toBe('XX');
  });

  it('defaults to the machine zone, else UTC, never a zone written in the code', () => {
    expect(readConfig({}, [], 'Etc/GMT+3').tz).toBe('Etc/GMT+3');
    expect(readConfig({}, [], '').tz).toBe('UTC');
  });

  it('uses the spec defaults when env is empty', () => {
    const c = readConfig({});
    expect(c.ytDailyBudget).toBe(10000);
    expect(c.digestMinRank).toBe(9);
    expect(c.dryRun).toBe(true);
  });

  it('is not dry-run when a token is set and no --dry-run flag', () => {
    expect(readConfig({ TELEGRAM_BOT_TOKEN: 'x' }, []).dryRun).toBe(false);
    expect(readConfig({ TELEGRAM_BOT_TOKEN: 'x' }, ['--dry-run']).dryRun).toBe(true);
  });
});

describe('yaml config', () => {
  it('loads sources lists from a file', () => {
    const s = loadSources('tests/fixtures/sources.yaml');
    expect(s.discoveryQueries).toEqual(['ai builds a game']);
    expect(s.subreddits).toEqual(['gamedev']);
    expect(s.feeds[0]).toEqual({ name: 'Lab', url: 'https://example.com/rss', tier: 'top' });
    expect(s.hnMinPoints).toBe(100);
  });

  it('loadSources reads sweepQueries, and [] when the key is absent', () => {
    expect(loadSources('tests/fixtures/sources.yaml').sweepQueries).toEqual([]);
    expect(loadSources('tests/fixtures/sources-sweep.yaml').sweepQueries).toEqual(['i made a game in', 'for 24 hours']);
  });

  it('loadSources reads collectorsOff, [] when absent, and refuses a name it does not know', () => {
    expect(loadSources('tests/fixtures/sources.yaml').collectorsOff).toEqual([]);
    expect(loadSources('tests/fixtures/sources-off.yaml').collectorsOff).toEqual(['hn', 'github']);
    expect(() => loadSources('tests/fixtures/sources-off-bad.yaml')).toThrow(/collectorsOff: "hackernews" is not a collector that can be turned off/);
  });

  it('loadSources fills the trends defaults and reads overrides', () => {
    const d = loadSources('tests/fixtures/sources.yaml').trends!;
    expect(d.charts).toEqual({ regions: ['US', 'GB'], categories: [0, 20, 28, 24, 1], minRatio: 3, maxBaselines: 60, everyHours: 12 });
    expect(d.network).toEqual({ cap: 300, quietDays: 60, checkEveryHours: 24, minRatio: 3 });
    expect(d.signalSearches).toEqual({ max: 5, live: 10, days: 7 });
    const t = loadSources('tests/fixtures/sources-trends.yaml').trends!;
    expect(t.charts).toMatchObject({ regions: ['DE', 'FR'], categories: [0, 10], minRatio: 4, maxBaselines: 60 });
    expect(t.network.cap).toBe(50);
    expect(t.network.quietDays).toBe(60);
    expect(t.signalSearches.max).toBe(0);
  });

  it('agent-devlog spells out the defaults, so the file and the code agree', () => {
    expect(loadSources('../channels/agent-devlog/scout/sources.yaml').trends).toEqual(loadSources('tests/fixtures/sources.yaml').trends);
  });

  it('charts and network can be turned off per channel', () => {
    expect(OPTIONAL_COLLECTORS).toEqual(expect.arrayContaining(['charts', 'network']));
  });

  it('the story channel turns off the tech and game collectors, and both turn off reddit', () => {
    const off = loadSources('../channels/story/scout/sources.yaml').collectorsOff;
    expect(off).toEqual(expect.arrayContaining(['hn', 'github', 'releases', 'huggingface', 'games']));
    expect(loadSources('../channels/agent-devlog/scout/sources.yaml').collectorsOff).toEqual(['reddit']);
  });

  it('agent-devlog sweep searches are broad', () => {
    const q = loadSources('../channels/agent-devlog/scout/sources.yaml').sweepQueries;
    expect(q.length).toBeGreaterThanOrEqual(25);
    const ai = q.filter((x) => /\b(ai|agents?)\b/i.test(x));
    expect(ai.length).toBeLessThan(q.length / 3);
  });

  it('loads channels and tolerates an empty list', () => {
    expect(loadChannels('tests/fixtures/channels.yaml')).toEqual([{ id: 'UC1', label: 'One', tags: ['ai'] }]);
    expect(loadChannels('tests/fixtures/channels-empty.yaml')).toEqual([]);
  });
});

describe('OAuth client from the Keychain', () => {
  const blank = (env = {}): Config => readConfig(env, [], 'UTC');
  const item = JSON.stringify({ installed: { client_id: 'kc-id', client_secret: 'kc-secret' } });

  it('keeps the env values and never reads the Keychain when both are set', () => {
    const read = vi.fn(() => item);
    const c = blank({ GOOGLE_OAUTH_CLIENT_ID: 'env-id', GOOGLE_OAUTH_CLIENT_SECRET: 'env-secret' });
    expect(loadOAuthClient(c, read)).toBe(true);
    expect([c.googleClientId, c.googleClientSecret]).toEqual(['env-id', 'env-secret']);
    expect(read).not.toHaveBeenCalled();
  });

  it('falls back to the Keychain item when the env has no client', () => {
    const c = blank();
    expect(loadOAuthClient(c, () => item)).toBe(true);
    expect([c.googleClientId, c.googleClientSecret]).toEqual(['kc-id', 'kc-secret']);
  });

  it('does not warn about the env when a second call finds the values it took from the Keychain', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    resetEnvWarnings();
    const c = blank();
    expect(loadOAuthClient(c, () => item)).toBe(true);
    expect(loadOAuthClient(c, () => item)).toBe(true);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('fails with a message that names the Keychain item, and not the value', () => {
    const missing = () => {
      throw new Error('not found');
    };
    expect(() => needOAuthClient(blank(), missing)).toThrow(/youtube-oauth-client.*agentdevlog/);
    expect(() => needOAuthClient(blank(), () => 'not json kc-secret')).toThrow('youtube-oauth-client');
  });
});
