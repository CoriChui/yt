import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { dataDir } from '../channel.js';
import type { IdeaConfig } from './config.js';
import type { Outlook, PartKey } from './types.js';

/**
 * The forecast ledger: every scored idea, picked or not, frozen when it was scored, so the channel's own
 * videos can later show whether the score was right. Append only; one JSON object a line.
 */
export type LedgerRow =
  | {
      type: 'score';
      at: string;
      pitchId: string | null;
      slug: string;
      report: string;
      total: number;
      partial: boolean;
      parts: { key: PartKey; score: number | null; weight: number }[];
      configVersion: string;
      outlook: Outlook;
    }
  | { type: 'pick' | 'unpick'; at: string; pitchId: string };

export function ledgerFile(dir = dataDir()): string {
  return join(dir, 'forecasts.jsonl');
}

export function appendLedger(row: LedgerRow, file = ledgerFile()): void {
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, `${JSON.stringify(row)}\n`);
}

export function readLedger(file = ledgerFile()): LedgerRow[] {
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8').split('\n').flatMap((line) => {
    if (!line.trim()) return [];
    try {
      return [JSON.parse(line) as LedgerRow];
    } catch {
      return [];
    }
  });
}

export function pickedIds(rows: LedgerRow[]): Set<string> {
  const out = new Set<string>();
  for (const r of rows) {
    if (r.type === 'pick') out.add(r.pitchId);
    if (r.type === 'unpick') out.delete(r.pitchId);
  }
  return out;
}

export function latestScore(pitchId: string, rows: LedgerRow[]): Extract<LedgerRow, { type: 'score' }> | null {
  let best: Extract<LedgerRow, { type: 'score' }> | null = null;
  for (const r of rows) if (r.type === 'score' && r.pitchId === pitchId && (!best || r.at > best.at)) best = r;
  return best;
}

/**
 * The pick follows the owner's verdict: `taken` picks the idea, undoing a `taken` verdict unpicks it, other
 * verdicts leave the ledger alone. Called from the verdict commands.
 */
export function recordPick(pitchId: string, verdict: string, now: Date, file = ledgerFile()): void {
  if (verdict === 'taken') appendLedger({ type: 'pick', at: now.toISOString(), pitchId }, file);
  if (verdict === 'undo-taken') appendLedger({ type: 'unpick', at: now.toISOString(), pitchId }, file);
}

/** Every value that changes a score, without the words: reasons, the source line, the reports folder. The sweep filters pick breakouts, not scores; the size notes and the sleepy line are only shown. */
function numbers(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(numbers);
  if (!v || typeof v !== 'object') return v;
  return Object.fromEntries(Object.entries(v).filter(([k]) => !['reason', 'source', 'reportsDir', 'stranger', 'sweep', 'sizeNotes', 'sleepyMedian'].includes(k)).map(([k, x]) => [k, numbers(x)]));
}

/** Which scoring numbers a forecast was made with: a change to any weight or threshold gives a new version. */
export function configVersion(cfg: IdeaConfig): string {
  return createHash('sha1').update(JSON.stringify(numbers(cfg))).digest('hex').slice(0, 8);
}
