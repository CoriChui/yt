import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'yaml';
import { DEFAULT_CHANNEL, activeChannel, configFile } from '../channel.js';
import type { PartKey, StrangerKey } from './types.js';

/** The idea score's numbers (the channel's idea.yaml). Every one carries the reason it is set that way. */
export interface IdeaConfig {
  weights: Record<PartKey, { weight: number; kind: 'code' | 'judge'; reason: string }>;
  smallChannel: { min: number; max: number; reason: string };
  winnerX: { value: number; reason: string };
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
  reportsDir: string;
}

const PARTS: PartKey[] = ['demand', 'breakout', 'competition', 'trend', 'influence', 'packaging', 'impact', 'feasibility'];
const NEEDS_REASON = ['smallChannel', 'winnerX', 'thin', 'tieGap', 'trendDays', 'breakoutScale', 'staleDays', 'genericWords', 'minChecked', 'buildBufferDays', 'verdict', 'stranger', 'decay', 'subsPer1k'] as const;
const MIN_CODE = 60;
export const ALL_STRANGER_KEYS: StrangerKey[] = ['oneLine', 'familiar', 'stake', 'visual', 'filmable'];

const hasReason = (v: unknown) => typeof (v as { reason?: unknown })?.reason === 'string' && (v as { reason: string }).reason.trim() !== '';

/** The active channel's idea.yaml. */
export const defaultIdeaConfig = (): string => configFile('idea');

/**
 * Where a channel's idea reports go when idea.yaml has no reportsDir: its own ideas folder, the same one
 * `yt channel path ideas` prints. Agent Devlog keeps the old shared folder while its own is absent and the old one exists.
 */
export function defaultReportsDir(channel: string, home = homedir()): string {
  const own = join(home, 'Movies', 'yt', 'channels', channel, 'ideas');
  const old = join(home, 'Movies', 'yt', 'ideas');
  return channel === DEFAULT_CHANNEL && !existsSync(own) && existsSync(old) ? old : own;
}

export function loadIdeaConfig(file = defaultIdeaConfig(), home = homedir(), channel = activeChannel().id): IdeaConfig {
  const c = parse(readFileSync(file, 'utf8')) as IdeaConfig;
  for (const k of PARTS) {
    const w = c.weights?.[k];
    if (!w || typeof w.weight !== 'number') throw new Error(`${file}: weights.${k} is missing`);
    if (!hasReason(w)) throw new Error(`${file}: weights.${k} has no reason`);
  }
  for (const k of NEEDS_REASON) if (!hasReason(c[k])) throw new Error(`${file}: ${k} has no reason`);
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
