// Ranks each reading against the channel's own earlier long videos at the same reading age, and says when one is a
// breakout. The ledger is the channel's ranks file (channelPaths(config).ranks), one row per video and label. Pure: the CLI reads and writes
// the file. Nothing here invents a number: a missing reading stays missing and the output says why it is not ranked.
// There is no outside baseline: the scout holds views today, not views at 48 h or 7 d, so any baseline at that age would be
// an estimate dressed as a reading. The breakout mark is only ever set against the channel's own videos.
import { DEFAULT_CHANNEL, rowChannel } from '../../core/lib/channel.mjs';
import { fmtTimeline } from '../../roughcut/lib/timeline.mjs';

const KEYS = ['videoId', 'folder', 'format', 'channel', 'label', 'views', 'viewsSource', 'takenAt', 'publishedAt', 'ageHours', 'timing', 'durationSec'];
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const time = (v) => (typeof v === 'string' && Number.isFinite(Date.parse(v)) ? Date.parse(v) : null);

/** One ledger row from a measure reading (retention.mjs buildReading). */
export function ledgerRow(reading, { folder, format = null, channel = DEFAULT_CHANNEL }) {
  return {
    videoId: reading.videoId,
    folder,
    format: format ?? null,
    channel,
    label: reading.label,
    views: num(reading.live?.views),
    viewsSource: num(reading.live?.views) === null ? null : 'live',
    takenAt: reading.takenAt ?? null,
    publishedAt: reading.publishedAt ?? null,
    ageHours: num(reading.ageHours),
    timing: reading.timing ?? 'on-time',
    durationSec: num(reading.durationSec),
  };
}

/** The rows in the ledger text. Blank lines are skipped; a bad line throws, naming its number. */
export function readRows(text) {
  const rows = [];
  String(text ?? '').split('\n').forEach((line, i) => {
    if (!line.trim()) return;
    let row;
    try {
      row = JSON.parse(line);
    } catch (e) {
      throw new Error(`measure-ranks.jsonl line ${i + 1} is not valid JSON (${e.message})`);
    }
    if (!row || typeof row !== 'object' || typeof row.videoId !== 'string' || typeof row.label !== 'string') {
      throw new Error(`measure-ranks.jsonl line ${i + 1} is not a ledger row (it needs a videoId and a label)`);
    }
    rows.push(row);
  });
  return rows;
}

/** The ledger text with the row added; the same video and label replaces its row, never adds a second. */
export function mergeRow(text, row) {
  const rows = readRows(text);
  const at = rows.findIndex((r) => r.videoId === row.videoId && r.label === row.label);
  if (at >= 0) rows[at] = row;
  else rows.push(row);
  const keep = (r) => Object.fromEntries([...KEYS.filter((k) => k in r).map((k) => [k, r[k]]), ...Object.entries(r).filter(([k]) => !KEYS.includes(k))]);
  return rows.map((r) => JSON.stringify(keep(r))).join('\n') + '\n';
}

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** A row from a reading taken outside its window (late or early). Rows written before timing was kept count as on time. */
const offWindow = (r) => r.timing === 'late' || r.timing === 'early';
/** Only a live public count is comparable. A row written before the live count was kept holds analytics views (days behind). */
const comparable = (r) => r.viewsSource === 'live' && num(r.views) !== null;
const isLong = (r, rank) => num(r.durationSec) !== null && r.durationSec > rank.shortMaxSec;
const mss = (sec) => fmtTimeline(sec).replace(/\.\d+$/, '');

/**
 * Where a row stands. status 'ranked' ({ rank, of, median, ratio, breakout }), 'too-few' ({ have }) or 'not-ranked' ({ why }).
 * Peers are the other rows with the same label that are long, have views and a publish time, and were published earlier
 * than this one, so a later video never changes an earlier one's mark.
 */
