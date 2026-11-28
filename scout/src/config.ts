import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { activeChannel, configFile } from './channel.js';
import { SHARED_ITEMS, keychainGet, secretItems, secretOr, warnEnvSecret, type ItemReader, type KeychainItem, type SecretItems } from './secrets.js';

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
    ytDailyBudget: num(env.YT_DAILY_BUDGET, 10000),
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

export type ClientReader = ItemReader;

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
 * Fills the Google OAuth client id and secret from the Keychain item when the env did not set both. Env wins, with a
 * warning that names the variable. Returns whether the config now has both. A missing or unreadable item leaves the
 * config as it was. `item` is the channel's client item (the shared one by default).
 */
export function loadOAuthClient(cfg: Config = config, read: ClientReader = (i) => keychainGet(i), item: KeychainItem = SHARED_ITEMS.client): boolean {
  if (fromKeychain.has(cfg)) return true;
  if (cfg.googleClientId) warnEnvSecret('GOOGLE_OAUTH_CLIENT_ID');
  if (cfg.googleClientSecret) warnEnvSecret('GOOGLE_OAUTH_CLIENT_SECRET');
  if (cfg.googleClientId && cfg.googleClientSecret) return true;
  let c: { id: string; secret: string } | null = null;
  try {
    c = parseOAuthClient(read(item));
  } catch {
    c = null;
  }
  if (!c) return false;
  cfg.googleClientId = c.id;
  cfg.googleClientSecret = c.secret;
  fromKeychain.add(cfg);
  return true;
}

/** Configs whose client came from the Keychain, so a later call does not mistake those values for env ones. */
const fromKeychain = new WeakSet<Config>();

/** Same as loadOAuthClient, but throws a message that names the Keychain item when there is no client. */
export function needOAuthClient(cfg: Config = config, read: ClientReader = (i) => keychainGet(i), item: KeychainItem = secretItems(activeChannel()).client): void {
  if (loadOAuthClient(cfg, read, item)) return;
  throw new Error(
    `no Google OAuth client: save the client JSON in the Keychain (item ${item.service}, account ${item.account}); see docs/how-to/use-the-youtube-api.md`,
  );
}

/** The YouTube API key: YOUTUBE_API_KEY when set (with a warning), else the Keychain item. Returns whether there is one. */
export function loadApiKey(cfg: Config = config, read: ClientReader = (i) => keychainGet(i), item: KeychainItem = secretItems(activeChannel()).key): boolean {
  cfg.ytKey = secretOr(cfg.ytKey, 'YOUTUBE_API_KEY', item, read);
  return Boolean(cfg.ytKey);
}

/** The Telegram bot token: TELEGRAM_BOT_TOKEN when set (with a warning), else the Keychain item. A token turns dry run off unless --dry-run. */
export function loadTelegramToken(cfg: Config = config, read: ClientReader = (i) => keychainGet(i), argv: string[] = process.argv): boolean {
  cfg.tgToken = secretOr(cfg.tgToken, 'TELEGRAM_BOT_TOKEN', SHARED_ITEMS.telegram, read);
  cfg.dryRun = !cfg.tgToken || argv.includes('--dry-run');
  return Boolean(cfg.tgToken);
}

