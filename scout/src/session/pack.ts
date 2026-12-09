import { config } from '../config.js';
import { getDb, getState } from '../db.js';
import { ownAnalytics } from '../yt/analytics.js';
import { localDate, localDateTime, utcOffset } from '../time.js';
import { projectUnitsToday } from '../yt/api.js';
import { currentOutliers } from '../yt/watchlist.js';
import { channelsWorthAdding } from '../yt/discovery.js';
import { WIKI_STATE } from '../hooks/wikipedia.js';
import { risingSignals } from '../hooks/rising.js';
import { newSuggestions } from '../hooks/suggest.js';
import { recentRequests } from '../yt/comments.js';
import { queryPitches } from '../pitch/store.js';
import { latestVerdicts } from './verdicts.js';
import { eventsLine } from '../events/events.js';
import { packagingOutliers } from './outliers.js';
import { packagingWins, winsPackLines } from './wins.js';
import { latestSweep, sweepBreakouts, type Breakout } from './sweep.js';
import { activeChannel } from '../channel.js';
import { loadIdeaConfig } from '../idea/config.js';
import { viewsPerDay } from '../yt/outliers.js';
import { chartRows, chartStatus } from '../yt/charts.js';
import { members } from '../yt/network-store.js';
import { networkFlags, networkStatus } from '../yt/network.js';
import { activeSignalSearches } from '../yt/signal-searches-store.js';
import { TRENDS_DEFAULTS } from '../config.js';
import { buildThemes, genericWords, themeItems, THEME_DAYS } from './themes.js';

const DAY = 86400_000;
/** Lab release feeds post often (hiring, partnerships); cap them so community signals still show. */
const MAX_RELEASES = 6;
const n = (x: number) => x.toLocaleString('en-US');
/** The pack's breakouts section holds this many rows at most. */
const MAX_BREAKOUTS = 40;
const MAX_THEMES = 12;
const MAX_CHART_OUTLIERS = 12;
const MAX_CHART_OTHER = 8;
const MAX_NETWORK = 10;
/** The pack's packaging outliers leave out videos older than a year (the outlook ignores them too). */
const OUTLIER_MAX_AGE_DAYS = 365;

