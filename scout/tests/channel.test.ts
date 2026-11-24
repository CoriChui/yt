import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { applyChannel, resolveChannel, setActiveChannel, keychainNames } from '../src/channel.js';
import { loadSources, loadChannels, readConfig } from '../src/config.js';
import { loadIdeaConfig } from '../src/idea/config.js';
import { loadEvents } from '../src/events/events.js';
import { keychainStore } from '../src/yt/oauth.js';

const REAL_ROOT = resolve(__dirname, '..');

let root: string; // a fake scout folder; its parent holds channels/
const cfg = (id: string, scout?: { service: string; account: string }) => {
  mkdirSync(join(root, '..', 'channels', id), { recursive: true });
  writeFileSync(join(root, '..', 'channels', id, 'config.json'), JSON.stringify({ channel: { name: id, keychain: scout ? { scout } : {} } }));
};

beforeEach(() => {
  const top = mkdtempSync(join(tmpdir(), 'scout-ch-'));
  root = join(top, 'scout');
  mkdirSync(root, { recursive: true });
  cfg('agent-devlog');
  cfg('story');
});
afterEach(() => {
  rmSync(join(root, '..'), { recursive: true, force: true });
  setActiveChannel(null);
  vi.unstubAllEnvs();
});

describe('resolveChannel', () => {
  it('defaults to agent-devlog', () => {
    expect(resolveChannel(['pack'], {}, root).id).toBe('agent-devlog');
  });
  it('the flag beats YT_CHANNEL, which beats the default', () => {
    expect(resolveChannel(['--channel', 'agent-devlog'], { YT_CHANNEL: 'story' }, root).id).toBe('agent-devlog');
    expect(resolveChannel(['pack'], { YT_CHANNEL: 'story' }, root).id).toBe('story');
  });
  it('strips the flag and its value from argv, wherever it sits', () => {
    expect(resolveChannel(['--channel', 'story', 'pack', 'x'], {}, root).argv).toEqual(['pack', 'x']);
    expect(resolveChannel(['verdict', 'a', '--channel=story', 'taken'], {}, root).argv).toEqual(['verdict', 'a', 'taken']);
  });
  it('an unknown id throws and lists the known ids', () => {
    expect(() => resolveChannel(['--channel', 'nope'], {}, root)).toThrow(/nope.*agent-devlog, story/);
    expect(() => resolveChannel(['--channel'], {}, root)).toThrow(/needs a channel id/);
    expect(() => resolveChannel([], { YT_CHANNEL: '../x' }, root)).toThrow(/not a valid channel id/);
  });
  it('config, env file and data paths', () => {
    const ch = resolveChannel(['--channel', 'story'], {}, root);
    expect(ch.configDir).toBe(join(root, '..', 'channels', 'story', 'scout'));
    expect(ch.envFile).toBe(join(root, '..', 'channels', 'story', 'channel.env'));
    expect(ch.dataDir).toBe(join(root, 'data', 'story'));
  });
  it('agent-devlog uses the legacy data folder until data/agent-devlog/scout.db exists', () => {
    expect(resolveChannel([], {}, root).dataDir).toBe(join(root, 'data'));
    mkdirSync(join(root, 'data', 'agent-devlog'), { recursive: true });
    writeFileSync(join(root, 'data', 'agent-devlog', 'scout.db'), '');
    expect(resolveChannel([], {}, root).dataDir).toBe(join(root, 'data', 'agent-devlog'));
  });
  it('story never uses the legacy folder', () => {
    mkdirSync(join(root, 'data'), { recursive: true });
    writeFileSync(join(root, 'data', 'scout.db'), '');
    expect(resolveChannel(['--channel', 'story'], {}, root).dataDir).toBe(join(root, 'data', 'story'));
  });
});

describe('applyChannel', () => {
  it('reads channel.env without overriding values already set, and sets DATA_DIR', () => {
    cfg('story');
    writeFileSync(
      join(root, '..', 'channels', 'story', 'channel.env'),
      '# comment\nOWN_CHANNEL_ID=UCfromfile\nexport TELEGRAM_THREAD_ID="77"\nSET_ALREADY=fromfile\n\nbad line\n',
    );
    vi.stubEnv('SET_ALREADY', 'keep');
    vi.stubEnv('OWN_CHANNEL_ID', undefined as unknown as string);
    vi.stubEnv('TELEGRAM_THREAD_ID', undefined as unknown as string);
    vi.stubEnv('DATA_DIR', undefined as unknown as string);
    delete process.env.DATA_DIR;
    delete process.env.OWN_CHANNEL_ID;
    delete process.env.TELEGRAM_THREAD_ID;
    const log = vi.spyOn(console, 'log');
    const err = vi.spyOn(console, 'error');
    const ch = resolveChannel(['--channel', 'story'], {}, root);
    applyChannel(ch);
    expect(process.env.OWN_CHANNEL_ID).toBe('UCfromfile');
    expect(process.env.TELEGRAM_THREAD_ID).toBe('77');
    expect(process.env.SET_ALREADY).toBe('keep');
    expect(process.env.DATA_DIR).toBe(ch.dataDir);
    expect(log).not.toHaveBeenCalled();
    expect(err).not.toHaveBeenCalled();
    delete process.env.OWN_CHANNEL_ID;
    delete process.env.TELEGRAM_THREAD_ID;
  });
  it('keeps a DATA_DIR that is already set, and works with no channel.env', () => {
    vi.stubEnv('DATA_DIR', '/somewhere');
    applyChannel(resolveChannel([], {}, root));
    expect(process.env.DATA_DIR).toBe('/somewhere');
  });
});

