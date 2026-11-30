import type { IdeaConfig } from './config.js';
import { tieGroups, winBar } from './score.js';
import type { NicheVideo, Part, ScoredIdea, StrangerKey } from './types.js';

/**
 * The idea report page and the top-3 compare page: static HTML, light and dark, key facts first. The look
 * follows workspace/features/idea-score/report-sketch.html.
 */

const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** 950, 9.5k, 1.2M; "not known" for no number. */
export function fmt(n: number | null | undefined, digits = 1): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return 'not known';
  const a = Math.abs(n);
  if (a >= 1e6) return `${+(n / 1e6).toFixed(digits)}M`;
  if (a >= 1e3) return `${+(n / 1e3).toFixed(digits)}k`;
  return String(+n.toFixed(a < 10 ? 1 : 0));
}

const range = (r: { low: number; high: number } | null) => (r ? `${fmt(r.low)} to ${fmt(r.high)}` : 'not known');
const dateOf = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

const CSS = `
:root{--bg:#f5f3ee;--panel:#fffdf9;--ink:#1b1a17;--muted:#6d685f;--faint:#8a857b;--line:#e6e1d6;--soft:#efebe2;--accent:#2d5bd2;--accent-soft:#e6ecfb;--go:#1f7a4d;--go-soft:#e3f2e9;--change:#a86a00;--change-soft:#fbf0d9;--drop:#b42318;--drop-soft:#fbe5e2}
@media (prefers-color-scheme:dark){:root{--bg:#141412;--panel:#1c1b19;--ink:#ecebe6;--muted:#a29d93;--faint:#8a857b;--line:#2e2c28;--soft:#24231f;--accent:#7fa2ff;--accent-soft:#1f2840;--go:#5cc58f;--go-soft:#16301f;--change:#e3ad4a;--change-soft:#33280f;--drop:#f0857a;--drop-soft:#3a1c19}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.5 Geist,system-ui,sans-serif;-webkit-font-smoothing:antialiased}
.wrap{max-width:1080px;margin:0 auto;padding:28px 16px 60px}
.num,td.n{font-family:"Geist Mono",ui-monospace,monospace;font-variant-numeric:tabular-nums}
.head{display:grid;grid-template-columns:1fr auto;gap:24px;align-items:start;margin-bottom:22px}
.kicker{color:var(--muted);font-size:12px}
h1{font-family:Newsreader,Georgia,serif;font-weight:600;font-size:30px;line-height:1.15;margin:4px 0 6px}
.meta{color:var(--muted);font-size:13px}
.scorebox{display:flex;gap:14px;align-items:center}
.ring{width:92px;height:92px;border-radius:50%;flex:none;display:grid;place-items:center}
.ring>div{width:74px;height:74px;border-radius:50%;background:var(--panel);display:grid;place-items:center;text-align:center}
.ring b{font-size:26px;font-weight:700;line-height:1}.ring span{font-size:10.5px;color:var(--muted)}
.verdict{min-width:240px;max-width:320px;border-radius:12px;padding:14px 16px;border:1px solid}
.verdict .word{font-size:22px;font-weight:700}.verdict p{margin:4px 0 0;font-size:13px}
.verdict.go{background:var(--go-soft);border-color:var(--go)}.verdict.go .word{color:var(--go)}
.verdict.change{background:var(--change-soft);border-color:var(--change)}.verdict.change .word{color:var(--change)}
.verdict.drop{background:var(--drop-soft);border-color:var(--drop)}.verdict.drop .word{color:var(--drop)}
.flag{display:inline-block;margin-top:6px;padding:2px 8px;border-radius:6px;background:var(--change-soft);color:var(--change);font-size:12px;font-weight:600}
.card{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:18px 18px 16px;margin-bottom:16px}
.card h2{font-size:13px;font-weight:600;margin:0 0 12px;display:flex;justify-content:space-between;gap:12px}
.card h2 em{font-style:normal;font-weight:400;color:var(--faint);font-size:12px}
.two{display:grid;grid-template-columns:1.2fr 1fr;gap:16px;align-items:start}.two>.card{margin-bottom:0}.row{margin-bottom:16px}
.hero{display:grid;grid-template-columns:repeat(4,1fr);gap:1px;background:var(--line);border:1px solid var(--line);border-radius:14px;overflow:hidden;margin-bottom:10px}
.stat{background:var(--panel);padding:18px 18px 16px}.stat .label{color:var(--muted);font-size:12.5px;font-weight:500}
.stat .value{font-size:36px;font-weight:600;line-height:1.1;margin:6px 0 4px}.stat .value small{font-size:16px;color:var(--muted)}
.stat .ctx{font-size:12.5px;color:var(--muted)}
.sub{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:16px}
.chip{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:10px 14px;display:flex;justify-content:space-between;align-items:baseline;gap:8px}
.chip span{color:var(--muted);font-size:12.5px}.chip b{font-size:16px;font-weight:600}
.big{font-size:26px;font-weight:600}.lbl{color:var(--muted);font-size:12.5px}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:12px}
.rangebar{position:relative;height:26px;margin:6px 0 2px}.rangebar .axis{position:absolute;top:12px;left:0;right:0;height:2px;background:var(--line)}
.rangebar .band{position:absolute;top:7px;height:12px;border-radius:6px;background:var(--accent-soft);border:1px solid var(--accent)}
.ticks{display:flex;justify-content:space-between;font-size:11px;color:var(--faint)}
.notes{margin-top:10px;padding:8px 10px;border-radius:8px;background:var(--change-soft);color:var(--change);font-size:12.5px}
.parts{display:grid;gap:12px}.part{display:grid;grid-template-columns:130px 1fr 40px;gap:10px;align-items:center;font-size:13px}
.part span{color:var(--muted)}.track{height:8px;background:var(--soft);border-radius:4px;overflow:hidden}.track i{display:block;height:100%;background:var(--accent)}
.part .src{grid-column:2/4;font-size:11.5px;color:var(--faint);margin-top:-8px}.part .bad{color:var(--drop);font-weight:600}
table{width:100%;border-collapse:collapse;font-size:13px}
th{text-align:right;font-weight:500;color:var(--faint);font-size:11.5px;padding:0 8px 8px;border-bottom:1px solid var(--line)}
th:first-child,td:first-child{text-align:left;padding-left:0}
td{padding:9px 8px;border-bottom:1px solid var(--soft);text-align:right;vertical-align:middle}tr:last-child td{border-bottom:0}
td .c{color:var(--muted);font-size:12px}.small-ch{color:var(--go);font-weight:600}
.score{display:inline-block;padding:2px 7px;border-radius:6px;background:var(--accent-soft);color:var(--accent);font-weight:600}
.tags{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}.tag{border:1px solid var(--line);border-radius:999px;padding:3px 10px;font-size:12.5px;background:var(--bg)}
.kv{display:grid;grid-template-columns:1fr auto;row-gap:8px;column-gap:12px;font-size:13px}.kv span{color:var(--muted)}
.review{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;margin-bottom:16px}.review .card{margin:0;border-top:3px solid}
.review .s{border-top-color:var(--go)}.review .r{border-top-color:var(--change)}.review .b{border-top-color:var(--accent)}.review p{margin:0}
.title2{font-family:Newsreader,Georgia,serif;font-size:20px;font-weight:600;margin:2px 0 8px}
.foot{margin-top:18px;color:var(--faint);font-size:12px;line-height:1.7}.foot b{color:var(--muted);font-weight:500}
.cmp{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;margin-bottom:18px}
.idea{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:18px;display:flex;flex-direction:column;gap:8px}
.idea .rank{color:var(--faint);font-size:12px;font-weight:500}.idea h3{font-family:Newsreader,Georgia,serif;font-size:19px;margin:0;line-height:1.25}
.idea .tot b{font-size:28px;font-weight:700}.idea .tot span{color:var(--muted);font-size:12px}
.idea a{margin-top:auto;text-align:center;border:1px solid var(--line);border-radius:9px;padding:8px;font-weight:500;font-size:13px;color:var(--ink);text-decoration:none;background:var(--bg)}
.pill{display:inline-block;border-radius:999px;padding:2px 10px;font-size:12px;font-weight:600}
.pill.go{background:var(--go-soft);color:var(--go)}.pill.change{background:var(--change-soft);color:var(--change)}.pill.drop{background:var(--drop-soft);color:var(--drop)}
td.best{color:var(--accent);font-weight:700}.legend{color:var(--faint);font-size:12px;margin-top:8px}
@media (max-width:760px){.head,.two,.review,.cmp,.pair{grid-template-columns:1fr}.hero,.sub{grid-template-columns:1fr 1fr}}
`;

