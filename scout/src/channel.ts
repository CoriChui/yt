import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

type Env = Record<string, string | undefined>;

export const SCOUT_ROOT = resolve(import.meta.dirname, '..');
export const DEFAULT_CHANNEL = 'agent-devlog';
const ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/;

export interface Channel {
  id: string;
  /** Folder holding this channel's channels.yaml, sources.yaml, idea.yaml and events.yaml. */
  configDir: string;
  dataDir: string;
  /** channels/<id>/channel.env: gitignored, holds the channel's ids and thread numbers (never secrets). */
  envFile: string;
  /** The arguments with `--channel <id>` removed. */
  argv: string[];
}

/** The channel ids: folders under channels/ that hold a config.json, sorted. */
export function listChannels(root = SCOUT_ROOT): string[] {
  const dir = join(root, '..', 'channels');
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && existsSync(join(dir, e.name, 'config.json')))
    .map((e) => e.name)
    .sort();
}

/** Takes `--channel <id>` or `--channel=<id>` out of argv. The last one wins. */
function takeFlag(argv: string[]): { id: string | undefined; rest: string[] } {
  const rest: string[] = [];
  let id: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--channel') {
      const v = argv[i + 1];
      if (v === undefined || v.startsWith('--')) throw new Error('--channel needs a channel id');
      id = v;
      i++;
    } else if (a.startsWith('--channel=')) {
      id = a.slice('--channel='.length);
      if (!id) throw new Error('--channel needs a channel id');
    } else rest.push(a);
  }
  return { id, rest };
}

/**
 * Picks the channel: `--channel <id>` beats `YT_CHANNEL` beats agent-devlog. An unknown id throws and lists the known ones.
 * Data goes to data/<id>/; agent-devlog keeps using the old data/ folder until data/agent-devlog/scout.db exists.
 */
export function resolveChannel(argv: string[], env: Env, root = SCOUT_ROOT): Channel {
  const { id: flag, rest } = takeFlag(argv);
  const id = flag ?? (env.YT_CHANNEL?.trim() || DEFAULT_CHANNEL);
  if (!ID_PATTERN.test(id)) throw new Error(`channel ${JSON.stringify(id)} is not a valid channel id (lowercase letters, digits and dashes)`);
  const known = listChannels(root);
  if (!known.includes(id)) throw new Error(`channel "${id}" is not a known channel (known: ${known.join(', ') || 'none'})`);
  const dir = join(root, '..', 'channels', id);
  // SCOUT_DATA_ROOT moves the whole data folder, so a test run never writes into the foundation's scout/data.
  const dataRoot = env.SCOUT_DATA_ROOT?.trim() || join(root, 'data');
  const own = join(dataRoot, id);
  const dataDir = id === DEFAULT_CHANNEL && !existsSync(join(own, 'scout.db')) ? dataRoot : own;
  return { id, configDir: join(dir, 'scout'), dataDir, envFile: join(dir, 'channel.env'), argv: rest };
}

/** KEY=VALUE lines; `#` comments, an `export ` prefix and one pair of quotes are accepted. Lines that do not parse are skipped. */
function parseEnv(text: string): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  for (const raw of text.split('\n')) {
    const m = raw.trim().match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    let v = m[2].trim();
    if (v.length >= 2 && (v[0] === '"' || v[0] === "'") && v.endsWith(v[0])) v = v.slice(1, -1);
    out.push([m[1], v]);
  }
  return out;
}

/**
 * Env keys that belong to one channel: its account, Telegram thread, budget and data folder. A DATA_DIR inherited from
 * scout/.env is agent-devlog's, so another channel would write into agent-devlog's db; its own channel.env may set one.
 */
const CHANNEL_OWNED = ['OWN_CHANNEL_ID', 'TELEGRAM_THREAD_ID', 'YT_DAILY_BUDGET', 'DATA_DIR'];

let active: Channel | null = null;
let warnedDataDir = false;

/** Tests set the channel the default paths follow; null goes back to reading process.argv and the env (and the DATA_DIR warning). */
export function setActiveChannel(ch: Channel | null): void {
  active = ch;
  if (!ch) warnedDataDir = false;
}

/** The channel this run is for. Resolved once from process.argv and the env unless applyChannel or setActiveChannel set it. */
export function activeChannel(): Channel {
  active ??= resolveChannel(process.argv.slice(2), process.env);
  return active;
}

/**
 * Makes `ch` the channel of this run: loads its channel.env into process.env (never over a value already set, and never
 * printed) and points DATA_DIR at its data folder unless DATA_DIR is set. SCOUT_DATA_ROOT beats any DATA_DIR, so a test
 * run never writes into the real scout/data. A DATA_DIR that is not the channel's folder gets one warning on stderr.
 * Call once, before the config is read.
 */
export function applyChannel(ch: Channel): void {
  active = ch;
  // Until the old values leave scout/.env, they belong to agent-devlog: another channel never inherits them.
  if (ch.id !== DEFAULT_CHANNEL) for (const k of CHANNEL_OWNED) delete process.env[k];
  if (existsSync(ch.envFile)) {
    for (const [k, v] of parseEnv(readFileSync(ch.envFile, 'utf8'))) if (process.env[k] === undefined) process.env[k] = v;
  }
  // The channel's daily units (channel.quota in its config.json) are its scout budget, unless the env or its channel.env sets one.
  if (process.env.YT_DAILY_BUDGET === undefined) {
    try {
      const quota = JSON.parse(readFileSync(join(ch.configDir, '..', 'config.json'), 'utf8'))?.channel?.quota;
      if (Number.isInteger(quota) && quota > 0) process.env.YT_DAILY_BUDGET = String(quota);
    } catch { /* no usable config.json: the default budget stays */ }
  }
  const set = process.env.DATA_DIR?.trim();
  const moved = Boolean(process.env.SCOUT_DATA_ROOT?.trim());
  if (set && resolve(set) !== resolve(ch.dataDir) && !warnedDataDir) {
    warnedDataDir = true;
    const effect = moved ? `SCOUT_DATA_ROOT wins, so data goes to ${ch.dataDir}` : `the scout uses it instead of ${ch.dataDir}`;
    console.error(`DATA_DIR is set to ${set}: ${effect}. Leave DATA_DIR unset and the channel picks its own folder.`);
  }
  if (moved || !set) process.env.DATA_DIR = ch.dataDir;
}

/** Where this run keeps its data: DATA_DIR when set, else the active channel's data folder. */
export const dataDir = (): string => process.env.DATA_DIR || activeChannel().dataDir;

/** One of the channel's scout yaml files, by name (sources, channels, idea, events). */
export const configFile = (name: string, ch: Channel = activeChannel()): string => join(ch.configDir, `${name}.yaml`);

/** The Keychain item that holds the channel's analytics refresh token: keychain.scout in its config.json. */
export function keychainNames(ch: Channel = activeChannel()): { service: string; account: string } {
  const file = join(ch.configDir, '..', 'config.json');
  let entry: { service?: unknown; account?: unknown } | undefined;
  try {
    entry = JSON.parse(readFileSync(file, 'utf8'))?.channel?.keychain?.scout;
  } catch {
    entry = undefined;
  }
  if (typeof entry?.service === 'string' && typeof entry.account === 'string') return { service: entry.service, account: entry.account };
  if (ch.id === DEFAULT_CHANNEL) return { service: 'agent-devlog-scout', account: 'youtube-analytics' };
  throw new Error(`${file} has no channel.keychain.scout (service and account) for the sign-in`);
}