export function rankOf(row, rows, rank) {
  if (offWindow(row)) return { status: 'not-ranked', why: `taken at ${row.ageHours ?? 'an unknown number of'} h, so it is ${row.timing === 'early' ? 'an early' : 'a late'} ${age(row.label)} reading, not an on-time one` };
  if (num(row.durationSec) === null) return { status: 'not-ranked', why: "the upload's duration is not known" };
  if (!isLong(row, rank)) return { status: 'not-ranked', why: `${mss(row.durationSec)} is a Short (${rank.shortMaxSec / 60} min or less)` };
  if (row.viewsSource !== 'live') {
    return { status: 'not-ranked', why: num(row.views) === null ? 'no live view count in this reading (the YouTube Data API could not be read)' : `its views are analytics views, days behind, not a live count (read it again: yt measure --label ${row.label})` };
  }
  if (num(row.views) === null) return { status: 'not-ranked', why: 'no views in this reading' };
  const mine = time(row.publishedAt);
  if (mine === null) return { status: 'not-ranked', why: 'the publish time is not known' };
  const peers = rows.filter((r) => rowChannel(r) === rowChannel(row) && r.label === row.label && !offWindow(r) && r.videoId !== row.videoId && isLong(r, rank) && comparable(r) && time(r.publishedAt) !== null && time(r.publishedAt) < mine);
  if (peers.length < rank.minOwn) {
    const earlier = rows.filter((r) => rowChannel(r) === rowChannel(row) && r.videoId !== row.videoId && time(r.publishedAt) !== null && time(r.publishedAt) < mine).length;
    return { status: 'too-few', have: peers.length, earlier };
  }
  const med = median(peers.map((r) => r.views));
  const ratio = med > 0 ? row.views / med : null;
  return {
    status: 'ranked',
    rank: 1 + peers.filter((r) => r.views > row.views).length,
    of: peers.length + 1,
    median: med,
    ratio,
    breakout: med > 0 && row.views >= rank.breakoutX * med,
    outlier: med > 0 && row.views >= rank.outlierX * med,
  };
}

const ordinal = (n) => {
  const t = n % 100;
  if (t >= 11 && t <= 13) return `${n}th`;
  return `${n}${{ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th'}`;
};
const age = (label) => label.replace(/^(\d+)([a-z]+)$/, '$1 $2');
const r2 = (x) => `${+x.toFixed(2)}`;

/** The lines `yt measure` prints for one row. */
export function rankLines(row, result, rank) {
  if (result.status === 'not-ranked') return [`not ranked: ${result.why}`];
  if (result.status === 'too-few' && result.have === 0) return [result.earlier > 0 ? 'no rank yet: no earlier video with enough data' : 'no rank yet: first video of this channel'];
  if (result.status === 'too-few') return [`no rank yet: ${result.have} of ${rank.minOwn} own long videos at ${row.label}`];
  const lines = [
    `rank: ${ordinal(result.rank)} of ${result.of} own long videos at ${age(row.label)}`,
    result.ratio === null
      ? `views ${row.views} against a median of ${r2(result.median)}: no ratio`
      : `views ${row.views} against a median of ${r2(result.median)}: ${r2(result.ratio)}x`,
  ];
  if (result.breakout) {
    lines.push(row.format
      ? `breakout: make the next video in the same shape (format ${row.format})`
      : 'breakout: make the next video in the same shape; no format in video.json yet, ask the owner for one');
  }
  if (result.outlier && !result.breakout) lines.push(`outlier: ${r2(result.ratio)}x our own median at ${row.label} (R100); write down why it worked`);
  return lines;
}

/** The whole table (one channel's rows when `channel` is given): every ranked video, then the count and median ratio per format. */
export function rankTable(allRows, rank, channel = null) {
  const rows = channel ? allRows.filter((r) => rowChannel(r) === channel) : allRows;
  const ranked = rows.map((row) => ({ row, result: rankOf(row, rows, rank) })).filter((x) => x.result.status === 'ranked');
  if (!ranked.length) return [`no video is ranked yet (a reading needs ${rank.minOwn} earlier long videos at its label)`];
  const lines = ['video  label  views  ratio  format  breakout'];
  for (const { row, result } of ranked) {
    lines.push(`${row.folder}  ${row.label}  ${row.views}  ${result.ratio === null ? 'no ratio' : `${r2(result.ratio)}x`}  ${row.format ?? 'no format'}  ${result.breakout ? 'breakout' : result.outlier ? 'outlier' : '-'}`);
  }
  const formats = [...new Set(ranked.map((x) => x.row.format ?? 'no format'))];
  lines.push('by format:');
  for (const f of formats) {
    const mine = ranked.filter((x) => (x.row.format ?? 'no format') === f);
    const ratios = mine.filter((x) => x.result.ratio !== null).map((x) => x.result.ratio);
    lines.push(`  ${f}: ${mine.length} ranked, ${ratios.length ? `median ratio ${r2(median(ratios))}x` : 'no ratio'}`);
  }
  return lines;
}

/** The 12 month line, or null: the first long video is old enough and no row is a breakout against its own peers. */
export function yearCheck(allRows, rank, now, channel = null) {
  const rows = channel ? allRows.filter((r) => rowChannel(r) === channel) : allRows;
  const long = rows.filter((r) => isLong(r, rank) && comparable(r) && time(r.publishedAt) !== null);
  if (!long.length) return null;
  const first = Math.min(...long.map((r) => time(r.publishedAt)));
  if (now.getTime() - first < rank.checkpointDays * 86400_000) return null;
  if (rows.some((r) => rankOf(r, rows, rank).breakout === true)) return null;
  return '12 months, no breakout: change the format, not the posting rate.';
}