const page = (title: string, body: string) => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;700&family=Geist+Mono:wght@400;600&family=Newsreader:opsz,wght@6..72,600&display=swap" rel="stylesheet">
<style>${CSS}</style></head><body><div class="wrap">${body}</div></body></html>
`;

/** Shown next to every title until hook/pick.json exists for the video. */
export const HOOK_UNTESTED_SHORT = 'hook untested: titles are placeholders until /yt:hook';

const VERDICT_WORD = { go: 'Go', change: 'Change', drop: 'Drop' } as const;

function ring(total: number): string {
  return `<div class="ring" style="background:conic-gradient(var(--accent) ${total}%,var(--soft) 0)"><div><div><b class="num">${total}</b><br><span>of 100</span></div></div></div>`;
}

function header(s: ScoredIdea): string {
  const e = s.evidence;
  const dropped = !s.judge.rulesOk;
  const flags = [
    s.partial ? '<span class="flag">partial: some parts failed</span>' : '',
    s.capped ? `<span class="flag">too thin to judge: capped at ${s.total}</span>` : '',
    s.hookTested ? '' : `<span class="flag">${esc(HOOK_UNTESTED_SHORT)}</span>`,
    ...(s.ruleWarnings ?? []).map((w) => `<span class="flag">${esc(w.rule)}: ${esc(w.message)}</span>`),
  ].join(' ');
  const meta = `Checked ${dateOf(e.at)} · ${e.idea.searches.length} searches · ${e.sample.filter((v) => !v.from).length} videos in the sample${e.made ? ` · ${e.made.length} made in ${madeSpan(e)}` : ''}`;
  return `<div class="head"><div><div class="kicker">Idea report</div><h1>${esc(e.idea.title)}</h1><div class="meta">${esc(meta)}</div>${flags}</div>
