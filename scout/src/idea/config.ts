import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, relative } from 'node:path';
import { parse } from 'yaml';
import { DEFAULT_CHANNEL, SCOUT_ROOT, activeChannel, configFile } from '../channel.js';
import type { PartKey, StrangerKey } from './types.js';

/** The idea score's numbers (the channel's idea.yaml). Every one carries the reason it is set that way. */
export interface IdeaConfig {
  weights: Record<PartKey, { weight: number; kind: 'code' | 'judge'; reason: string }>;
  smallChannel: { min: number; max: number; reason: string };
  winnerX: { value: number; reason: string };
  /** What counts as a win in "Small channels win"; absent means winnerX and no views floor. A win on a channel whose usual views are under sleepyMedian is named on the report. */
  smallWin?: { minX: number; minViews: number; sleepyMedian: number; reason: string };
  /** Measured views for channels far below the outlook's size, shown as a note when the idea names the word. Never a score. */
  sizeNotes?: { word: string; note: string; reason: string }[];
  thin: { minSmall: number; cap: number; reason: string };
  tieGap: { value: number; reason: string };
  trendDays: { value: number; reason: string };
  breakoutScale: { value: number; reason: string };
  staleDays: { value: number; reason: string };
  genericWords: { words: string[]; reason: string };
  stranger: { maxWords: number; jargon: string[]; /** the stranger checks this channel's scorer must answer, in order; absent means all of them */ checks?: StrangerKey[]; reason: string };
  minChecked: { value: number; reason: string };
  buildBufferDays: { value: number; reason: string };
  verdict: { go: number; change: number; reason: string };
  decay: { points: [number, number][]; reason: string };
  subsPer1k: { low: number; high: number; source: string; reason: string };
  /** What the YouTube sweep keeps as a breakout (`yt scout sweep`). It picks format signals, never a score. */
  sweep: { maxAgeDays: number; minSubs: number; maxSubs: number; minScore: number; minViews: number; reuseDays: number; reason: string };
  reportsDir: string;
}

const PARTS: PartKey[] = ['demand', 'breakout', 'competition', 'trend', 'influence', 'packaging', 'impact', 'feasibility'];
const NEEDS_REASON = ['smallChannel', 'winnerX', 'thin', 'tieGap', 'trendDays', 'breakoutScale', 'staleDays', 'genericWords', 'minChecked', 'buildBufferDays', 'verdict', 'stranger', 'decay', 'subsPer1k', 'sweep'] as const;
const MIN_CODE = 60;
export const ALL_STRANGER_KEYS: StrangerKey[] = ['oneLine', 'familiar', 'stake', 'visual', 'filmable'];

const hasReason = (v: unknown) => typeof (v as { reason?: unknown })?.reason === 'string' && (v as { reason: string }).reason.trim() !== '';

/** The active channel's idea.yaml. */
export const defaultIdeaConfig = (): string => configFile('idea');

const readJson = (file: string): any => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
};
const expandHome = (p: string, home: string): string => (p === '~' ? home : p.startsWith('~/') ? join(home, p.slice(2)) : p);
/** The folder exists and holds something: the same test `yt channel path` uses before it prefers a new folder. */
const holdsSomething = (p: string): boolean => {
  try {
    return statSync(p).isDirectory() ? readdirSync(p).length > 0 : statSync(p).size > 0;
  } catch {
    return false;
  }
};

/**
 * Where a channel's idea reports go when idea.yaml has no reportsDir: the folder `yt channel path ideas` prints.
 * That is channel.paths.ideas in the channel's config.json, else <outputBase>/channels/<id>/ideas (outputBase from the
 * channel's config.json paths, else config/defaults.json). Agent Devlog keeps the old <outputBase>/ideas while its own
 * folder is absent or empty and the old one exists. `root` is the foundation folder.
 */