/** Loads every secret the scout uses: API key, Telegram token, OAuth client. Call once at startup, after the channel is applied. */
export function loadSecrets(cfg: Config = config, items: SecretItems = secretItems(activeChannel()), argv: string[] = process.argv): void {
  const read: ClientReader = (i) => keychainGet(i);
  loadApiKey(cfg, read, items.key);
  loadTelegramToken(cfg, read, argv);
  loadOAuthClient(cfg, read, items.client);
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

/** `trends:` in sources.yaml. Every field has a default, so a channel without the block still gets all three parts. */
export interface TrendsConfig {
  charts: {
    regions: string[];
    /** videoCategoryId values; 0 is the chart with no category. */
    categories: number[];
    /** A chart video counts as an outlier from this many times its channel's usual views. */
    minRatio: number;
    /** New channel baselines fetched in one run; about 3 units each. */
    maxBaselines: number;
    everyHours: number;
  };
  network: { cap: number; quietDays: number; checkEveryHours: number; minRatio: number };
  signalSearches: { max: number; live: number; days: number };
}

export const TRENDS_DEFAULTS: TrendsConfig = {
  charts: { regions: ['US', 'GB'], categories: [0, 20, 28, 24, 1], minRatio: 3, maxBaselines: 60, everyHours: 12 },
  network: { cap: 300, quietDays: 60, checkEveryHours: 24, minRatio: 3 },
  signalSearches: { max: 5, live: 10, days: 7 },
};

function loadTrends(raw: unknown): TrendsConfig {
  const t = (raw && typeof raw === 'object' ? raw : {}) as Record<string, Record<string, unknown> | undefined>;
  const d = TRENDS_DEFAULTS;
  const pos = (v: unknown, dflt: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : dflt);
  const list = <T>(v: unknown, dflt: T[], f: (x: unknown) => T): T[] => (Array.isArray(v) ? v.map(f) : dflt);
  return {
    charts: {
      regions: list(t.charts?.regions, d.charts.regions, (x) => String(x).toUpperCase()),
      categories: list(t.charts?.categories, d.charts.categories, (x) => Number(x)).filter((c) => Number.isInteger(c) && c >= 0),
      minRatio: pos(t.charts?.minRatio, d.charts.minRatio),
      maxBaselines: pos(t.charts?.maxBaselines, d.charts.maxBaselines),
      everyHours: pos(t.charts?.everyHours, d.charts.everyHours),
    },
    network: {
      cap: pos(t.network?.cap, d.network.cap),
      quietDays: pos(t.network?.quietDays, d.network.quietDays),
      checkEveryHours: pos(t.network?.checkEveryHours, d.network.checkEveryHours),
      minRatio: pos(t.network?.minRatio, d.network.minRatio),
    },
    signalSearches: {
      max: pos(t.signalSearches?.max, d.signalSearches.max),
      live: pos(t.signalSearches?.live, d.signalSearches.live),
      days: pos(t.signalSearches?.days, d.signalSearches.days),
    },
  };
}

export interface Sources {
  discoveryQueries: string[];
  /** The YouTube sweep's broad searches (`yt scout sweep`), each run for this week and this month. */
  sweepQueries: string[];
  /** Collectors this channel turns off (`collectorsOff` in sources.yaml), so a channel off the tech lane gets no HN or GitHub signals. */
  collectorsOff?: string[];
  subreddits: string[];
  feeds: Feed[];
  hnMinPoints: number;
  huggingface?: HfConfig;
  wikipedia?: WikipediaConfig;
  /** The charts, channel network and signal searches (see TrendsConfig); defaults when the file has no `trends:`. */
  trends?: TrendsConfig;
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

/** The collectors a channel may turn off. The YouTube charts and channel network can be turned off too; the other YouTube ones (watchlist, discovery, own, comments, analytics) always run. */
export const OPTIONAL_COLLECTORS = ['hn', 'reddit', 'github', 'releases', 'huggingface', 'games', 'events', 'wikipedia', 'suggest', 'charts', 'network'];

function loadCollectorsOff(raw: unknown, path: string): string[] {
  const names = ((raw as unknown[]) ?? []).map(String);
  for (const n of names) {
    if (!OPTIONAL_COLLECTORS.includes(n)) {
      throw new Error(`${path}: collectorsOff: "${n}" is not a collector that can be turned off (one of ${OPTIONAL_COLLECTORS.join(', ')})`);
    }
  }
  return names;
}

export function loadSources(path = configFile('sources')): Sources {
  const y = readYaml(path);
  return {
    collectorsOff: loadCollectorsOff(y.collectorsOff, path),
    discoveryQueries: (y.discoveryQueries as string[]) ?? [],
    sweepQueries: ((y.sweepQueries as unknown[]) ?? []).map(String).filter((q) => q.trim() !== ''),
    subreddits: (y.subreddits as string[]) ?? [],
    feeds: (y.feeds as Feed[]) ?? [],
    hnMinPoints: Number(y.hnMinPoints ?? 100),
    huggingface: { ...HF_DEFAULTS, ...((y.huggingface as Partial<HfConfig>) ?? {}) },
    wikipedia: loadWikipedia(y.wikipedia),
    trends: loadTrends(y.trends),
  };
}

export function loadChannels(path = configFile('channels')): ChannelEntry[] {
  return ((readYaml(path).channels as ChannelEntry[]) ?? []).filter((c) => c && c.id);
}
