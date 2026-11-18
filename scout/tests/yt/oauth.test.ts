import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { get } from 'node:http';
import { jsonResponse } from '../helpers.js';
import { config } from '../../src/config.js';
import { resolveChannel, keychainNames } from '../../src/channel.js';
import { AuthExpiredError, authUrl, authorize, keychainStore, pkce, refreshAccess, type TokenStore } from '../../src/yt/oauth.js';

const OWN = 'UCownchannelid00000abcd';
const OTHER = 'UCotherchannelid0000wxyz';
const opts = { ownChannelId: OWN, channelId: 'story' };
/** A fetch that answers the token endpoint with `tokens` and channels.list with `ids`. */
const routed = (tokens: Record<string, unknown>, ids: string[] = [OWN]) =>
  vi.fn(async (url: string | URL | Request, _init?: RequestInit) => (String(url).startsWith('https://oauth2.googleapis.com/token') ? jsonResponse(tokens) : jsonResponse({ items: ids.map((id) => ({ id })) })));
const browser = (url: string) => {
  const u = new URL(url);
  const back = new URL(u.searchParams.get('redirect_uri')!);
  back.searchParams.set('code', 'the-code');
  back.searchParams.set('state', u.searchParams.get('state')!);
  get(back, (res) => res.resume());
};

const memStore = (v: string | null = null): TokenStore & { value: string | null } => ({
  value: v,
  get() { return this.value; },
  set(t: string) { this.value = t; },
});

beforeEach(() => {
  Object.assign(config, { googleClientId: 'cid.apps.googleusercontent.com', googleClientSecret: 'csecret' });
});
afterEach(() => vi.unstubAllGlobals());

describe('pkce and authUrl', () => {
  it('builds an offline consent url with both scopes and an S256 challenge', () => {
    const { verifier, challenge } = pkce();
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43,128}$/);
    const u = new URL(authUrl('http://127.0.0.1:5555', challenge, 'st'));
    expect(u.origin + u.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(Object.fromEntries(u.searchParams)).toMatchObject({
      client_id: 'cid.apps.googleusercontent.com', redirect_uri: 'http://127.0.0.1:5555', response_type: 'code',
      access_type: 'offline', prompt: 'consent', code_challenge: challenge, code_challenge_method: 'S256', state: 'st',
      scope: 'https://www.googleapis.com/auth/yt-analytics.readonly https://www.googleapis.com/auth/youtube.readonly',
    });
  });
});

describe('refreshAccess', () => {
  it('trades the stored refresh token for an access token', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ access_token: 'at-1', expires_in: 3599 }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await refreshAccess(memStore('rt-1'))).toBe('at-1');
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const body = new URLSearchParams(String(init.body));
    expect(body.get('grant_type')).toBe('refresh_token');
    expect(body.get('refresh_token')).toBe('rt-1');
  });

  it('says to sign in again when Google rejects the refresh token', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ error: 'invalid_grant' }, 400)));
    await expect(refreshAccess(memStore('rt-old'))).rejects.toBeInstanceOf(AuthExpiredError);
    await expect(refreshAccess(memStore('rt-old'))).rejects.toThrow('just auth-youtube');
  });

  it('says to sign in when there is no token', async () => {
    await expect(refreshAccess(memStore(null))).rejects.toThrow('just auth-youtube');
  });
});

