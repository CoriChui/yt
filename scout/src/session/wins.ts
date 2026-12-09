import { getDb } from '../db.js';

/** How many days either side of a change are compared. */
export const WINDOW_DAYS = 3;
/** Adjusted lift at or above this is a win; at or below its inverse, a loss. In between is flat. */
export const LIFT_WIN = 1.5;
export const LIFT_LOSS = 1 / LIFT_WIN;
/** Each side needs this many readings, this many hours between the first and last, and (before side) this many views gained. */
export const MIN_SNAPS = 3;
export const MIN_WINDOW_H = 12;
export const MIN_VIEWS = 100;
/** Videos of the same channel and kind that must have readings over both windows' ages. */
export const MIN_PEERS = 3;

const H = 3600_000;
const DAY = 24 * H;

export interface Reading {
  t: number;
  views: number;
}

/** Views per hour between two moments, reading cumulative views as a straight line between readings. Null when a moment falls outside the readings. */
export function rateBetween(snaps: Reading[], from: number, to: number): number | null {
  if (snaps.length < 2 || to <= from) return null;
  const eps = 1000;
  if (from < snaps[0].t - eps || to > snaps[snaps.length - 1].t + eps) return null;
  const at = (t: number): number => {
    if (t <= snaps[0].t) return snaps[0].views;
    for (let i = 1; i < snaps.length; i++) {
      if (t <= snaps[i].t) {
        const a = snaps[i - 1];
        const b = snaps[i];
        return b.t === a.t ? b.views : a.views + ((b.views - a.views) * (t - a.t)) / (b.t - a.t);
      }
    }
    return snaps[snaps.length - 1].views;
  };
  return (at(to) - at(from)) / ((to - from) / H);
}

export interface Side {
  /** views per hour over the window */
  rate: number;
  views: number;
  snaps: number;
  hours: number;
  /** the window's ends as the video's age in hours */
  fromAge: number;
  toAge: number;
}

export type Verdict = 'win' | 'loss' | 'flat' | 'too-small';

export interface PackagingWin {
  changeId: number;
  videoId: string;
  channelId: string;
  at: string;
  kind: 'title' | 'thumbnail' | 'both';
  oldTitle: string | null;
  newTitle: string | null;
  oldThumbUrl: string | null;
  newThumbUrl: string | null;
  ageDays: number;
  before: Side | null;
  after: Side | null;
  peers: number;
  /** what the peers' rate did over the same ages (after / before): the decay the video would have had anyway */
  expected: number | null;
  /** (after / before) / expected: above 1 means the video did better than normal decay */
  lift: number | null;
  verdict: Verdict;
  note: string;
}

interface ChangeRow {
  id: number; video_id: string; at: string; prev_at: string | null; kind: 'title' | 'thumbnail' | 'both';
  old_title: string | null; new_title: string | null; old_thumb_url: string | null; new_thumb_url: string | null;
  channel_id: string; published_at: string; is_short: number;
}

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

function side(snaps: Reading[], from: number, to: number, published: number): Side | null {
  const inside = snaps.filter((s) => s.t >= from && s.t <= to);
  if (!inside.length) return null;
  const a = inside[0];
  const b = inside[inside.length - 1];
  const hours = (b.t - a.t) / H;
  return {
    rate: hours > 0 ? (b.views - a.views) / hours : 0, views: b.views - a.views, snaps: inside.length, hours,
    fromAge: (a.t - published) / H, toAge: (b.t - published) / H,
  };
}

const sideProblem = (s: Side | null, name: string, needViews: boolean): string | null => {
  if (!s || s.snaps < MIN_SNAPS) return `${name} side has ${s?.snaps ?? 0} readings, needs ${MIN_SNAPS}`;
  if (s.hours < MIN_WINDOW_H) return `${name} side spans ${s.hours.toFixed(0)}h, needs ${MIN_WINDOW_H}h`;
  if (needViews && s.views < MIN_VIEWS) return `${name} side gained ${s.views} views, needs ${MIN_VIEWS}`;
  return null;
};

