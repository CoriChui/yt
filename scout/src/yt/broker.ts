import { execFileSync, type ChildProcess } from 'node:child_process';
import { config } from '../config.js';
import { BudgetExceededError, QuotaExceededError, YtHttpError, ytGet, type YtMethod } from './api.js';

/**
 * Answers the YouTube Data API calls of a child process (the outlier finder) over its IPC channel. The child never
 * holds a key and never counts quota: each call goes through ytGet, so it is checked against ytDailyBudget and written
 * to quota_log like any other. Search is not allowed here: it costs 100 units and stays on yt-dlp.
 */

const ALLOWED: ReadonlySet<string> = new Set(['channels', 'playlistItems', 'videos']);

/** The Keychain item the foundation keeps the public-read API key in (docs/how-to/use-the-youtube-api.md). */
const KEY_ITEM = { service: 'youtube-api-key', account: 'agentdevlog' };

export type KeyLookup = () => string;
const keychainKey: KeyLookup = () =>
  execFileSync('security', ['find-generic-password', '-s', KEY_ITEM.service, '-a', KEY_ITEM.account, '-w'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim();

/** True when a key is set, from YOUTUBE_API_KEY or else the Keychain. The key stays in memory and is never printed. */
export function ensureKey(lookup: KeyLookup = keychainKey): boolean {
  if (config.ytKey) return true;
  try {
    config.ytKey = lookup();
  } catch {
    config.ytKey = '';
  }
  return Boolean(config.ytKey);
}

interface Request {
  type?: unknown;
  id?: unknown;
  method?: unknown;
  params?: unknown;
}

type Why = 'nokey' | 'budget' | 'quota' | 'http' | 'network' | 'refused';
type Reply =
  | { type: 'yt-api-reply'; id: number; ok: true; data: unknown }
  | { type: 'yt-api-reply'; id: number; ok: false; reason: Why; message: string };

export async function answer(m: Request, lookup?: KeyLookup): Promise<Reply> {
  const id = typeof m.id === 'number' ? m.id : 0;
  const no = (reason: Why, message: string): Reply => ({ type: 'yt-api-reply', id, ok: false, reason, message });
  if (typeof m.method !== 'string' || !ALLOWED.has(m.method)) return no('refused', `the finder may not call ${String(m.method)}`);
  const params = m.params && typeof m.params === 'object' ? (m.params as Record<string, string | number>) : {};
  if (!ensureKey(lookup)) return no('nokey', 'no YouTube API key');
  try {
    return { type: 'yt-api-reply', id, ok: true, data: await ytGet(m.method as YtMethod, params) };
  } catch (e) {
    if (e instanceof BudgetExceededError) return no('budget', e.message);
    if (e instanceof QuotaExceededError) return no('quota', e.message);
    if (e instanceof YtHttpError) return no('http', e.message);
    return no('network', e instanceof Error ? e.message : 'the YouTube call failed');
  }
}

/** Starts answering the child's calls. The child must have been spawned with an 'ipc' stdio entry. */
export function serveApi(child: ChildProcess, lookup?: KeyLookup): void {
  child.on('message', (m) => {
    const req = m as Request;
    if (!req || req.type !== 'yt-api') return;
    void answer(req, lookup).then((r) => {
      if (child.connected) child.send(r);
    });
  });
}