/** One line of plain text for the pack: whitespace collapsed, `|` replaced, cut to `max` with an ellipsis. */
export function oneLine(s: string, max: number): string {
  const t = s.replace(/\s+/g, ' ').replace(/\|/g, '/').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

/** Views per day as pack text, e.g. `12,300/day`. */
const rate = (views: number, publishedAt: string | null, now: Date) => `${n(Math.round(viewsPerDay(views, publishedAt, now)))}/day`;
/** Where a watched video is right now, when the scout holds two readings of it (`viewSpeed`): ` · now +420/h`. */
const speedText = (speed: number | undefined) => (speed && speed > 0 ? ` · now +${n(Math.round(speed))}/h` : '');

const pct = (x: number) => `${Math.round(x * 100)}%`;

/** The private numbers for one of our videos, as pack text; empty when none were pulled. */
function analyticsText(videoId: string): string {
  const a = ownAnalytics(videoId);
  if (!a) return '';
  const parts: string[] = [];
  if (a.impressions) parts.push(`${n(a.impressions)} impressions`);
  if (a.ctr !== null) parts.push(`${(a.ctr * 100).toFixed(1)}% click rate`);
  if (a.avgPct) parts.push(`${Math.round(a.avgPct)}% viewed`);
  if (a.at30 !== null) parts.push(`${pct(a.at30)} still watching at 0:30`);
  parts.push(`+${n(a.subsGained)} subs`);
  if (a.traffic.length) parts.push(a.traffic.map(([s, share]) => `${s} ${pct(share)}`).join(', '));
  return ` · ${parts.join(' · ')}`;
}

/** A note under "Your videos" when the private numbers are missing; null when they are pulled. */
function analyticsNote(): string | null {
  const status = getState('analytics_status');
  if (!status || status === 'not connected') return 'Analytics not connected: see docs/how-to/connect-youtube-analytics.md';
  return status === 'ok' ? null : `Analytics failed: ${oneLine(status, 160)}`;
}

const days = (iso: string | null, now: Date) =>
  iso ? `${Math.max(0, Math.floor((now.getTime() - new Date(iso).getTime()) / DAY))}d old` : 'age unknown';

/** One header line: how many Hugging Face trending models and spaces the scout holds from the last 7 days. */
function hfLine(now: Date): string {
  const rows = getDb()
    .prepare(`SELECT id, first_seen FROM signals WHERE source = 'hf' AND last_seen >= ?`)
    .all(new Date(now.getTime() - 7 * DAY).toISOString()) as Array<{ id: string; first_seen: string }>;
  if (!rows.length) return 'Hugging Face trending: none collected yet';
  const models = rows.filter((r) => r.id.startsWith('hf:model:')).length;
  const fresh = rows.filter((r) => now.getTime() - new Date(r.first_seen).getTime() <= 2 * DAY).length;
  return `Hugging Face trending: ${rows.length} this week (${models} models, ${rows.length - models} spaces), ${fresh} new in the last 48h`;
}

/** What the last Wikipedia pass covered; empty until it has run. */
function wikipediaNote(): string {
  const raw = getState(WIKI_STATE);
  if (!raw) return '';
  try {
    const w = JSON.parse(raw) as { pages: number; flagged: number; failed: number };
    return `. Wikipedia: ${w.pages - w.failed} of ${w.pages} pages read, ${w.flagged} jumped${w.failed ? `, ${w.failed} failed` : ''}`;
  } catch {
    return '';
  }
}

function header(now: Date): string[] {
  const time = localDateTime(now, config.tz);
  const db = getDb();
  const last = db.prepare('SELECT MAX(at) at FROM runs').get() as { at: string | null };
  let collectors = 'collectors: no pass yet';
  if (last.at) {
    const rows = db.prepare('SELECT collector, ok, error FROM runs WHERE at = ? ORDER BY collector').all(last.at) as Array<{
      collector: string; ok: number; error: string | null;
    }>;
    collectors = `collectors (${days(last.at, now).replace(' old', ' ago')}): ${rows
      .map((r) => (r.ok ? (r.error ? `${r.collector} partial (${oneLine(r.error, 80)})` : `${r.collector} ok`) : `${r.collector} failed (${oneLine(r.error ?? '', 80)})`))
      .join(', ')}`;
  }
  return [
    `# Scout pack, ${time} (${utcOffset(now, config.tz)})`,
    '',
    `YouTube ${n(projectUnitsToday(now))}/${n(config.ytDailyBudget)} units today. ${collectors}${wikipediaNote()}`,
    hfLine(now),
    eventsLine(now),
  ];
}

function section(title: string, lines: string[], empty = 'none'): string[] {
  return ['', `## ${title}`, '', ...(lines.length ? lines : [empty])];
}

/** How long a sweep counts as current: the sweep's reuseDays, else a week when idea.yaml cannot be read. */
function sweepReuseDays(): number {
  try {
    return loadIdeaConfig().sweep?.reuseDays ?? 7;
  } catch {
    return 7;
  }
}

/** The themes of the last 14 days: what several separate channels hit, most channels first. */
function themeLines(now: Date): string[] {
  const themes = buildThemes(themeItems(now), { generic: genericWords(), limit: MAX_THEMES });
  if (!themes.length) return [];
  const out = [`${THEME_DAYS} days of breakouts, chart outliers and network flags, grouped by the words their titles share. A theme needs 2 separate channels.`, ''];
  for (const t of themes) {
    const also = t.aliases.length ? ` (also ${t.aliases.join(', ')})` : '';
    out.push(`- ${t.label}${also} · ${t.channels} channels · best ${t.best.ref} ${oneLine(t.best.channel, 30)}: ${oneLine(t.best.title, 70)} · ${n(Math.round(t.best.perDay))}/day · ${n(Math.round(t.perDaySum))}/day together`);
  }
  return out;
}

/** What the charts collector read, and the videos on them: outliers first, then the rest by views per day. */
function chartLines(now: Date): string[] {
  const status = chartStatus();
  if (!status) return ['no chart reading yet (the charts collector has not run, or this channel turned it off)'];
  const cfg = TRENDS_DEFAULTS.charts;
  const ago = `${localDate(new Date(status.at), config.tz)}`;
  const head = `charts read ${ago}: ${status.answered.length ? status.answered.join(', ') : 'none'} answered, ${status.videos} videos, ${status.outliers} outliers, ${n(status.units)} units${status.notes.length ? `. Notes: ${oneLine(status.notes.join('; '), 240)}` : ''}`;
  const rows = chartRows(now, cfg.minRatio);
  const line = (r: (typeof rows)[number]) => {
    const usual = r.ratio === null ? 'no baseline yet' : `${r.ratio.toFixed(1)}x usual`;
    return `- v:${r.videoId} · ${oneLine(r.channelTitle, 40)}: ${oneLine(r.title, 90)} · ${n(r.views)} views · ${rate(r.views, r.publishedAt, now)} · ${usual} · ${r.charts.slice(0, 3).join(', ')}`;
  };
  const outliers = rows.filter((r) => r.isOutlier).slice(0, MAX_CHART_OUTLIERS);
  const rest = rows.filter((r) => !r.isOutlier).slice(0, MAX_CHART_OTHER);
  const out = [head];
  if (outliers.length) out.push('', '### Outliers: well above the channel\'s usual', '', ...outliers.map(line));
  if (rest.length) out.push('', '### On the charts, not outliers', '', ...rest.map(line));
  return out;
}

/** The channel network: how many channels are tracked, and their uploads that beat the channel's usual. */
function networkLines(now: Date): string[] {
  const all = members();
  if (!all.length) return ['no channels in the network yet (they join from sweep breakouts and chart outliers)'];
  const day = now.getTime() - DAY;
  const checked = all.filter((m) => m.lastCheckedAt && Date.parse(m.lastCheckedAt) >= day).length;
  const flags = networkFlags(now, TRENDS_DEFAULTS.network.minRatio).slice(0, MAX_NETWORK);
  const last = networkStatus();
  const lastRun = last ? `; last run ${localDate(new Date(last.at), config.tz)} checked ${last.checked}, ${n(last.units)} units` : '';
  return [
    `${all.length} channels tracked, ${checked} checked in the last day${lastRun}`,
    ...(flags.length ? ['', ...flags.map((f) =>
      `- v:${f.videoId} · ${oneLine(f.channelTitle, 40)}: ${oneLine(f.title, 90)} · ${n(f.views)} views · ${rate(f.views, f.publishedAt, now)}${speedText(f.speed)} · ${f.ratio.toFixed(1)}x usual · ${days(f.publishedAt, now)} · joined via "${oneLine(f.joinedVia, 50)}"`)] : ['', 'no new upload beat its channel\'s usual']),
  ];
}

/** Searches the scout added from what is rising; they live 7 days and never touch sources.yaml. */
function signalSearchLines(now: Date): string[] {
  return activeSignalSearches(now).map((s) =>
    `- ${s.query} · from ${oneLine(s.source.replace(/^signal:/, 'signal '), 60)} · until ${localDate(new Date(s.expiresAt), config.tz)} · discovery ${s.discoveryAt ? 'ran it' : 'not yet'}`);
}

/** The newest sweep's breakouts, best first, under the first search that found each one. */
function breakoutLines(now: Date): string[] {
  const days = sweepReuseDays();
  const s = latestSweep(now);
  // a running sweep has stored nothing yet; one left over 3 hours comes back from latestSweep as failed
  if (s?.status === 'running') {
    return [`sweep running since ${localDateTime(new Date(s.startedAt), config.tz)}; wait for it to exit, then run yt scout --channel ${activeChannel().id} pack`];
  }
  if (!s || now.getTime() - Date.parse(s.startedAt) > days * DAY) {
    return [`no sweep in the last ${days} days (run yt scout --channel ${activeChannel().id} sweep)`];
  }
  const status = `sweep ${localDate(new Date(s.startedAt), config.tz)}, ${s.status}, ${s.kept} breakouts${s.reason ? `, ${oneLine(s.reason, 200)}` : ''}`;
  const groups = new Map<string, Breakout[]>();
  for (const b of sweepBreakouts(s.id).slice(0, MAX_BREAKOUTS)) {
    const q = b.queries[0] ?? 'no search recorded';
    groups.set(q, [...(groups.get(q) ?? []), b]);
  }
  const out = [status];
  for (const [q, list] of groups) {
    out.push('', `### ${oneLine(q, 80)}`, '');
    const perDay = (b: Breakout) => viewsPerDay(b.views, `${b.uploadDate}T00:00:00Z`, now);
    for (const b of [...list].sort((a, c) => perDay(c) - perDay(a))) {
      out.push(`- o:${b.videoId} · ${oneLine(b.channel, 40)} (${n(b.subs)} subs): ${oneLine(b.title, 90)} · ${n(b.views)} views · ${n(Math.round(perDay(b)))}/day · ${b.score.toFixed(1)}x usual · ${b.uploadDate}`);
    }
  }
  return out;
}

/** The evidence pack the session writes pitches from. Every item carries the ref a pitch cites. */
export function buildPack(now: Date): string {
  const db = getDb();
  const out = header(now);

  out.push(...section('Themes this week', themeLines(now), 'none yet: a theme needs 2 separate channels with a breakout, chart outlier or network flag in the last 14 days'));

  out.push(...section('Breakouts on channels under 50k', breakoutLines(now)));

  const perDayOf = (o: { views: number; publishedAt: string }) => viewsPerDay(o.views, o.publishedAt, now);
  const breakouts = [...currentOutliers(3, now)].sort((a, b) => Number(a.isShort) - Number(b.isShort) || perDayOf(b) - perDayOf(a));
  out.push(...section('Breakout videos', breakouts.slice(0, 15).map((o) =>
    `- v:${o.videoId} · ${oneLine(o.channelTitle, 40)}: ${oneLine(o.title, 90)} · ${n(o.views)} views · ${rate(o.views, o.publishedAt, now)}${speedText(o.speed)} · ${o.ratio.toFixed(1)}x usual · ${days(o.publishedAt, now)}${o.isShort ? ' · Short' : ''}`)));

  out.push(...section("On YouTube's charts", chartLines(now)));

  out.push(...section('Channel network', networkLines(now)));

  out.push(...section('Searches added from signals', signalSearchLines(now), 'none right now'));

  out.push(...section('Packaging outliers', packagingOutliers(15, { now, maxAgeDays: OUTLIER_MAX_AGE_DAYS }).map((o) => {
    const from = o.queries.length ? ` · from "${oneLine(o.queries.join('; '), 50)}"` : '';
    return `- o:${o.id} · ${oneLine(o.channel, 40)}: ${oneLine(o.title, 90)} · ${n(o.views)} views · ${o.score.toFixed(1)}x usual · ${o.uploadDate ?? 'date unknown'}${from}`;
  }), 'none yet (run just find-outliers "<search>")'));

  out.push(...section('Packaging changes', winsPackLines(packagingWins(now)), 'none yet: needs a tracked video whose title or thumbnail changed, with 3 readings on each side (just wins)'));

  let releases = 0;
  const rising = risingSignals(now, 200)
    .filter((s) => s.source !== 'release' || ++releases <= MAX_RELEASES)
    .slice(0, 20);
  out.push(...section('Rising signals', rising.map((s) => {
    const why = s.tier === 'top' ? 'major AI lab' : s.source === 'wikipedia' ? `Wikipedia views jumped, ${n(s.score)} yesterday` : s.multiple !== null ? `${s.multiple.toFixed(1)}x usual` : 'new in the chart';
    return `- ${s.id} · ${oneLine(s.title, 100)} · ${why}`;
  })));

  out.push(...section('New search suggestions', newSuggestions(now, 30).map((s) =>
    `- q:${oneLine(s.suggestion, 80)} · from "${oneLine(s.query, 40)}"`)));

  const seen = new Set<string>();
  const requests = recentRequests(now, 100)
    .filter((r) => {
      const key = oneLine(r.text, 300).toLowerCase();
      return !seen.has(key) && !!seen.add(key);
    })
    .slice(0, 15);
  out.push(...section('Viewer requests', requests.map((r) =>
    `- c:${r.id} · on v:${r.videoId} · ${n(r.likes)} likes · ${oneLine(r.text, 160)}`)));

  const own = db
    .prepare('SELECT id, title, published_at, views, likes, comments FROM own_videos ORDER BY published_at DESC LIMIT 10')
    .all() as Array<{ id: string; title: string; published_at: string | null; views: number | null; likes: number | null; comments: number | null }>;
  const planned = new Map(queryPitches('video_id IS NOT NULL').map((p) => [p.videoId, p.packaging]));
  out.push(...section('Your videos', own.map((v) => {
    const plan = planned.get(v.id);
    return `- ${oneLine(v.title, 90)} · ${n(v.views ?? 0)} views · ${n(v.likes ?? 0)} likes · ${n(v.comments ?? 0)} comments · ${days(v.published_at, now)}${analyticsText(v.id)}${plan ? ` · planned "${oneLine(plan.title, 90)}" with "${oneLine(plan.thumbnail, 80)}"` : ''}`;
  }), 'none yet'));
  const note = analyticsNote();
  if (note) out.push('', note);

  const verdicts = latestVerdicts();
  const since = new Date(now.getTime() - 30 * DAY).toISOString();
  out.push(...section('Recent pitches', queryPitches('created_at >= ? ORDER BY created_at DESC LIMIT 20', [since]).map((p) => {
    const v = verdicts.get(p.id);
    const verdict = v ? ` · ${v.verdict}${v.reason ? `: ${oneLine(v.reason, 80)}` : ''}` : '';
    const packaged = p.packaging ? ` · packaged as "${oneLine(p.packaging.title, 80)}"` : '';
    return `- ${p.id.slice(0, 8)} · ${oneLine(p.title, 90)}${packaged} · rank ${p.rank ?? '?'} · ${p.status}${p.risingAgain ? ' · rising again' : ''}${verdict}`;
  })));

  out.push(...section('Channels worth adding', channelsWorthAdding(new Date(now.getTime() - 7 * DAY), now).slice(0, 10).map((c) =>
    `- ${oneLine(c.title || c.channelId, 60)} (${c.channelId}) · best ${c.bestRatio.toFixed(1)}x`)));

  return `${out.join('\n')}\n`;
}