<div class="scorebox">${dropped ? '' : ring(s.total)}<div class="verdict ${s.verdict.word}"><div class="word">${VERDICT_WORD[s.verdict.word]}</div>
<p>${dropped ? `dropped: ${esc(s.judge.ruleBroken)}` : esc(s.verdict.reason)}</p></div></div></div>`;
}

/** Where a views range sits on a log axis from 100 to 1M views. */
function band(r: { low: number; high: number }): string {
  const pos = (v: number) => Math.max(0, Math.min(100, ((Math.log10(Math.max(v, 100)) - 2) / 4) * 100));
  return `<div class="rangebar"><div class="axis"></div><div class="band" style="left:${pos(r.low)}%;width:${Math.max(2, pos(r.high) - pos(r.low))}%"></div></div>
<div class="ticks"><span>100</span><span>1k</span><span>10k</span><span>100k</span><span>1M</span></div>`;
}

function outlook(s: ScoredIdea): string {
  const o = s.evidence.outlook;
  const hidden = s.evidence.stats?.hiddenSubs ?? 0;
  const hiddenLine = hidden ? ` ${hidden} channel${hidden === 1 ? ' hides its' : 's hide their'} subscriber count and ${hidden === 1 ? 'is' : 'are'} left out.` : '';
  return `<div class="card"><h2>Growth outlook <em>after 28 days</em></h2>
