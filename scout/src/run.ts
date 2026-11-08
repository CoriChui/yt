import { config } from './config.js';
import { localDate, isoWeek } from './time.js';
import { currentOutliers } from './yt/watchlist.js';
import { channelsWorthAdding } from './yt/discovery.js';
import { risingSignals } from './hooks/rising.js';
import { collectAll } from './collect.js';
import { passesBar } from './pitch/rank.js';
import { queryPitches, updatePitch } from './pitch/store.js';
import type { Pitch } from './pitch/types.js';
import { shouldAlert } from './out/breakout.js';
import { dueSlot, isSent, markSent } from './out/slots.js';
import { healthAlertText, healthLine } from './out/health.js';
import { formatAlert, formatDigest, formatHealth, formatWeekly, type Direction } from './out/format.js';
import { sendAll } from './out/telegram.js';
import { latestVerdicts } from './session/verdicts.js';

const DAY = 86400_000;

async function stage(name: string, fn: () => Promise<unknown>): Promise<void> {
  try {
    await fn();
  } catch (e) {
    console.error(`[${name}] ${e instanceof Error ? e.message : String(e)}`);
  }
}
/**
 * One 3-hourly pass: collect, breakout check on pitches saved in sessions, health, then any due scheduled
 * message. Pitches are written in a session (docs/how-to/scout-in-a-session.md), not by this pass.
 */
export async function runPass(now = new Date(), opts: { catchUp?: boolean } = {}): Promise<void> {
  await collectAll(now);

  await stage('breakout', () => checkBreakout(now));
  await stage('health', async () => {
    const text = healthAlertText(now);
    if (text) await sendAll(formatHealth(text));
  });
  if (opts.catchUp !== false) await stage('catch-up', () => runCatchUp(now));
}

async function checkBreakout(now: Date): Promise<void> {
  const last = queryPitches(`sent_alert_at IS NOT NULL ORDER BY sent_alert_at DESC LIMIT 1`)[0]?.sentAlertAt ?? null;
  const fresh = queryPitches(`status = 'graded' AND sent_alert_at IS NULL AND created_at >= ? ORDER BY rank DESC`, [
    new Date(now.getTime() - DAY).toISOString(),
  ]);
  const best = fresh.find((p) => shouldAlert(p, last, now));
  if (!best) return;
  const ok = await sendAll(formatAlert(best));
  if (ok && !config.dryRun) updatePitch(best.id, { sentAlertAt: now.toISOString() });
}

/** Top graded pitches of the last 24h that pass the bar. Marks the slot only after a real, successful send. */
export async function runDigest(now = new Date(), slot = localDate(now, config.tz)): Promise<boolean> {
  const verdicts = latestVerdicts();
  const pitches = queryPitches(
    `status = 'graded' AND sent_daily_at IS NULL AND sent_alert_at IS NULL AND created_at >= ? ORDER BY rank DESC`,
    [new Date(now.getTime() - DAY).toISOString()],
  )
    .filter((p) => passesBar(p, config.digestMinRank))
    .filter((p) => verdicts.get(p.id)?.verdict !== 'skipped')
    .slice(0, 5);
  const ok = await sendAll(formatDigest(pitches, healthLine(now)));
  if (ok && !config.dryRun) {
    for (const p of pitches) updatePitch(p.id, { sentDailyAt: now.toISOString() });
    markSent('daily', slot, now);
  }
  return ok;
}

/** Current evidence strength: fresh outlier ratios and rising multiples; evidence that faded counts as 1. */
export function currentStrength(p: Pitch, now: Date): number {
  const ratios = new Map(currentOutliers(0, now).map((o) => [o.videoId, o.ratio]));
  const rising = new Map(risingSignals(now, 200).map((s) => [s.id, s.multiple]));
  let s = 1;
  for (const e of p.evidence) {
    if (e.kind === 'video') s = Math.max(s, ratios.get(e.ref) ?? 1);
    else if (e.tier === 'top' && rising.has(e.ref)) s = Math.max(s, 10);
    else s = Math.max(s, rising.get(e.ref) ?? 1);
  }
  return s;
}

export function weeklyDirection(p: Pitch, current: number): Direction {
  if (current >= 1.2 * p.strength) return 'rising';
  if (current <= 0.8 * p.strength) return 'fading';
  return 'flat';
}

/**
 * The week's sent pitches plus the ones the owner liked or took, minus skipped ones, re-checked with fading
 * ones last, plus discovered channels worth adding.
 */
export async function runWeekly(now = new Date(), slot = isoWeek(now, config.tz)): Promise<boolean> {
  const since = new Date(now.getTime() - 7 * DAY).toISOString();
  const verdicts = latestVerdicts();
  const sent = queryPitches(`(sent_daily_at >= ? OR sent_alert_at >= ?)`, [since, since]);
  const picked = [...verdicts]
    .filter(([, v]) => (v.verdict === 'liked' || v.verdict === 'taken') && v.at >= since)
    .map(([id]) => id);
  const chosen = picked.length ? queryPitches(`id IN (${picked.map(() => '?').join(',')})`, picked) : [];
  const byId = new Map([...sent, ...chosen].map((p) => [p.id, p]));
  const pitches = [...byId.values()]
    .filter((p) => verdicts.get(p.id)?.verdict !== 'skipped')
    .sort((a, b) => (b.rank ?? 0) - (a.rank ?? 0))
    .slice(0, 8);
  const items: Array<{ pitch: Pitch; direction: Direction }> = [];
  for (const p of pitches) items.push({ pitch: p, direction: weeklyDirection(p, currentStrength(p, now)) });
  items.sort((a, b) => Number(a.direction === 'fading') - Number(b.direction === 'fading'));
  const ok = await sendAll(formatWeekly(items, channelsWorthAdding(new Date(since), now)));
  if (ok && !config.dryRun) {
    for (const { pitch } of items) updatePitch(pitch.id, { sentWeeklyAt: now.toISOString(), alreadyMade: pitch.alreadyMade });
    markSent('weekly', slot, now);
  }
  return ok;
}

/** Sends the daily digest or weekly shortlist when its slot is due and unsent (covers a sleeping Mac). */
export async function runCatchUp(now = new Date()): Promise<void> {
  const daily = dueSlot('daily', now, config.tz, (s) => isSent('daily', s));
  if (daily) await runDigest(now, daily);
  const weekly = dueSlot('weekly', now, config.tz, (s) => isSent('weekly', s));
  if (weekly) await runWeekly(now, weekly);
}
