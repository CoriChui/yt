import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Channel } from './channel.js';

/**
 * The one place the scout reads a secret. Secrets live in the macOS Keychain, never in files or flags. The Keychain is
 * read at call time with `security ... -w`, the value goes to the caller only, and nothing here prints it. An env variable
 * still works for now, but it prints a one-line warning that names the variable (never the value).
 */

export interface KeychainItem {
  service: string;
  account: string;
}

/** The shared items (the same ones tools/youtube/lib/client.mjs reads), plus the scout's Telegram bot token. */
export const SHARED_ITEMS = {
  client: { service: 'youtube-oauth-client', account: 'agentdevlog' },
  key: { service: 'youtube-api-key', account: 'agentdevlog' },
  telegram: { service: 'scout-telegram-bot', account: 'agentdevlog' },
} as const satisfies Record<string, KeychainItem>;

export type Security = (args: string[]) => string;
const security: Security = (args) => {
  // SCOUT_KEYCHAIN=off makes every item "missing". Tests that start the scout as a child process set it, so none touches the real Keychain.
  if (process.env.SCOUT_KEYCHAIN === 'off') throw new Error('the Keychain is switched off (SCOUT_KEYCHAIN=off)');
  return execFileSync('security', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
};

let defaultRunner: Security = security;
/** Replaces the default `security` runner. For tests, so none of them touches the real Keychain. */
export function setSecurityRunner(r: Security = security): void {
  defaultRunner = r;
}

/** The item's raw text. Throws when `security` fails (exit 44 means no such item); callers decide what that means. */
export function keychainGet(item: KeychainItem, run: Security = (a) => defaultRunner(a)): string {
  return run(['find-generic-password', '-s', item.service, '-a', item.account, '-w']);
}

/** The item's trimmed text, or null when it is missing, unreadable or empty. */
export function readSecret(item: KeychainItem, run?: Security): string | null {
  try {
    return keychainGet(item, run).trim() || null;
  } catch {
    return null;
  }
}

const warned = new Set<string>();
export function resetEnvWarnings(): void {
  warned.clear();
}

/** One line per variable per run, naming the variable and nothing else. */
export function warnEnvSecret(name: string): void {
  if (warned.has(name)) return;
  warned.add(name);
  console.warn(`warning: ${name} is set in the environment; move it to the Keychain and delete it from the .env file (docs/how-to/use-the-youtube-api.md)`);
}

export type ItemReader = (item: KeychainItem) => string;

/** The env value when set (with the warning), else the Keychain item's trimmed text, else ''. */
export function secretOr(envValue: string | undefined, envName: string, item: KeychainItem, read: ItemReader = (i) => keychainGet(i)): string {
  if (envValue) {
    warnEnvSecret(envName);
    return envValue;
  }
  try {
    return read(item).trim();
  } catch {
    return '';
  }
}

export interface SecretItems {
  client: KeychainItem;
  key: KeychainItem;
  telegram: KeychainItem;
}

const asItem = (v: unknown): KeychainItem | undefined => {
  const o = v as { service?: unknown; account?: unknown } | null | undefined;
  return o && typeof o.service === 'string' && typeof o.account === 'string' ? { service: o.service, account: o.account } : undefined;
};

/**
 * The Keychain items for this channel. The channel's config.json may name its own OAuth client and API key under
 * channel.keychain.youtube.client and .key ({ service, account }); the default is the shared items.
 */
export function secretItems(ch?: Channel): SecretItems {
  let named: { client?: unknown; key?: unknown } = {};
  if (ch) {
    const file = join(ch.configDir, '..', 'config.json');
    try {
      if (existsSync(file)) named = JSON.parse(readFileSync(file, 'utf8'))?.channel?.keychain?.youtube ?? {};
    } catch {
      named = {};
    }
  }
  return { client: asItem(named.client) ?? SHARED_ITEMS.client, key: asItem(named.key) ?? SHARED_ITEMS.key, telegram: SHARED_ITEMS.telegram };
}
