import { createHash, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { keychainNames } from '../channel.js';
import { config } from '../config.js';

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

type Security = (args: string[]) => string;
const security: Security = (args) => execFileSync('security', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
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
        return run(['find-generic-password', '-s', svc, '-a', acct, '-w']).trim() || null;
      } catch (e) {
        const status = (e as { status?: number }).status;
        if (status === NOT_FOUND) return null;
        throw new Error(`Keychain read failed (security exit ${status ?? '?'}): unlock the login keychain or allow access`);
      }
    },
    set(token: string) {
      run(['add-generic-password', '-U', '-s', svc, '-a', acct, '-w', token]);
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
  if (!config.googleClientId || !config.googleClientSecret) {
    throw new Error('set GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET in .env (docs/how-to/connect-youtube-analytics.md)');
  }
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

/** A fresh access token from the stored refresh token. */
export async function refreshAccess(store: TokenStore): Promise<string> {
  const refresh = store.get();
  if (!refresh) throw new AuthExpiredError('is missing');
  needClient();
  const body = await tokenCall({ grant_type: 'refresh_token', refresh_token: refresh });
  if (!body.access_token) throw new Error('Google returned no access token');
  return body.access_token;
}

/**
 * Opens Google's consent page (through `open`), catches the redirect on 127.0.0.1, exchanges the code and stores
 * the refresh token. Returns an access token for follow-up calls. Times out after 5 minutes.
 */
export async function authorize(store: TokenStore, open: (url: string) => void, timeoutMs = 300_000): Promise<string> {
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
  store.set(body.refresh_token);
  return body.access_token ?? refreshAccess(store);
}
