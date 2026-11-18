import { createHash, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { keychainNames } from '../channel.js';
import { config, needOAuthClient } from '../config.js';
import { keychainGet } from '../secrets.js';

/**
 * Google sign-in for the channel's private analytics: the desktop OAuth flow with a loopback redirect and PKCE.
 * Only the refresh token is kept, in the macOS Keychain; access tokens live in memory.
 */

export const SCOPES = [
  'https://www.googleapis.com/auth/yt-analytics.readonly',
  'https://www.googleapis.com/auth/youtube.readonly',
];
const AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN = 'https://oauth2.googleapis.com/token';
const SIGN_IN = 'run just auth-youtube to sign in again';

export class AuthExpiredError extends Error {
  constructor(detail: string) {
    super(`YouTube analytics sign-in ${detail}: ${SIGN_IN}`);
  }
}

export interface TokenStore {
  get(): string | null;
  set(token: string): void;
}

/** Runs `security` with args; `input` goes on its stdin (so a secret never shows in the process list). */
type Security = (args: string[], input?: string) => string;
const security: Security = (args, input) =>
  execFileSync('security', args, input === undefined
    ? { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
    : { encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'ignore'] });
const SAFE = /^[^\s"\\]+$/;
/** `security` exits with 44 when the item does not exist. */
const NOT_FOUND = 44;

/** The refresh token in the login Keychain (`security` command). The item names come from the channel's keychain.scout. */
export function keychainStore(service?: string, account?: string, run: Security = security): TokenStore {
  const names = service === undefined || account === undefined ? keychainNames() : undefined;
  const svc: string = service ?? names!.service;
  const acct: string = account ?? names!.account;
  return {
    get() {
      try {
        return keychainGet({ service: svc, account: acct }, run).trim() || null;
      } catch (e) {
        const status = (e as { status?: number }).status;
        if (status === NOT_FOUND) return null;
        throw new Error(`Keychain read failed (security exit ${status ?? '?'}): unlock the login keychain or allow access`);
      }
    },
    set(token: string) {
      // The token goes on stdin to `security -i`, never on the command line. A value that would break the quoting is refused.
      if (!SAFE.test(svc) || !SAFE.test(acct)) throw new Error('the Keychain service and account must be plain words');
      if (!SAFE.test(token)) throw new Error('refused to store the refresh token: it is empty or has a space, a quote or a backslash');
      try {
        run(['-i'], `add-generic-password -U -s "${svc}" -a "${acct}" -w "${token}"\n`);
      } catch {
        throw new Error(`could not store the refresh token in the Keychain (service ${svc}, account ${acct})`);
      }
    },
  };
}

const b64url = (b: Buffer) => b.toString('base64url');

export function pkce(): { verifier: string; challenge: string } {
  const verifier = b64url(randomBytes(48));
  return { verifier, challenge: b64url(createHash('sha256').update(verifier).digest()) };
}

export function authUrl(redirectUri: string, challenge: string, state: string): string {
  const q = new URLSearchParams({
    client_id: config.googleClientId, redirect_uri: redirectUri, response_type: 'code', scope: SCOPES.join(' '),
    access_type: 'offline', prompt: 'consent', code_challenge: challenge, code_challenge_method: 'S256', state,
  });
  return `${AUTH}?${q}`;
}

function needClient(): void {
  needOAuthClient();
}

async function tokenCall(params: Record<string, string>): Promise<{ access_token?: string; refresh_token?: string; error?: string }> {
  let res: Response;
  try {
    res = await fetch(TOKEN, {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: config.googleClientId, client_secret: config.googleClientSecret, ...params }).toString(),
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new Error('Google token request failed (network or timeout)');
  }
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; error?: string };
  if (!res.ok) {
    if (body.error === 'invalid_grant') throw new AuthExpiredError('expired or was revoked');
    throw new Error(`Google token request failed with HTTP ${res.status}${body.error ? ` (${body.error})` : ''}`);
  }
  return body;
}

async function refreshWith(refresh: string): Promise<string> {
  needClient();
  const body = await tokenCall({ grant_type: 'refresh_token', refresh_token: refresh });
  if (!body.access_token) throw new Error('Google returned no access token');
  return body.access_token;
}

/** A fresh access token from the stored refresh token. */
export async function refreshAccess(store: TokenStore): Promise<string> {
  const refresh = store.get();
  if (!refresh) throw new AuthExpiredError('is missing');
  return refreshWith(refresh);
}

const last4 = (id: string): string => `…${id.slice(-4)}`;

/**
 * The token must belong to the channel it is for. One channels.list?part=id&mine=true call (1 unit, reported to `count`)
 * names the channel the token serves; a different one throws, showing only the last 4 characters of each id. Call it
 * before anything is stored.
 */
export async function checkTokenChannel(accessToken: string, ownChannelId: string, count: () => void = () => {}): Promise<void> {
  count();
  let res: Response;
  try {
    res = await fetch('https://www.googleapis.com/youtube/v3/channels?part=id&mine=true', {
      headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new Error('could not check which channel the login is for (network or timeout)');
  }
  if (!res.ok) throw new Error(`could not check which channel the login is for: YouTube said HTTP ${res.status}`);
  const body = (await res.json().catch(() => ({}))) as { items?: Array<{ id?: string }> };
  const got = body.items?.[0]?.id;
  if (!got) throw new Error('this login has no channel: sign in again and pick the right channel');
  if (got !== ownChannelId) throw new Error(`the login is for channel ${last4(got)}, but this channel is ${last4(ownChannelId)}: sign in again and pick the right channel`);
}

export interface AuthorizeOptions {
  /** The channel's own YouTube channel id (OWN_CHANNEL_ID). Empty refuses before anything starts. */
  ownChannelId: string;
  /** The channel's id in channels/, for the error text. */
  channelId?: string;
  /** Reports the 1 unit of the channel check to the scout's quota log. */
  count?: () => void;
  timeoutMs?: number;
}

/**
 * Opens Google's consent page (through `open`), catches the redirect on 127.0.0.1, exchanges the code and stores
 * the refresh token, but only after checkTokenChannel says the token is for the channel's own id. Returns an access token
 * for follow-up calls. Times out after 5 minutes.
 */
export async function authorize(store: TokenStore, open: (url: string) => void, opts: AuthorizeOptions): Promise<string> {
  const { ownChannelId, channelId = 'agent-devlog', count, timeoutMs = 300_000 } = opts;
  if (!ownChannelId.trim()) throw new Error(`set OWN_CHANNEL_ID in channels/${channelId}/channel.env first`);
  needClient();
  const { verifier, challenge } = pkce();
  const state = b64url(randomBytes(16));
  let redirectUri = '';

  const code = await new Promise<string>((resolve, reject) => {
    const server = createServer((req, res) => {
      let u: URL;
      try {
        u = new URL(req.url ?? '/', redirectUri);
      } catch {
        res.writeHead(400).end();
        return;
      }
      const p = u.searchParams;
      // Only Google's redirect carries these; anything else (favicon, prefetch, another local process) waits on.
      if (u.pathname !== '/' || (!p.has('state') && !p.has('code') && !p.has('error'))) {
        res.writeHead(404).end();
        return;
      }
      const finish = (err: Error | null, value = '') => {
        res.writeHead(err ? 400 : 200, { 'content-type': 'text/plain; charset=utf-8' });
        res.end(err ? `Sign-in failed: ${err.message}` : 'Signed in. You can close this tab.');
        clearTimeout(timer);
        server.close();
        if (err) reject(err);
        else resolve(value);
      };
      if (u.searchParams.get('state') !== state) return finish(new Error('state did not match, sign-in refused'));
      const error = u.searchParams.get('error');
      if (error) return finish(new Error(`Google answered ${error}`));
      const c = u.searchParams.get('code');
      if (!c) return finish(new Error('no code in the redirect'));
      finish(null, c);
    });
    const timer = setTimeout(() => {
      server.close();
      reject(new Error('no answer from the browser within 5 minutes'));
    }, timeoutMs);
    server.listen(0, '127.0.0.1', () => {
      redirectUri = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      open(authUrl(redirectUri, challenge, state));
    });
  });

  const body = await tokenCall({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirectUri });
  if (!body.refresh_token) throw new Error('Google returned no refresh token; remove the app at myaccount.google.com/permissions and try again');
  const access = body.access_token ?? (await refreshWith(body.refresh_token));
  // Before any Keychain write: a token for another channel is never stored.
  await checkTokenChannel(access, ownChannelId.trim(), count);
  store.set(body.refresh_token);
  return access;
}