describe('channel-owned keys', () => {
  const KEYS = ['OWN_CHANNEL_ID', 'TELEGRAM_THREAD_ID'];
  afterEach(() => KEYS.forEach((k) => delete process.env[k]));
  it('another channel drops inherited values and keeps only its own channel.env', () => {
    process.env.OWN_CHANNEL_ID = 'UCinherited';
    process.env.TELEGRAM_THREAD_ID = '11';
    applyChannel(resolveChannel(['--channel', 'story'], {}, root));
    expect(process.env.OWN_CHANNEL_ID).toBeUndefined();
    expect(process.env.TELEGRAM_THREAD_ID).toBeUndefined();
    writeFileSync(join(root, '..', 'channels', 'story', 'channel.env'), 'OWN_CHANNEL_ID=UCstory\n');
    process.env.OWN_CHANNEL_ID = 'UCinherited';
    applyChannel(resolveChannel(['--channel', 'story'], {}, root));
    expect(process.env.OWN_CHANNEL_ID).toBe('UCstory');
  });
  it('agent-devlog keeps inherited values', () => {
    process.env.OWN_CHANNEL_ID = 'UCinherited';
    applyChannel(resolveChannel([], {}, root));
    expect(process.env.OWN_CHANNEL_ID).toBe('UCinherited');
  });
  it('SCOUT_DATA_ROOT moves the data folders, for every channel', () => {
    const elsewhere = join(root, 'elsewhere');
    expect(resolveChannel(['--channel', 'story'], { SCOUT_DATA_ROOT: elsewhere }, root).dataDir).toBe(join(elsewhere, 'story'));
    expect(resolveChannel([], { SCOUT_DATA_ROOT: elsewhere }, root).dataDir).toBe(elsewhere);
  });
  it('another channel drops an inherited DATA_DIR and writes to its own folder, unless its channel.env sets one', () => {
    vi.stubEnv('DATA_DIR', join(root, 'data'));
    const story = resolveChannel(['--channel', 'story'], {}, root);
    applyChannel(story);
    expect(process.env.DATA_DIR).toBe(join(root, 'data', 'story'));
    writeFileSync(join(root, '..', 'channels', 'story', 'channel.env'), 'DATA_DIR=/story/own\n');
    vi.stubEnv('DATA_DIR', join(root, 'data'));
    applyChannel(story);
    expect(process.env.DATA_DIR).toBe('/story/own');
  });
  it('agent-devlog keeps an inherited DATA_DIR', () => {
    vi.stubEnv('DATA_DIR', '/inherited');
    applyChannel(resolveChannel([], {}, root));
    expect(process.env.DATA_DIR).toBe('/inherited');
  });
  it('SCOUT_DATA_ROOT beats any DATA_DIR, inherited or from channel.env, so a test run never writes into scout/data', () => {
    const elsewhere = join(root, 'elsewhere');
    vi.stubEnv('SCOUT_DATA_ROOT', elsewhere);
    vi.stubEnv('DATA_DIR', 'data');
    applyChannel(resolveChannel([], { SCOUT_DATA_ROOT: elsewhere }, root));
    expect(process.env.DATA_DIR).toBe(elsewhere);
    writeFileSync(join(root, '..', 'channels', 'story', 'channel.env'), 'DATA_DIR=/story/own\n');
    applyChannel(resolveChannel(['--channel', 'story'], { SCOUT_DATA_ROOT: elsewhere }, root));
    expect(process.env.DATA_DIR).toBe(join(elsewhere, 'story'));
  });
  it('warns once when DATA_DIR points anywhere but the channel folder, and not at all when it points there', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const devlog = resolveChannel([], {}, root);
    vi.stubEnv('DATA_DIR', devlog.dataDir);
    applyChannel(devlog);
    expect(err).not.toHaveBeenCalled();
    vi.stubEnv('DATA_DIR', '/inherited');
    applyChannel(devlog);
    applyChannel(devlog);
    expect(err).toHaveBeenCalledTimes(1);
    expect(String(err.mock.calls[0][0])).toMatch(/DATA_DIR is set to \/inherited/);
  });
});