/**
 * Every recorded title or thumbnail change with views per hour in the 3 days before and after it, and a verdict. Views per hour
 * always falls as a video ages, so the raw before and after are not compared directly. The same ages are read on the channel's other
 * videos of the same kind (Short or long): the median of their after/before ratio is the decay to expect, and the lift is the
 * video's own ratio divided by that. The change happened between two readings (prev_at and at); that gap is left out of both sides.
 * A neighbouring change on the same video also ends a window. Fewer than 3 readings on a side, under 12h, under 100 views before,
 * or under 3 comparable peers gives "too-small" and no verdict.
 */
export function packagingWins(now: Date, opts: { sinceDays?: number; windowDays?: number } = {}): PackagingWin[] {
  const db = getDb();
  const win = (opts.windowDays ?? WINDOW_DAYS) * DAY;
  const since = opts.sinceDays ? now.getTime() - opts.sinceDays * DAY : 0;
  const rows = db
    .prepare(
      `SELECT c.id, c.video_id, c.at, c.prev_at, c.kind, c.old_title, c.new_title, c.old_thumb_url, c.new_thumb_url,
              v.channel_id, v.published_at, COALESCE(v.is_short, 0) is_short
       FROM packaging_changes c JOIN videos v ON v.id = c.video_id ORDER BY c.at`,
    )
    .all() as ChangeRow[];
  const snapStmt = db.prepare(`SELECT at, views FROM snapshots WHERE video_id = ? ORDER BY at`);
  const readings = new Map<string, Reading[]>();
  const readingsOf = (id: string): Reading[] => {
    let r = readings.get(id);
    if (!r) {
      r = (snapStmt.all(id) as Array<{ at: string; views: number }>).map((s) => ({ t: new Date(s.at).getTime(), views: s.views }));
      readings.set(id, r);
    }
    return r;
  };
  const peerStmt = db.prepare(`SELECT id, published_at FROM videos WHERE channel_id = ? AND id != ? AND COALESCE(is_short, 0) = ?`);

  const out: PackagingWin[] = [];
  for (const c of rows) {
    const at = new Date(c.at).getTime();
    if (at < since) continue;
    const published = new Date(c.published_at).getTime();
    const prevAt = c.prev_at ? new Date(c.prev_at).getTime() : null;
    const own = readingsOf(c.video_id);
    const others = rows.filter((r) => r.video_id === c.video_id && r.id !== c.id);
    const earlier = others.filter((r) => new Date(r.at).getTime() < at).map((r) => new Date(r.at).getTime());
    const later = others.filter((r) => new Date(r.at).getTime() > at).map((r) => (r.prev_at ? new Date(r.prev_at).getTime() : new Date(r.at).getTime()));

    const base: PackagingWin = {
      changeId: c.id, videoId: c.video_id, channelId: c.channel_id, at: c.at, kind: c.kind,
      oldTitle: c.old_title, newTitle: c.new_title, oldThumbUrl: c.old_thumb_url, newThumbUrl: c.new_thumb_url,
      ageDays: (at - published) / DAY, before: null, after: null, peers: 0, expected: null, lift: null, verdict: 'too-small', note: '',
    };

    if (prevAt === null) {
      out.push({ ...base, note: 'no reading before the change' });
      continue;
    }
    const beforeFrom = Math.max(prevAt - win, ...earlier, 0);
    const afterTo = Math.min(at + win, ...later);
    const before = side(own, beforeFrom, prevAt, published);
    const after = side(own, at, afterTo, published);
    base.before = before;
    base.after = after;

    const problem = sideProblem(before, 'before', true) ?? sideProblem(after, 'after', false);
    if (problem) {
      out.push({ ...base, note: problem });
      continue;
    }

    const ratios: number[] = [];
    for (const p of peerStmt.all(c.channel_id, c.video_id, c.is_short) as Array<{ id: string; published_at: string }>) {
      const ps = readingsOf(p.id);
      const pub = new Date(p.published_at).getTime();
      const rb = rateBetween(ps, pub + before!.fromAge * H, pub + before!.toAge * H);
      const ra = rateBetween(ps, pub + after!.fromAge * H, pub + after!.toAge * H);
      if (rb !== null && ra !== null && rb > 0) ratios.push(ra / rb);
    }
    base.peers = ratios.length;
    if (ratios.length < MIN_PEERS) {
      out.push({ ...base, note: `only ${ratios.length} peer video${ratios.length === 1 ? '' : 's'} (same channel and kind) with readings over the same ages, needs ${MIN_PEERS}` });
      continue;
    }
    const expected = median(ratios);
    if (!(expected > 0)) {
      out.push({ ...base, note: 'the peers show no views in the later window, so there is no decay curve to compare with' });
      continue;
    }
    const lift = after!.rate / before!.rate / expected;
    out.push({
      ...base, expected, lift,
      verdict: lift >= LIFT_WIN ? 'win' : lift <= LIFT_LOSS ? 'loss' : 'flat',
      note: `${ratios.length} peers`,
    });
  }
  return out;
}

