import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pacificDay } from '../time.js';
import type { KeychainItem } from '../secrets.js';

/**
 * The day's Data API spend of one Google Cloud project, shared with the yt youtube tools (tools/youtube/lib/quota.mjs
 * writes the same lines). One folder per project, one file per Pacific day, one JSON line per call. Whoever spends
 * writes a line and whoever checks the budget sums the file, so every program sees the project's total.
 */

const defaultRoot = (): string => join(homedir(), 'Library', 'Caches', 'yt', 'youtube', 'quota');
let root: string | null = null;

/** Where the project folders live. Tests point it at a temp folder, so none touches the real cache. */
export function setLedgerRoot(dir: string | null): void {
  root = dir;
}

/** A project is named by its API key's Keychain item: channels on the same key share one project. */
export const projectName = (item: KeychainItem): string => `${item.service}.${item.account}`.replace(/[^A-Za-z0-9._-]/g, '_');

export const ledgerDirFor = (item: KeychainItem, base: string = root ?? defaultRoot()): string => join(base, projectName(item));

const dayFile = (dir: string, now: Date): string => join(dir, `${pacificDay(now)}.jsonl`);

/** Units the whole project spent today. A line that is not JSON is skipped. */
export function ledgerUsed(dir: string, now = new Date()): number {
  let text = '';
  try {
    text = readFileSync(dayFile(dir, now), 'utf8');
  } catch {
    return 0;
  }
  let used = 0;
  for (const line of text.split('\n')) {
    if (!line) continue;
    try {
      const u = (JSON.parse(line) as { units?: unknown }).units;
      if (typeof u === 'number' && Number.isFinite(u)) used += u;
    } catch { /* a torn or broken line */ }
  }
  return used;
}

/** Appends one call's units as one line. */
export function ledgerAdd(dir: string, method: string, units: number, now = new Date()): void {
  mkdirSync(dir, { recursive: true });
  appendFileSync(dayFile(dir, now), JSON.stringify({ at: now.toISOString(), method, units }) + '\n');
}