<div class="pair"><div><div class="lbl">Likely views</div><div class="big num">${range(o.views)}</div></div>
<div><div class="lbl">New subscribers (rough, from a general rule)</div><div class="big num">${range(o.subs)}</div></div></div>
${o.views ? `<div class="lbl">Where small channels in this niche land, middle half</div>${band(o.views)}` : ''}
<div class="notes">${o.confidence.notes.map((n) => esc(n.charAt(0).toUpperCase() + n.slice(1))).join('. ')}. Based on ${o.confidence.n} small-channel videos; ${o.confidence.checked} of your forecasts checked so far.${hiddenLine}</div></div>`;
}

/** How far back the crowding check looked: evidence from before the 12-month rival search looked at 30 days. */
const madeSpan = (e: ScoredIdea['evidence']): string => (e.rivalsChecked === undefined ? '30 days' : '12 months');

function topStats(s: ScoredIdea, cfg: IdeaConfig): string {
  const st = s.evidence.stats;
  const made = s.evidence.made;
  const stat = (label: string, value: string, ctx: string) => `<div class="stat"><div class="label">${label}</div><div class="value num">${value}</div><div class="ctx">${ctx}</div></div>`;
  const chip = (label: string, value: string) => `<div class="chip"><span>${label}</span><b class="num">${value}</b></div>`;
  return `<div class="hero">
${stat('Beat their usual views', fmt(st?.winners ?? null), `videos at ${cfg.winnerX.value}x+ their channel's usual views`)}
${stat('Won by small channels', st ? `${st.smallWinners}<small>/ ${st.small}</small>` : 'not known', `channels of ${fmt(cfg.smallChannel.min)} to ${fmt(cfg.smallChannel.max)} subscribers, ${st ? winBar(st, cfg) : ''}`)}
${stat('Views per day, typical', fmt(st?.viewsPerDay ?? null), 'among the videos that beat their usual views')}
${stat(`Made in the last ${madeSpan(s.evidence)}`, made ? String(made.length) : 'not checked', made ? 'fewer means more room' : 'skipped in the quick pass')}
</div><div class="sub">
${chip('Typical day-28 views', fmt(st?.day28?.p50 ?? null))}${chip('Likes per 1k views', fmt(st?.likesPer1k ?? null))}
${chip('Comments per 1k views', fmt(st?.commentsPer1k ?? null))}${chip('Typical length', st?.lengthMin != null ? `${Math.round(st.lengthMin)} min` : 'not known')}
</div>`;
}

function partRow(p: Part): string {
  const score = p.score === null ? '<b class="bad">failed</b>' : `<b class="num">${p.score}</b>`;
  const src = p.failed ? `<span class="bad">failed: ${esc(p.failed)}</span>` : `${esc(p.why)}${p.sources.length ? ` · ${p.sources.slice(0, 3).map(esc).join(', ')}` : ''}`;
  return `<div class="part"><span>${esc(p.label)} <small>(${p.weight})</small></span><div class="track"><i style="width:${p.score ?? 0}%"></i></div>${score}<div class="src">${src}</div></div>`;
}

function parts(s: ScoredIdea): string {
  const head = s.judge.rulesOk ? `${s.total} in all${s.partial ? ', partial' : ''}` : 'not scored: a channel rule is broken';
  return `<div class="card"><h2>How the score adds up <em>${head} · weight in brackets</em></h2><div class="parts">${s.parts.map(partRow).join('')}</div></div>`;
}

function winners(s: ScoredIdea, cfg: IdeaConfig): string {
  const small = (v: NicheVideo) => v.subs !== null && v.subs >= cfg.smallChannel.min && v.subs <= cfg.smallChannel.max;
  const list = s.evidence.sample
    .filter((v) => v.score >= cfg.winnerX.value)
    .sort((a, b) => Number(small(b)) - Number(small(a)) || b.score - a.score)
    .slice(0, 12);
  const rows = list.map((v) => `<tr><td><a href="https://www.youtube.com/watch?v=${esc(v.id)}">${esc(v.title)}</a><div class="c">${esc(v.channel)}</div></td>