describe('authorize', () => {
  it('catches the redirect on 127.0.0.1, exchanges the code and stores only the refresh token', async () => {
    const store = memStore();
    const token = routed({ access_token: 'at', refresh_token: 'rt-new', expires_in: 3599 });
    vi.stubGlobal('fetch', token);
    const open = (url: string) => {
      const u = new URL(url);
      const back = new URL(u.searchParams.get('redirect_uri')!);
      back.searchParams.set('code', 'the-code');
      back.searchParams.set('state', u.searchParams.get('state')!);
      get(back, (res) => res.resume());
    };
    expect(await authorize(store, open, opts)).toBe('at');
    expect(store.value).toBe('rt-new');
    const body = new URLSearchParams(String((token.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(body.get('code')).toBe('the-code');
    expect(body.get('code_verifier')).toMatch(/^[A-Za-z0-9_-]{43,128}$/);
  });

  it('ignores stray requests and a malformed target, then takes the real redirect', async () => {
    vi.stubGlobal('fetch', routed({ access_token: 'at', refresh_token: 'rt', expires_in: 3599 }));
    const store = memStore();
    const statuses: number[] = [];
    const hit = (url: URL | string, path?: string) => new Promise<void>((done) => {
      const u = new URL(String(url));
      const req = get({ host: u.hostname, port: u.port, path: path ?? `${u.pathname}${u.search}` }, (res) => {
        statuses.push(res.statusCode ?? 0);
        res.resume();
        res.on('end', done);
      });
      req.on('error', () => done());
    });
    const open = async (url: string) => {
      const u = new URL(url);
      const redirect = u.searchParams.get('redirect_uri')!;
      await hit(redirect);
      await hit(redirect, '//[');
      const back = new URL(redirect);
      back.searchParams.set('code', 'c');
      back.searchParams.set('state', u.searchParams.get('state')!);
      await hit(back);
    };
    let page: Promise<void> = Promise.resolve();
    expect(await authorize(store, (u) => { page = open(u); }, opts)).toBe('at');
    await page;
    expect(statuses).toEqual([404, 400, 200]);
    expect(store.value).toBe('rt');
  });

  it('refuses a redirect with the wrong state', async () => {
    const open = (url: string) => {
      const back = new URL(new URL(url).searchParams.get('redirect_uri')!);
      back.searchParams.set('code', 'c');
      back.searchParams.set('state', 'forged');
      get(back, (res) => res.resume());
    };
    await expect(authorize(memStore(), open, opts)).rejects.toThrow('state');
  });

  it('needs the client id and secret', async () => {
    Object.assign(config, { googleClientId: '' });
    await expect(authorize(memStore(), () => {}, opts)).rejects.toThrow('youtube-oauth-client');
  });

  it('refuses a token for another channel and keeps nothing in the store', async () => {
    const store = memStore();
    const count = vi.fn();
    vi.stubGlobal('fetch', routed({ access_token: 'at-SECRET', refresh_token: 'rt-SECRET', expires_in: 3599 }, [OTHER]));
    const err = await authorize(store, browser, { ...opts, count }).catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    const msg = (err as Error).message;
    expect(msg).toContain('the login is for channel …wxyz, but this channel is …abcd: sign in again and pick the right channel');
    for (const bad of [OWN, OTHER, 'at-SECRET', 'rt-SECRET']) expect(msg).not.toContain(bad);
    expect(store.value).toBeNull();
    expect(count).toHaveBeenCalledTimes(1);
  });

  it('checks the channel with channels.list part=id mine=true, counts 1 unit, then stores', async () => {
    const store = memStore();
    const count = vi.fn();
    const f = routed({ access_token: 'at', refresh_token: 'rt-new', expires_in: 3599 });
    vi.stubGlobal('fetch', f);
    await authorize(store, browser, { ...opts, count });
    const call = f.mock.calls.map((c) => [String(c[0]), c[1] as RequestInit | undefined] as const).find(([u]) => u.includes('/youtube/v3/channels'))!;
    expect(new URL(call[0]).searchParams.get('mine')).toBe('true');
    expect(new URL(call[0]).searchParams.get('part')).toBe('id');
    expect((call[1]!.headers as Record<string, string>).Authorization).toBe('Bearer at');
    expect(count).toHaveBeenCalledTimes(1);
    expect(store.value).toBe('rt-new');
  });

  it('refuses to start without OWN_CHANNEL_ID: no browser, no request', async () => {
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    const open = vi.fn();
    for (const empty of ['', '  ']) {
      await expect(authorize(memStore(), open, { ownChannelId: empty, channelId: 'story' })).rejects.toThrow('set OWN_CHANNEL_ID in channels/story/channel.env first');
    }
    expect(open).not.toHaveBeenCalled();
    expect(f).not.toHaveBeenCalled();
  });
});

describe('the Agent Devlog Keychain item', () => {
  it('keeps its existing service and account, so the current sign-in keeps working', () => {
    expect(keychainNames(resolveChannel([], {}))).toEqual({ service: 'agent-devlog-scout', account: 'youtube-analytics' });
  });
});

describe('keychainStore', () => {
  it('reads null only when the item is missing, and reports other failures', () => {
    const fail = (status: number) => () => {
      throw Object.assign(new Error('security failed'), { status });
    };
    expect(keychainStore('s', 'a', fail(44)).get()).toBeNull();
    expect(() => keychainStore('s', 'a', fail(51)).get()).toThrow('Keychain');
    expect(keychainStore('s', 'a', () => 'tok\n').get()).toBe('tok');
  });

  it('stores the token through stdin, never in argv', () => {
    const calls: Array<{ args: string[]; input?: string }> = [];
    keychainStore('svc', 'acct', (args, input) => {
      calls.push({ args, input });
      return '';
    }).set('tok-SECRET123');
    expect(calls).toHaveLength(1);
    expect(calls[0].args).toEqual(['-i']);
    expect(calls[0].args.join(' ')).not.toContain('tok-SECRET123');
    expect(calls[0].input).toBe('add-generic-password -U -s "svc" -a "acct" -w "tok-SECRET123"\n');
  });

  it('refuses a token with a quote, backslash, space or newline, and an error never carries it', () => {
    let ran = false;
    const store = keychainStore('svc', 'acct', () => {
      ran = true;
      return '';
    });
    for (const bad of ['a"b', 'a\\b', 'a b', 'a\nb', '']) expect(() => store.set(bad)).toThrow(/refused/);
    expect(ran).toBe(false);
    const failing = keychainStore('svc', 'acct', () => {
      throw new Error('boom tok-SECRET123');
    });
    expect(() => failing.set('tok-SECRET123')).toThrow(/could not store/);
    try { failing.set('tok-SECRET123'); } catch (e) { expect((e as Error).message).not.toContain('SECRET'); }
  });
});