describe('daily budget share', () => {
  afterEach(() => delete process.env.YT_DAILY_BUDGET);
  const withQuota = (id: string, quota: number) =>
    writeFileSync(join(root, '..', 'channels', id, 'config.json'), JSON.stringify({ channel: { name: id, keychain: {}, quota } }));
  it('another channel takes channel.quota as its budget and drops an inherited YT_DAILY_BUDGET', () => {
    withQuota('story', 3000);
    process.env.YT_DAILY_BUDGET = '5000';
    applyChannel(resolveChannel(['--channel', 'story'], {}, root));
    expect(process.env.YT_DAILY_BUDGET).toBe('3000');
  });
  it('the config the scout reads then holds the share, not the inherited 5000', () => {
    withQuota('story', 3000);
    process.env.YT_DAILY_BUDGET = '5000';
    applyChannel(resolveChannel(['--channel', 'story'], {}, root));
    expect(readConfig(process.env, []).ytDailyBudget).toBe(3000);
  });
  it('its channel.env budget wins over the quota', () => {
    withQuota('story', 3000);
    writeFileSync(join(root, '..', 'channels', 'story', 'channel.env'), 'YT_DAILY_BUDGET=2500\n');
    applyChannel(resolveChannel(['--channel', 'story'], {}, root));
    expect(process.env.YT_DAILY_BUDGET).toBe('2500');
  });
  it('agent-devlog takes its channel.quota too', () => {
    withQuota('agent-devlog', 10000);
    applyChannel(resolveChannel([], {}, root));
    expect(process.env.YT_DAILY_BUDGET).toBe('10000');
  });
  it('an env YT_DAILY_BUDGET still wins for agent-devlog', () => {
    withQuota('agent-devlog', 10000);
    process.env.YT_DAILY_BUDGET = '5000';
    applyChannel(resolveChannel([], {}, root));
    expect(process.env.YT_DAILY_BUDGET).toBe('5000');
  });
  it('the default budget with no config and no env is the whole 10000', () => {
    expect(readConfig({}, []).ytDailyBudget).toBe(10000);
  });
});

describe('what each channel reads', () => {
  it('loadSources reads the active channel own sources.yaml', () => {
    setActiveChannel(resolveChannel(['--channel', 'story'], {}, REAL_ROOT));
    const s = loadSources();
    expect(s.discoveryQueries).toContain('jobs ai will replace');
    expect(s.discoveryQueries).not.toContain('AI builds a game');
    expect(s.subreddits).toContain('Futurology');
    expect(JSON.stringify(s)).not.toMatch(/not decided/i);
    expect(loadChannels()).toEqual([]);
    expect(loadEvents().events).toEqual([]);
    expect(loadIdeaConfig().stranger.checks).toEqual(['oneLine', 'familiar', 'stake', 'visual']);
  });
  it('agent-devlog with no flag reads its moved files', () => {
    setActiveChannel(resolveChannel([], {}, REAL_ROOT));
    expect(loadSources().discoveryQueries).toContain('AI builds a game');
    expect(loadChannels().length).toBeGreaterThan(10);
    expect(loadIdeaConfig().stranger.checks).toBeDefined();
    expect(loadEvents().events.length).toBeGreaterThan(0);
  });
});

describe('keychain names', () => {
  const calls: string[][] = [];
  const run = (args: string[]) => {
    calls.push(args);
    return 'tok\n';
  };
  beforeEach(() => (calls.length = 0));
  it('come from keychain.scout in the channel config.json', () => {
    cfg('story', { service: 'story-scout', account: 'acct-x' });
    setActiveChannel(resolveChannel(['--channel', 'story'], {}, root));
    expect(keychainNames()).toEqual({ service: 'story-scout', account: 'acct-x' });
    keychainStore(undefined, undefined, run).get();
    expect(calls[0]).toEqual(['find-generic-password', '-s', 'story-scout', '-a', 'acct-x', '-w']);
  });
  it('agent-devlog keeps today exact item names (real config)', () => {
    setActiveChannel(resolveChannel([], {}, REAL_ROOT));
    keychainStore(undefined, undefined, run).get();
    expect(calls[0]).toEqual(['find-generic-password', '-s', 'agent-devlog-scout', '-a', 'youtube-analytics', '-w']);
  });
  it('a channel with no keychain.scout entry throws, except agent-devlog which keeps the old names', () => {
    setActiveChannel(resolveChannel(['--channel', 'story'], {}, root));
    expect(() => keychainNames()).toThrow(/keychain\.scout/);
    setActiveChannel(resolveChannel([], {}, root));
    expect(keychainNames()).toEqual({ service: 'agent-devlog-scout', account: 'youtube-analytics' });
  });
});