<td class="n ${small(v) ? 'small-ch' : ''}">${fmt(v.subs)}</td><td class="n">${fmt(v.views)}</td><td class="n"><span class="score">${fmt(v.score)}x</span></td>
<td class="n">${fmt(v.likes !== null && v.views ? (v.likes / v.views) * 1000 : null)}</td><td class="n">${esc(v.uploadDate ?? 'not known')}</td></tr>`).join('');
  return `<div class="card"><h2>Winners <em>small channels first · ${list.length} shown</em></h2>${list.length
    ? `<table><tr><th>Video</th><th>Subs</th><th>Views</th><th>Score</th><th>Likes/1k</th><th>Uploaded</th></tr>${rows}</table>`
    : '<p class="meta">No video in the sample beat its channel\'s usual views.</p>'}</div>`;
}

export const STRANGER_LABELS: Record<StrangerKey, string> = {
  oneLine: 'Gets it from one line', familiar: 'Leans on something people know', stake: 'Something to win or lose',
  visual: 'The payoff can be seen', filmable: 'Can be filmed for real',
};

/** The stranger test card. A judge.json scored before the test has no stranger part: it says so. */
function stranger(s: ScoredIdea): string {
  const st = s.judge.stranger;
  if (!st) return '<div class="card"><h2>Stranger test</h2><p class="meta">Not tested: scored before the stranger test.</p></div>';
  const rows = (Object.keys(STRANGER_LABELS) as StrangerKey[]).filter((k) => st.checks[k]).map((k) => {
    const c = st.checks[k]!;
    return `<span>${esc(STRANGER_LABELS[k])} · ${c.pass ? 'passes' : '<b class="bad">fails</b>'}: ${esc(c.why)}</span><b>${c.pass ? 'pass' : 'fail'}</b>`;
  }).join('');
  return `<div class="card"><h2>Stranger test <em>a gate on the verdict, not a part of the score</em></h2><p class="title2">"${esc(st.line)}"</p><div class="kv">${rows}</div></div>`;
}

function details(s: ScoredIdea): string {
  const e = s.evidence;
  const typed = new Set((e.typed ?? []).map((t) => t.search));
  const demand = `<div class="card"><h2>Demand <em>searches YouTube suggests are marked</em></h2><div class="kv">${e.idea.searches.map((q) => `<span>${esc(q)}${typed.has(q) ? ' · <b>suggested</b>' : ''}</span><b class="num">${e.sample.filter((v) => !v.from && v.queries.includes(q)).length} videos</b>`).join('')}</div>
<div class="tags">${(e.suggestions ?? []).slice(0, 12).map((q) => `<span class="tag">${esc(q)}</span>`).join('') || `<span class="meta">${e.suggestions === null ? 'search suggestions not known' : 'no search suggestions'}</span>`}</div></div>`;
  const made = `<div class="card"><h2>Who already made it <em>last ${madeSpan(e)}</em></h2>${e.made === null
    ? `<p class="meta">${esc(e.failures.made ? `failed: ${e.failures.made}` : 'not checked in the quick pass')}</p>`
    : e.made.length ? `<div class="kv">${e.made.map((m) => `<span>${esc(m.title)} · ${esc(m.channel)}</span><b class="num">${fmt(m.views)}</b>`).join('')}</div>` : `<p class="meta">Nobody in the last ${madeSpan(e)}.</p>`}</div>`;
  const asks = e.signals.asks.slice(0, 3);
  const impact = `<div class="card"><h2>Impact</h2><p>${esc(s.judge.impact.why)}</p>${asks.length ? `<div class="kv">${asks.map((a) => `<span>"${esc(a.text)}"</span><b class="num">${a.likes} likes</b>`).join('')}</div>` : '<p class="meta">No viewer asks matched yet.</p>'}</div>`;
  const feas = `<div class="card"><h2>Can you make it <em>${s.judge.feasibility.pass ? 'passes' : 'does not pass'}</em></h2><p>${esc(s.judge.feasibility.why)}</p></div>`;
  const rules = `<div class="card"><h2>Channel rules</h2><p>${s.judge.rulesOk ? 'All pass: original build; no money, country or employer; built and filmed by you; no face.' : `Broken: ${esc(s.judge.ruleBroken)}`}</p></div>`;
  return `<div class="row">${stranger(s)}</div><div class="two row">${demand}${made}</div><div class="two row">${impact}<div>${feas}${rules}</div></div>`;
}

function review(s: ScoredIdea): string {
  return `<div class="review"><div class="card s"><h2>Strong</h2><p>${esc(s.judge.strong)}</p></div>
