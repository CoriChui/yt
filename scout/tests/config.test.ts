import { describe, it, expect } from 'vitest';
import { readConfig, loadSources, loadChannels } from '../src/config.js';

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
    expect(c.ytDailyBudget).toBe(5000);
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

  it('loads channels and tolerates an empty list', () => {
    expect(loadChannels('tests/fixtures/channels.yaml')).toEqual([{ id: 'UC1', label: 'One', tags: ['ai'] }]);
    expect(loadChannels('tests/fixtures/channels-empty.yaml')).toEqual([]);
  });
});
