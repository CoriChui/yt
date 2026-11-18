import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveChannel, setActiveChannel } from '../src/channel.js';
import {
  SHARED_ITEMS, keychainGet, readSecret, resetEnvWarnings, secretItems, secretOr, setSecurityRunner,
} from '../src/secrets.js';
import { loadApiKey, loadOAuthClient, loadSecrets, loadTelegramToken, readConfig, type Config } from '../src/config.js';

const blank = (env = {}, argv: string[] = []): Config => readConfig(env, argv, 'UTC');

beforeEach(() => {
  resetEnvWarnings();
});
afterEach(() => {
  setSecurityRunner();
  vi.restoreAllMocks();
});

describe('the one Keychain reader', () => {
  it('asks security for the item with -w last and returns the trimmed text', () => {
    const calls: string[][] = [];
    const run = (a: string[]) => (calls.push(a), 'value\n');
    expect(readSecret({ service: 's', account: 'a' }, run)).toBe('value');
    expect(calls[0]).toEqual(['find-generic-password', '-s', 's', '-a', 'a', '-w']);
  });

  it('gives null for a missing or empty item, and keychainGet throws the raw failure', () => {
    const boom = () => {
      throw Object.assign(new Error('x'), { status: 44 });
    };
    expect(readSecret({ service: 's', account: 'a' }, boom)).toBeNull();
    expect(readSecret({ service: 's', account: 'a' }, () => '\n')).toBeNull();
    expect(() => keychainGet({ service: 's', account: 'a' }, boom)).toThrow();
  });

  it('uses the replaceable default runner when none is passed', () => {
    setSecurityRunner(() => 'from-default');
    expect(readSecret({ service: 's', account: 'a' })).toBe('from-default');
  });
});

describe('secretOr', () => {
  const item = { service: 's', account: 'a' };

  it('env wins, warns once with the variable name and never the value, and skips the Keychain', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const run = vi.fn(() => 'kc');
    expect(secretOr("VERY-SECRET-VALUE", "MY_API_KEY", item, run)).toBe('VERY-SECRET-VALUE');
    expect(secretOr("VERY-SECRET-VALUE", "MY_API_KEY", item, run)).toBe('VERY-SECRET-VALUE');
    expect(run).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    const line = String(warn.mock.calls[0][0]);
    expect(line).toContain('MY_API_KEY');
    expect(line).toMatch(/Keychain/);
    expect(line).not.toContain('VERY-SECRET-VALUE');
  });

  it('falls back to the Keychain item, and gives an empty string when it is missing', () => {
    expect(secretOr('', 'X', item, () => 'kc')).toBe('kc');
    expect(secretOr(undefined, 'X', item, () => { throw new Error('none'); })).toBe('');
  });
});