<div class="card r"><h2>Risk</h2><p>${esc(s.judge.risk)}</p></div><div class="card b"><h2>Make it better</h2><p>${esc(s.judge.better)}</p></div></div>`;
}

/** The rough package the idea was pitched with. Evidence gathered before it was asked for has none, so the card is left out. */
function rough(s: ScoredIdea): string {
  const p = s.evidence.idea.package as ScoredIdea['evidence']['idea']['package'] | undefined;
  if (!p) return '';
  const rows: [string, string][] = [['Promise', p.promise], ['Title', s.hookTested ? p.title : `${p.title} (hook untested)`], ['Thumbnail', p.thumbnail], ['Why the outlier worked', p.outlierWhy], ['Our twist', p.twist], ...(s.evidence.idea.watch ? [['First 15 seconds', s.evidence.idea.watch.first15s], ['Terminal on screen', s.evidence.idea.watch.terminalShare]] as [string, string][] : [])];
  return `<div class="card"><h2>Rough package</h2><div class="kv">${rows.map(([k, v]) => `<span>${k}</span><b>${esc(v)}</b>`).join('')}</div></div>`;
}

function tail(s: ScoredIdea, cfg: IdeaConfig): string {
  const pk = (s.evidence.idea.pitch.packaging ?? {}) as { title?: string; thumbnail?: string };
  const alts = s.alternatives?.length
    ? `<div class="card"><h2>Alternatives</h2><div class="kv">${s.alternatives.map((a) => `<span><a href="${esc(a.report)}">${esc(a.title)}</a>${a.family ? ` · ${esc(a.family)}` : ''}${s.hookTested ? '' : ' · hook untested'}</span><b class="num">${a.total}${a.sharedPoints ? ` · ${a.sharedPoints} points shared` : ''}</b>`).join('')}</div>${s.alternatives.some((a) => a.sharedPoints) ? '<p class="meta">Shared points come from the same searches and data, so they say nothing about which idea is better.</p>' : ''}</div>`
    : '';
  const pitch = `<div class="card"><h2>Draft pitch</h2><div class="title2">${esc(pk.title ?? s.evidence.idea.title)}${s.hookTested ? '' : ' <small>(hook untested)</small>'}</div><div class="meta">Thumbnail: ${esc(pk.thumbnail ?? 'not set')} · ${esc(s.saved)}</div></div>`;
  const foot = `<div class="foot"><b>Thresholds used.</b> Winner: ${cfg.winnerX.value}x the channel's usual views.${cfg.smallWin ? ` Small channel win: ${cfg.smallWin.minX}x and ${fmt(cfg.smallWin.minViews)} views (a channel usually under ${fmt(cfg.smallWin.sleepyMedian)} views is named).` : ''} Small channel: ${fmt(cfg.smallChannel.min)} to ${fmt(cfg.smallChannel.max)} subscribers. Too thin under ${cfg.thin.minSmall} small-channel videos (score capped at ${cfg.thin.cap}). Go at ${cfg.verdict.go}+, change at ${cfg.verdict.change}+. Ties within ${cfg.tieGap.value} points. Subscribers per 1,000 views ${cfg.subsPer1k.low} to ${cfg.subsPer1k.high}: ${esc(cfg.subsPer1k.source)}. Each number lives in channels/<id>/scout/idea.yaml with its reason and changes only with your yes.</div>`;
  return alts + pitch + foot;
}

export function renderReport(s: ScoredIdea, cfg: IdeaConfig): string {
  const body = [header(s), outlook(s), topStats(s, cfg), parts(s), winners(s, cfg), details(s), review(s), rough(s), tail(s, cfg)].join('\n');
  return page(s.evidence.idea.title, body);
}

