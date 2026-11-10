import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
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
      weightsVersion: string;
      outlook: Outlook;
    }
  | { type: 'pick' | 'unpick'; at: string; pitchId: string };

export function ledgerFile(dataDir = process.env.DATA_DIR ?? 'data'): string {
  return join(dataDir, 'forecasts.jsonl');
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

export function weightsVersion(cfg: IdeaConfig): string {
  return createHash('sha1').update(JSON.stringify(cfg.weights)).digest('hex').slice(0, 8);
}