export function defaultReportsDir(channel: string, home = homedir(), root = join(SCOUT_ROOT, '..')): string {
  const cfg = readJson(join(root, 'channels', channel, 'config.json'));
  const base = expandHome(String(cfg.paths?.outputBase ?? readJson(join(root, 'config', 'defaults.json')).paths?.outputBase ?? '~/Movies/yt'), home);
  const own = expandHome(String(cfg.channel?.paths?.ideas ?? join(base, 'channels', channel, 'ideas')), home);
  const old = join(base, 'ideas');
  return channel === DEFAULT_CHANNEL && !holdsSomething(own) && existsSync(old) ? old : own;
}

export function loadIdeaConfig(file = defaultIdeaConfig(), home = homedir(), channel = activeChannel().id): IdeaConfig {
  const c = parse(readFileSync(file, 'utf8')) as IdeaConfig;
  for (const k of PARTS) {
    const w = c.weights?.[k];
    if (!w || typeof w.weight !== 'number') throw new Error(`${file}: weights.${k} is missing`);
    if (!hasReason(w)) throw new Error(`${file}: weights.${k} has no reason`);
  }
  for (const k of NEEDS_REASON) if (!hasReason(c[k])) throw new Error(`${file}: ${k} has no reason`);
  const sw = c.smallWin;
  if (sw !== undefined) {
    if (!hasReason(sw)) throw new Error(`${file}: smallWin has no reason`);
    for (const key of ['minX', 'minViews', 'sleepyMedian'] as const) if (typeof sw[key] !== 'number') throw new Error(`${file}: smallWin.${key} is missing`);
  }
  for (const n of c.sizeNotes ?? []) if (!n.word || !n.note || !hasReason(n)) throw new Error(`${file}: every sizeNotes entry needs a word, a note and a reason`);
  const checks = c.stranger.checks;
  if (checks !== undefined) {
    if (!Array.isArray(checks) || checks.length === 0 || checks.some((x) => !ALL_STRANGER_KEYS.includes(x))) {
      throw new Error(`${file}: stranger.checks must list some of ${ALL_STRANGER_KEYS.join(', ')}`);
    }
  }
  const total = PARTS.reduce((s, k) => s + c.weights[k].weight, 0);
  if (total !== 100) throw new Error(`${file}: weights add up to ${total}, not 100`);
  const code = PARTS.filter((k) => c.weights[k].kind === 'code').reduce((s, k) => s + c.weights[k].weight, 0);
  if (code < MIN_CODE) throw new Error(`${file}: code parts carry ${code}, at least ${MIN_CODE} needed`);
  const dir = c.reportsDir === undefined ? defaultReportsDir(channel, home) : String(c.reportsDir);
  c.reportsDir = dir === '~' ? home : dir.startsWith('~/') ? join(home, dir.slice(2)) : dir;
  return c;
}

/** The old shared ideas folder (<outputBase>/ideas) of the default channel, which had one before channels; null for any other channel. */
export function legacyIdeasDir(channel: string, home = homedir(), root = join(SCOUT_ROOT, '..')): string | null {
  if (channel !== DEFAULT_CHANNEL) return null;
  const cfg = readJson(join(root, 'channels', channel, 'config.json'));
  const base = expandHome(String(cfg.paths?.outputBase ?? readJson(join(root, 'config', 'defaults.json')).paths?.outputBase ?? '~/Movies/yt'), home);
  return join(base, 'ideas');
}

/**
 * A report path recorded in the forecast ledger, as it can be opened now. A path that exists stays as it is. One that is
 * gone and sits under the old ideas folder maps to the same relative path under `reportsDir` when that file exists
 * (`yt channel migrate` moved the folder). Otherwise it comes back unchanged. Same rule as currentReportPath in
 * tools/core/lib/channel.mjs; recorded paths are never rewritten.
 */
export function currentReportPath(recorded: string, reportsDir: string, legacy: string | null): string {
  if (existsSync(recorded) || !legacy) return recorded;
  const rel = relative(legacy, recorded);
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) return recorded;
  const moved = join(reportsDir, rel);
  return existsSync(moved) ? moved : recorded;
}
