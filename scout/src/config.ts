import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { configFile } from './channel.js';

export interface Config {
  ytKey: string;
  ytDailyBudget: number;
  tgToken: string;
  tgChatId: string;
  tgThreadId: string;
  ownChannelId: string;
  googleClientId: string;
  googleClientSecret: string;
  githubToken: string;
  tz: string;
  /** ISO country code for the holidays feed; empty by default so no country is committed anywhere. */
  holidayCountry: string;
  digestMinRank: number;
  dryRun: boolean;
}

type Env = Record<string, string | undefined>;

const num = (v: string | undefined, d: number): number => {
  const n = Number(v);
  return v !== undefined && v !== '' && Number.isFinite(n) ? n : d;
};

const machineZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';

/** The time zone defaults to the machine's own (else UTC), so the code never names a place; TZ_SCOUT overrides it. */
export function readConfig(env: Env = process.env, argv: string[] = process.argv, systemZone = machineZone()): Config {
  const tgToken = env.TELEGRAM_BOT_TOKEN ?? '';
  return {
    ytKey: env.YOUTUBE_API_KEY ?? '',
    ytDailyBudget: num(env.YT_DAILY_BUDGET, 5000),
    tgToken,
    tgChatId: env.TELEGRAM_GROUP_CHAT_ID ?? '',
    tgThreadId: env.TELEGRAM_THREAD_ID ?? '',
    ownChannelId: env.OWN_CHANNEL_ID ?? '',
    googleClientId: env.GOOGLE_OAUTH_CLIENT_ID ?? '',
    googleClientSecret: env.GOOGLE_OAUTH_CLIENT_SECRET ?? '',
    githubToken: env.GITHUB_TOKEN ?? '',
    tz: env.TZ_SCOUT || systemZone || 'UTC',
    holidayCountry: (env.EVENTS_HOLIDAY_COUNTRY ?? '').trim().toUpperCase(),
    digestMinRank: num(env.DIGEST_MIN_RANK, 9),
    dryRun: !tgToken || argv.includes('--dry-run'),
  };
}

/** The one shared OAuth client item in the login Keychain (the same item tools/youtube/lib/client.mjs reads). */
export const OAUTH_CLIENT_ITEM = { service: 'youtube-oauth-client', account: 'agentdevlog' };

export type ClientReader = () => string;

/** Reads the item's JSON text with `security`. The value is returned to the caller only, never printed. */
const keychainClientText: ClientReader = () =>
  execFileSync('security', ['find-generic-password', '-s', OAUTH_CLIENT_ITEM.service, '-a', OAUTH_CLIENT_ITEM.account, '-w'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });

let defaultReader: ClientReader = keychainClientText;
/** Replaces the default Keychain reader. For tests, so none of them touches the real Keychain. */
export function setClientReader(r: ClientReader = keychainClientText): void {
  defaultReader = r;
}

/** The id and secret from the item's JSON ({ installed | web: { client_id, client_secret } }), or null. */
export function parseOAuthClient(raw: string): { id: string; secret: string } | null {
  try {
    const d = JSON.parse(raw) as { installed?: Record<string, string>; web?: Record<string, string> };
    const c = d.installed ?? d.web;
    return c?.client_id && c?.client_secret ? { id: c.client_id, secret: c.client_secret } : null;
  } catch {
    return null;
  }
}

/**
 * Fills the Google OAuth client id and secret from the Keychain item when the env did not set both. Env wins.
 * Returns whether the config now has both. A missing or unreadable item leaves the config as it was.
 */
export function loadOAuthClient(cfg: Config = config, read: ClientReader = (): string => defaultReader()): boolean {
  if (cfg.googleClientId && cfg.googleClientSecret) return true;
  let c: { id: string; secret: string } | null = null;
  try {
    c = parseOAuthClient(read());
  } catch {
    c = null;
  }
  if (!c) return false;
  cfg.googleClientId = c.id;
  cfg.googleClientSecret = c.secret;
  return true;
}

/** Same as loadOAuthClient, but throws a message that names the Keychain item when there is no client. */
export function needOAuthClient(cfg: Config = config, read: ClientReader = (): string => defaultReader()): void {
  if (loadOAuthClient(cfg, read)) return;
  throw new Error(
    `no Google OAuth client: set GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET in .env, or save the client JSON in the Keychain (item ${OAUTH_CLIENT_ITEM.service}, account ${OAUTH_CLIENT_ITEM.account}); see docs/how-to/use-the-youtube-api.md`,
  );
}

/** Live config. Mutable so tests can adjust single values. */
export const config: Config = readConfig();

export interface ChannelEntry {
  id: string;
  label: string;
  tags?: string[];
}

export interface Feed {
  name: string;
  url: string;
  tier: 'top' | 'normal';
}

export interface HfConfig {
  /** Drop repos with fewer likes. */
  minLikes: number;
  modelLimit: number;
  spaceLimit: number;
  /** Drop repos not modified within this many days. */
  windowDays: number;
  /** Skip models whose base-model relation is one of these, unless the base model is from the same org. */
  skipRelations: string[];
  skipTags: string[];
}

export interface WikipediaConfig {
  project: string;
  pages: string[];
  baselineDays: number;
  minViews: number;
  minRatio: number;
  minZ: number;
  reason: string;
}

export interface Sources {
  discoveryQueries: string[];
  subreddits: string[];
  feeds: Feed[];
  hnMinPoints: number;
  huggingface?: HfConfig;
  wikipedia?: WikipediaConfig;
}

function readYaml(path: string): Record<string, unknown> {
  return (parse(readFileSync(path, 'utf8')) as Record<string, unknown>) ?? {};
}

export const HF_DEFAULTS: HfConfig = {
  minLikes: 50,
  modelLimit: 50,
  spaceLimit: 30,
  windowDays: 7,
  skipRelations: ['finetune', 'adapter', 'quantized', 'merge'],
  skipTags: ['not-for-all-audiences', 'nsfw', 'gguf'],
};

function loadWikipedia(raw: unknown): WikipediaConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const w = raw as Record<string, unknown>;
  return {
    project: String(w.project ?? 'en.wikipedia'),
    pages: ((w.pages as unknown[]) ?? []).map(String),
    baselineDays: Number(w.baselineDays ?? 14),
    minViews: Number(w.minViews ?? 500),
    minRatio: Number(w.minRatio ?? 2),
    minZ: Number(w.minZ ?? 3),
    reason: String(w.reason ?? ''),
  };
}

export function loadSources(path = configFile('sources')): Sources {
  const y = readYaml(path);
  return {
    discoveryQueries: (y.discoveryQueries as string[]) ?? [],
    subreddits: (y.subreddits as string[]) ?? [],
    feeds: (y.feeds as Feed[]) ?? [],
    hnMinPoints: Number(y.hnMinPoints ?? 100),
    huggingface: { ...HF_DEFAULTS, ...((y.huggingface as Partial<HfConfig>) ?? {}) },
    wikipedia: loadWikipedia(y.wikipedia),
  };
}

export function loadChannels(path = configFile('channels')): ChannelEntry[] {
  return ((readYaml(path).channels as ChannelEntry[]) ?? []).filter((c) => c && c.id);
}