describe('loaders', () => {
  it('the API key comes from env (with a warning) or the item', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const a = blank({ YOUTUBE_API_KEY: 'envkey' });
    loadApiKey(a, () => 'kc');
    expect(a.ytKey).toBe('envkey');
    expect(warn).toHaveBeenCalledTimes(1);
    const b = blank();
    const asked: string[] = [];
    expect(loadApiKey(b, (i) => (asked.push(`${i.service}/${i.account}`), 'kc'))).toBe(true);
    expect(b.ytKey).toBe('kc');
    expect(asked).toEqual(['youtube-api-key/agentdevlog']);
  });

  it('the Telegram token comes from the new item and turns dry run off, unless --dry-run', () => {
    const asked: string[] = [];
    const live = blank();
    expect(live.dryRun).toBe(true);
    loadTelegramToken(live, (i) => (asked.push(`${i.service}/${i.account}`), 'tg'), []);
    expect(asked).toEqual(['scout-telegram-bot/agentdevlog']);
    expect([live.tgToken, live.dryRun]).toEqual(['tg', false]);
    const dry = blank({}, ['--dry-run']);
    loadTelegramToken(dry, () => 'tg', ['--dry-run']);
    expect([dry.tgToken, dry.dryRun]).toEqual(['tg', true]);
    const none = blank();
    loadTelegramToken(none, () => { throw new Error('none'); }, []);
    expect([none.tgToken, none.dryRun]).toEqual(['', true]);
  });

  it('a Telegram token in env still works and warns by name', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const c = blank({ TELEGRAM_BOT_TOKEN: 'tg-env' });
    loadTelegramToken(c, () => { throw new Error('unused'); }, []);
    expect(c.tgToken).toBe('tg-env');
    expect(String(warn.mock.calls[0][0])).toContain('TELEGRAM_BOT_TOKEN');
  });

  it('the OAuth client in env warns for each variable, and reads the given item otherwise', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const c = blank({ GOOGLE_OAUTH_CLIENT_ID: 'i', GOOGLE_OAUTH_CLIENT_SECRET: 's' });
    expect(loadOAuthClient(c, () => '', { service: 'x', account: 'y' })).toBe(true);
    const names = warn.mock.calls.map((m) => String(m[0]));
    expect(names.some((l) => l.includes('GOOGLE_OAUTH_CLIENT_ID'))).toBe(true);
    expect(names.some((l) => l.includes('GOOGLE_OAUTH_CLIENT_SECRET'))).toBe(true);
    const asked: string[] = [];
    const d = blank();
    loadOAuthClient(d, (i) => (asked.push(`${i.service}/${i.account}`), JSON.stringify({ installed: { client_id: 'a', client_secret: 'b' } })), { service: 'x', account: 'y' });
    expect(asked).toEqual(['x/y']);
  });

  it('loadSecrets loads all three through the one runner', () => {
    const seen: string[] = [];
    setSecurityRunner((args) => {
      seen.push(args[2]);
      return args[2] === 'youtube-oauth-client' ? JSON.stringify({ installed: { client_id: 'i', client_secret: 's' } }) : 'v';
    });
    const c = blank();
    loadSecrets(c, secretItems(), []);
    expect(seen.sort()).toEqual(['scout-telegram-bot', 'youtube-api-key', 'youtube-oauth-client']);
    expect([c.ytKey, c.tgToken, c.googleClientId]).toEqual(['v', 'v', 'i']);
  });
});

describe('items from the channel config', () => {
  let root: string;
  const cfg = (id: string, youtube?: object) => {
    mkdirSync(join(root, '..', 'channels', id), { recursive: true });
    writeFileSync(join(root, '..', 'channels', id, 'config.json'), JSON.stringify({ channel: { name: id, keychain: { youtube: { account: id, ...youtube } } } }));
  };
  beforeEach(() => {
    root = join(mkdtempSync(join(tmpdir(), 'scout-sec-')), 'scout');
    mkdirSync(root, { recursive: true });
    cfg('agent-devlog');
    cfg('story', { client: { service: 'c', account: 'ca' }, key: { service: 'k', account: 'ka' } });
    cfg('plain');
  });
  afterEach(() => {
    rmSync(join(root, '..'), { recursive: true, force: true });
    setActiveChannel(null);
  });

  it('defaults to the shared items, so agent-devlog is unchanged', () => {
    expect(secretItems(resolveChannel([], {}, root))).toEqual({ client: SHARED_ITEMS.client, key: SHARED_ITEMS.key, telegram: SHARED_ITEMS.telegram });
    expect(secretItems(resolveChannel(['--channel', 'plain'], {}, root)).client).toEqual({ service: 'youtube-oauth-client', account: 'agentdevlog' });
  });

  it('takes the channel items that are named', () => {
    const it = secretItems(resolveChannel(['--channel', 'story'], {}, root));
    expect(it.client).toEqual({ service: 'c', account: 'ca' });
    expect(it.key).toEqual({ service: 'k', account: 'ka' });
    expect(it.telegram).toEqual(SHARED_ITEMS.telegram);
  });
});

describe('SCOUT_KEYCHAIN=off', () => {
  it('makes every item missing without running security', () => {
    setSecurityRunner();
    vi.stubEnv('SCOUT_KEYCHAIN', 'off');
    expect(readSecret({ service: 'youtube-api-key', account: 'agentdevlog' })).toBeNull();
    vi.unstubAllEnvs();
  });
});
