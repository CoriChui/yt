import { readFileSync } from 'node:fs';
import { parse } from 'yaml';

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

export interface Sources {
  discoveryQueries: string[];
  subreddits: string[];
  feeds: Feed[];
  hnMinPoints: number;
  huggingface?: HfConfig;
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
  skipTags: ['not-for-all-audiences', 'nsfw'],
};

export function loadSources(path = 'config/sources.yaml'): Sources {
  const y = readYaml(path);
  return {
    discoveryQueries: (y.discoveryQueries as string[]) ?? [],
    subreddits: (y.subreddits as string[]) ?? [],
    feeds: (y.feeds as Feed[]) ?? [],
    hnMinPoints: Number(y.hnMinPoints ?? 100),
    huggingface: { ...HF_DEFAULTS, ...((y.huggingface as Partial<HfConfig>) ?? {}) },
  };
}

export function loadChannels(path = 'config/channels.yaml'): ChannelEntry[] {
  return ((readYaml(path).channels as ChannelEntry[]) ?? []).filter((c) => c && c.id);
}