export function renderCompare(list: ScoredIdea[], cfg: IdeaConfig): string {
  // dropped ideas (a broken channel rule) have no score: they go last and never tie or win a row
  const scoredOnes = [...list].filter((s) => s.judge.rulesOk).sort((a, b) => b.total - a.total);
  const sorted = [...scoredOnes, ...list.filter((s) => !s.judge.rulesOk)];
  const groups = tieGroups(scoredOnes.map((s) => s.total), cfg.tieGap.value);
  const label = new Map<number, string>();
  let letter = 0;
  for (const g of groups) {
    const name = g.length > 1 ? `tie ${String.fromCharCode(65 + letter++)}` : null;
    for (const i of g) label.set(i, name ?? String(i + 1));
  }
  sorted.forEach((s, i) => { if (!s.judge.rulesOk) label.set(i, 'dropped'); });
  const topTied = (groups[0]?.length ?? 0) > 1;
  const cards = sorted.map((s, i) => {
    const o = s.evidence.outlook;
    return `<div class="idea"><div class="rank">${label.get(i)}</div><h3>${esc(s.evidence.idea.title)}</h3>
<div class="meta">${s.judge.stranger ? `"${esc(s.judge.stranger.line)}"` : 'no stranger line: scored before the test'}</div>
<div><span class="pill ${s.verdict.word}">${VERDICT_WORD[s.verdict.word]}</span>${s.hookTested ? '' : ' <span class="meta">hook untested</span>'}${(s.ruleWarnings ?? []).length ? ` <span class="meta">breaks ${[...new Set(s.ruleWarnings!.map((w) => w.rule))].join(', ')}</span>` : ''}</div>
<div class="tot">${s.judge.rulesOk ? `<b class="num">${s.total}</b> <span>of 100${s.partial ? ', partial' : ''}</span>` : '<span>not scored</span>'}</div>
<div class="meta">Outlook: ${range(o.views)} views · ${range(o.subs)} subs</div><div class="meta">Risk: ${esc(s.judge.risk)}</div>
<a href="${esc(`${s.evidence.dir}/report.html`)}">Open report</a></div>`;
  }).join('');
  type Row = [string, (s: ScoredIdea) => number | null, (s: ScoredIdea) => string, 'max' | 'min' | null];
  const st = (s: ScoredIdea) => s.evidence.stats;
  const rows: Row[] = [
    ['Overall score', (s) => (s.judge.rulesOk && !topTied ? s.total : null), (s) => (s.judge.rulesOk ? String(s.total) : 'not scored'), 'max'],
    ['Likely views, 28 days', (s) => s.evidence.outlook.views?.high ?? null, (s) => range(s.evidence.outlook.views), 'max'],
    ['New subscribers (rough)', (s) => s.evidence.outlook.subs?.high ?? null, (s) => range(s.evidence.outlook.subs), 'max'],
    ['Beat their usual views', (s) => st(s)?.winners ?? null, (s) => fmt(st(s)?.winners ?? null), 'max'],
    ['Won by small channels', (s) => st(s)?.smallWinners ?? null, (s) => (st(s) ? `${st(s)!.smallWinners} of ${st(s)!.small}` : 'not known'), 'max'],
    ['Views per day, typical', (s) => st(s)?.viewsPerDay ?? null, (s) => fmt(st(s)?.viewsPerDay ?? null), 'max'],
    ['Already made it', (s) => s.evidence.made?.length ?? null, (s) => (s.evidence.made ? String(s.evidence.made.length) : 'not checked'), 'min'],
    ['Likes per 1k views', (s) => st(s)?.likesPer1k ?? null, (s) => fmt(st(s)?.likesPer1k ?? null), 'max'],
    ['Typical length', () => null, (s) => (st(s)?.lengthMin != null ? `${Math.round(st(s)!.lengthMin!)} min` : 'not known'), null],
  ];
  const table = rows.map(([name, val, show, dir]) => {
    const vals = sorted.map((s) => (s.judge.rulesOk ? val(s) : null));
    const known = vals.filter((v): v is number => v !== null);
    // a best value only means something when the values differ
    const best = dir && known.length > 1 && new Set(known).size > 1 ? (dir === 'max' ? Math.max(...known) : Math.min(...known)) : null;
    return `<tr><td>${name}</td>${sorted.map((s, i) => `<td class="n${best !== null && vals[i] === best ? ' best' : ''}">${esc(show(s))}</td>`).join('')}</tr>`;
  }).join('');
  const body = `<div class="head"><div><div class="kicker">Scout · top ${sorted.length}</div><h1>Pick one idea</h1>
<div class="meta">Ideas within ${cfg.tieGap.value} points of each other are a tie. Each has its full report.</div></div></div>
<div class="cmp">${cards}</div><div class="card"><h2>Side by side</h2><table><tr><th></th>${sorted.map((s) => `<th>${esc(s.evidence.idea.title)}</th>`).join('')}</tr>${table}</table>
<div class="legend">Blue marks the best value in each row.</div></div>`;
  return page('Pick one idea', body);
}