const perHour = (s: Side | null): string => (s && s.hours > 0 ? `${s.rate.toFixed(1)}/h` : 'n/a');
const clip = (s: string | null, n = 70): string => {
  const t = (s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 3)}...` : t;
};

function what(w: PackagingWin): string {
  const parts: string[] = [];
  if (w.kind !== 'thumbnail') parts.push(`title "${clip(w.oldTitle)}" -> "${clip(w.newTitle)}"`);
  if (w.kind !== 'title') parts.push('thumbnail changed');
  return parts.join('; ');
}

/** The report `just wins` prints. */
export function winsReport(rows: PackagingWin[], now: Date): string {
  if (!rows.length) {
    return 'No title or thumbnail change recorded yet. The collector records one when a tracked video\'s title or thumbnail differs from the last reading. It needs a few weeks of daily readings before this means anything (see scout/docs/how-to/packaging-wins.md).\n';
  }
  const count = (v: Verdict) => rows.filter((r) => r.verdict === v).length;
  const out = [
    `${rows.length} change${rows.length === 1 ? '' : 's'}: ${count('win')} win, ${count('loss')} loss, ${count('flat')} flat, ${count('too-small')} too small to judge.`,
    `Lift is views per hour after the change over before, divided by what the channel's other videos of the same kind did over the same ages. Win at ${LIFT_WIN}x or more, loss at ${LIFT_LOSS.toFixed(2)}x or less. Windows are ${WINDOW_DAYS} days.`,
    '',
  ];
  for (const w of [...rows].sort((a, b) => b.at.localeCompare(a.at))) {
    const ago = Math.round((now.getTime() - new Date(w.at).getTime()) / DAY);
    const head = `${w.verdict === 'too-small' ? 'too small' : w.verdict} v:${w.videoId} · seen ${ago}d ago, day ${w.ageDays.toFixed(1)} of the video · ${what(w)}`;
    const nums = w.lift !== null
      ? `   before ${perHour(w.before)}, after ${perHour(w.after)} raw · peers expected ${w.expected!.toFixed(2)}x · lift ${w.lift.toFixed(1)}x (${w.peers} peers)`
      : `   not judged: ${w.note}`;
    out.push(head, nums);
    if (w.kind !== 'title' && (w.oldThumbUrl || w.newThumbUrl)) out.push(`   thumbnail url ${w.oldThumbUrl ?? '?'} -> ${w.newThumbUrl ?? '?'} (the url stays the same, the image behind it changes)`);
  }
  return out.join('\n') + '\n';
}

/** The short list the evidence pack carries for packaging work: wins and losses only, plus how many were too small. */
export function winsPackLines(rows: PackagingWin[], max = 10): string[] {
  const judged = rows.filter((r) => r.verdict === 'win' || r.verdict === 'loss').sort((a, b) => b.at.localeCompare(a.at)).slice(0, max);
  const small = rows.filter((r) => r.verdict === 'too-small').length;
  const lines = judged.map((w) => `- v:${w.videoId} · ${w.verdict} ${w.lift!.toFixed(1)}x · day ${w.ageDays.toFixed(1)} · ${what(w)} · ${perHour(w.before)} before, ${perHour(w.after)} after (raw) · ${w.peers} peers`);
  if (small) lines.push(`- ${small} more change${small === 1 ? '' : 's'} recorded, too small to judge yet`);
  return lines;
}
