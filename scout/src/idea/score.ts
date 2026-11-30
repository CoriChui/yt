import type { RecentVideo } from '../yt/recent.js';
import { ALL_STRANGER_KEYS, type IdeaConfig } from './config.js';
import { foldedWords, stem } from './signals.js';
import { citeProblem, ruleSection, type RuleWarning } from './rules.js';
import type { Evidence, Judge, JudgePart, NicheStats, Part, PartKey, SignalMatch, StrangerKey } from './types.js';

export const LABELS: Record<PartKey, string> = {
  demand: 'Demand', breakout: 'Small channels win', competition: 'Competition', trend: 'Trend', influence: 'Influence',
  packaging: 'Packaging', impact: 'Impact', feasibility: 'Can you make it',
};

/** Demand bonus when YouTube suggests every one of the idea's searches; fewer get their share. */
const SUGGESTION_MAX = 20;
/** Trend: points per recent signal about the idea. */
const PER_SIGNAL = 20;
/** Influence: HN points per influence point, and points per other signal. */
const HN_DIV = 5;
const PER_OTHER = 10;
/**
 * Where a data part starts when the niche is too thin: low, so missing data never outranks real weak data.
 * A thin niche's own number counts in proportion to how many small-channel videos it has.
 */
const LOW_PRIOR = 25;

const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
const k = (n: number) => (n >= 1000 ? `${Math.round(n / 100) / 10}k` : String(Math.round(n)));

export interface CodeInput {
  stats: NicheStats | null;
  made: RecentVideo[] | null;
  madeChecked?: number | null;
  /** the suggestions showing the searches people type, null when not known */
  typed: string[] | null;
  /** how many searches the idea has */
  searches: number;
  signals: SignalMatch;
  effortDays: number;
  trendLifeDays: number;
  failures: Record<string, string>;
  /** the evidence was matched with the old rule: what depends on matching cannot be trusted */
  oldMatchRule?: boolean;
  /** the scorer has not confirmed the signals and rivals yet (idea-gather), so nothing that depends on them has a score */
  unconfirmed?: boolean;
}

/** How a part reads at gather time, before the scorer has said which matches and rivals are real. */
export const WAITING = 'waiting for the scorer to confirm';

/** The parts the code computes from data (at least 60 of the 100 points). */
export const winBar = (s: NicheStats, cfg: IdeaConfig): string => (s.smallWin ? `${s.smallWin.minX}x their usual views and ${k(s.smallWin.minViews)} views` : `${cfg.winnerX.value}x their usual views`);

export function codeParts(i: CodeInput, cfg: IdeaConfig): Part[] {
  const mk = (key: PartKey, score: number | null, why: string, sources: string[] = [], failed?: string): Part => ({
    key, label: LABELS[key], kind: 'code', weight: cfg.weights[key].weight, score: failed ? null : score, why, sources, ...(failed ? { failed } : {}),
  });
  const sampleFailed = i.failures.sample ?? (i.stats ? undefined : 'no sample');
  const s = i.stats;
  const sugg = i.typed ?? [];

  const suggLine = i.typed ? `${sugg.length} of ${i.searches} searches YouTube suggests` : 'search suggestions not known';
  const bonus = i.searches > 0 ? Math.min(SUGGESTION_MAX, (SUGGESTION_MAX * sugg.length) / i.searches) : 0;
  const weight = s ? Math.min(1, s.small / cfg.thin.minSmall) : 0;
  const shrink = (data: number) => LOW_PRIOR + (data - LOW_PRIOR) * weight;
  const demandData = s?.day28 ? 25 * Math.log10(s.day28.p50) - 50 : LOW_PRIOR;
  const demand = s && s.n === 0
    ? mk('demand', null, 'no videos', [], 'no videos in the sample')
    : s?.thin
      ? mk('demand', clamp(shrink(demandData) + bonus), `too thin to judge (${s.small} small-channel videos); ${suggLine}`, sugg.map((q) => `q:${q}`))
      : s?.day28
        ? mk('demand', clamp(demandData + bonus), `typical small-channel video gets about ${k(s.day28.p50)} views by day 28; ${suggLine}`, sugg.map((q) => `q:${q}`))
        : mk('demand', null, 'no day-28 numbers', [], sampleFailed ?? 'no small-channel videos with a date');

  const breakout = s && s.breakoutShare !== null
    ? mk('breakout', clamp(s.thin ? shrink(s.breakoutShare * cfg.breakoutScale.value) : s.breakoutShare * cfg.breakoutScale.value), `${s.smallWinners} of ${s.small} small-channel videos beat ${winBar(s, cfg)}${s.sleepyWins ? `; ${s.sleepyWins} of those on channels that usually get very few views` : ''}${s.thin ? ' (too thin to judge)' : ''}`)
    : mk('breakout', null, 'no small-channel videos', [], sampleFailed ?? 'no small-channel videos');

  // competition is the share of the checked videos that are not about the idea; a short list is no basis for a share
  const checked = i.madeChecked ?? null;
  const made = i.made ?? [];
  const oldRule = 'gathered with the old match rule: run idea-gather again';
  const tooFewChecked = (n: number) => n < cfg.minChecked.value;
  const tooFew = i.oldMatchRule ? oldRule : checked === null ? 'the number of videos checked is not in the evidence: run idea-gather again' : tooFewChecked(checked) ? `too few checked (${checked})` : undefined;
  const pending = WAITING;
  const competition = i.unconfirmed && checked !== null && !i.oldMatchRule && !tooFewChecked(checked)
    ? mk('competition', null, `${checked} videos from the last 12 months to check`, [], `${pending} the rivals`)
    : i.made || ((i.unconfirmed || i.oldMatchRule) && checked !== null)
    ? mk('competition', checked ? clamp(100 * (1 - made.length / checked)) : 0,
        checked !== null
          ? `${made.length} of the ${checked} closest videos from the last 12 months are the same idea`
          : `${made.length} videos found`,
        made.map((m) => m.url), tooFew)
    : mk('competition', null, 'not checked', [], i.failures.made ?? 'not checked in the quick pass');

  const ends = i.trendLifeDays < i.effortDays + cfg.buildBufferDays.value;
  const recent = i.signals.recent;
  const w = i.signals.window;
  // the scout had collected nothing in the window: that is missing data, never a quiet 0
  const ageD = w?.newest ? (Date.parse(w.asOf) - Date.parse(w.newest)) / 86400_000 : 0;
  const ageDays = Math.floor(ageD);
  const noSignalData = i.oldMatchRule ? oldRule
    : i.unconfirmed && recent.length ? `${pending} ${recent.length} signal${recent.length === 1 ? '' : 's'}`
    : !w ? 'no signal window in the evidence: run idea-gather again'
    : w.total === 0
      // the scout had collected nothing in the window: that is missing data, never a quiet 0
      ? `no signals collected in the last ${cfg.trendDays.value} days${w.newest ? ` (newest is from ${w.newest.slice(0, 10)})` : ''}: run the scout`
      : ageD > cfg.staleDays.value ? `the newest collected signal is ${Math.ceil(ageD)} days old: run yt scout scout` : undefined;
  const stale = ageDays >= 1 ? `; the newest collected signal is ${ageDays} day${ageDays === 1 ? '' : 's'} old` : '';
  // an event the video can still catch counts like a signal; one sooner than the build takes is only named
  const events = i.signals.events ?? [];
  const catchable = events.filter((e) => e.daysUntil >= i.effortDays);
  const eventNote = events.length
    ? `; ${events.map((e) => `${e.name} in ${e.daysUntil} day${e.daysUntil === 1 ? '' : 's'}${e.daysUntil >= i.effortDays ? '' : ' (too soon for the build)'}`).join(', ')}`
    : '';
  const trend = mk('trend', ends ? 0 : clamp(PER_SIGNAL * (recent.length + catchable.length)),
    ends
      ? `the trend ends before upload (${i.trendLifeDays} days left, about ${i.effortDays + cfg.buildBufferDays.value} days to upload)`
      : `${recent.length} signal${recent.length === 1 ? '' : 's'} about it in the last ${cfg.trendDays.value} days${stale}${eventNote}`,
    [...recent.map((r) => r.id), ...catchable.map((e) => e.id)], ends ? undefined : noSignalData);

  const hn = recent.filter((r) => r.source === 'hn').reduce((t, r) => t + r.score, 0);
  const others = recent.filter((r) => r.source !== 'hn').length;
  const influence = mk('influence', clamp(hn / HN_DIV + PER_OTHER * others),
    `${hn} HN points, ${others} other signal${others === 1 ? '' : 's'}`,
    recent.map((r) => r.url), noSignalData);

  return [demand, breakout, competition, trend, influence];
}

const isPart = (v: unknown): v is JudgePart => {
  const p = v as JudgePart;
  return !!p && typeof p.score === 'number' && p.score >= 0 && p.score <= 100 && typeof p.why === 'string'
    && Array.isArray(p.refs) && p.refs.length > 0 && p.refs.every((r) => typeof r === 'string' && r.trim() !== '');
};
const REF_HELP = 'cite o:<video id>, q:<suggestion or search>, c:<ask id>, a signal id or url, a rival url, an idea field (effortDays), stats.<field>, outlook or channel.md';

/** The first judge ref that points at nothing in the evidence, as the reason to refuse; null when all are real. */
export function refProblem(j: Judge, e: Evidence): string | null {
  const known = new Set<string>(['channel.md', 'outlook']);
  for (const v of e.sample ?? []) known.add(`o:${v.id}`).add(`v:${v.id}`);
  for (const q of e.suggestions ?? []) known.add(`q:${q}`);
  for (const t of e.typed ?? []) known.add(`q:${t.suggestion}`);
  for (const q of e.idea?.searches ?? []) known.add(`q:${q}`);
  for (const a of e.signals?.asks ?? []) known.add(`c:${a.id}`);
  for (const ev of e.signals?.events ?? []) known.add(ev.id);
  for (const r of e.signals?.recent ?? []) known.add(r.id).add(r.url);
  for (const m of [...(e.made ?? []), ...(e.rivalsChecked ?? [])]) known.add(m.url);
  for (const k of Object.keys(e.idea ?? {})) known.add(k);
  for (const k of Object.keys(e.stats ?? {})) known.add(`stats.${k}`);
  for (const key of ['packaging', 'impact', 'feasibility'] as const) {
    const bad = j[key].refs.find((r) => !known.has(r.trim()));
    if (bad !== undefined) return `${key} ref "${bad}" is not in the evidence: ${REF_HELP}`;
  }
  // readJudge already required every check the channel asks for, so the checks present are the ones to verify
  for (const key of presentKeys(j)) {
    const bad = j.stranger.checks[key]?.refs.find((r) => !known.has(r.trim()));
    if (bad !== undefined) return `stranger.${key} ref "${bad}" is not in the evidence: ${REF_HELP}`;
  }
  return null;
}

/**
 * What is wrong with the scorer's `matches` and `rivals`, null when they are fine. Each list is needed when the evidence
 * has something to confirm (an empty list says none is), and may only name what the evidence lists.
 */
export function confirmProblem(j: Judge, e: Evidence): string | null {
  const check = (name: 'matches' | 'rivals', known: string[], what: string): string | null => {
    const list: unknown = j[name];
    if (list === undefined) return known.length ? `${name} is missing: list the ${what} that really are this idea, or [] for none` : null;
    if (!Array.isArray(list) || !list.every((x) => typeof x === 'string')) return `${name} must be a list of ${what}`;
    const bad = list.find((x) => !known.includes(x));
    return bad === undefined ? null : `${name} names "${bad}", which is not one of the ${what} in the evidence`;
  };
  return check('matches', (e.signals?.recent ?? []).map((r) => r.id), 'signal ids')
    ?? check('rivals', (e.rivalsChecked ?? []).map((m) => m.url), 'rival urls');
}

/** The evidence with only the signals and rivals the scorer confirmed. */
export function confirmed(j: Judge, e: Evidence): Evidence {
  const matches = new Set(j.matches ?? []);
  const rivals = new Set(j.rivals ?? []);
  return {
    ...e,
    made: e.rivalsChecked ? e.rivalsChecked.filter((m) => rivals.has(m.url)) : null,
    signals: { ...e.signals, recent: e.signals.recent.filter((r) => matches.has(r.id)) },
  };
}

const text = (v: unknown) => typeof v === 'string' && v.trim() !== '';

/** The stranger checks this config asks for, in its order; a config without the list asks for all five. */
export const strangerKeys = (cfg: IdeaConfig): StrangerKey[] => cfg.stranger.checks ?? ALL_STRANGER_KEYS;

/** The checks a judge.json holds, in the fixed order. */
const presentKeys = (j: Judge): StrangerKey[] => ALL_STRANGER_KEYS.filter((k) => j.stranger.checks[k]);

/** The first stranger check that failed, in the fixed order; null when all pass. */
export function strangerFail(j: Judge): { key: StrangerKey; why: string } | null {
  for (const key of presentKeys(j)) if (!j.stranger.checks[key]?.pass) return { key, why: j.stranger.checks[key]?.why ?? '' };
  return null;
}

/** Words as a reader counts them: pieces between spaces that hold a letter or a digit, so "one-line" is one word. */
const countWords = (line: string) => line.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

/** The scorer agent's judge.json, or the reason it is refused. */
export function readJudge(raw: unknown, cfg: IdeaConfig, ideaRules: ReturnType<typeof ruleSection> = ruleSection('Idea')): Judge | string {
  if (!raw || typeof raw !== 'object') return 'judge.json is not an object';
  const r = raw as Record<string, unknown>;
  for (const key of ['packaging', 'impact', 'feasibility'] as const) {
    if (!isPart(r[key])) return `${key} needs a score 0 to 100, a why, and at least one ref`;
  }
  if (typeof (r.feasibility as { pass?: unknown }).pass !== 'boolean') return 'feasibility needs pass: true or false';
  const g = r.grades as Record<string, unknown> | undefined;
  if (!g || !['entertaining', 'useful', 'trendy'].every((a) => Number.isInteger(g[a]) && (g[a] as number) >= 1 && (g[a] as number) <= 5)) {
    return 'grades need entertaining, useful and trendy as whole numbers 1 to 5';
  }
  if (typeof r.rulesOk !== 'boolean') return 'rulesOk must be true or false';
  // rulesOk is true only when the scorer names the Idea rules it applied: a judge that never read them cannot say they hold
  if (r.rulesOk) {
    const cited = citeProblem(r.rulesApplied, ideaRules);
    if (cited) return `rulesOk is true but ${cited}`;
  }
  if (!r.rulesOk && !text(r.ruleBroken)) return 'rulesOk is false: ruleBroken must say which rule';
  for (const key of ['strong', 'risk', 'better'] as const) if (!text(r[key])) return `${key} is missing`;
  const st = r.stranger as { line?: unknown; checks?: Record<string, unknown> } | undefined;
  if (!st || typeof st !== 'object') return 'stranger is missing: this judge.json was written before the stranger test; have the scorer write it again (see /yt:idea)';
  if (!text(st.line)) return 'stranger.line is missing';
  for (const key of strangerKeys(cfg)) {
    const c = st.checks?.[key] as { pass?: unknown; why?: unknown; refs?: unknown } | undefined;
    const refs = c?.refs;
    if (!c || typeof c.pass !== 'boolean' || !text(c.why) || !Array.isArray(refs) || refs.length === 0 || !refs.every((x) => text(x))) {
      return `stranger.checks.${key} needs pass true or false, a why, and at least one ref`;
    }
  }
  const line = st.line as string;
  const n = countWords(line);
  if (n > cfg.stranger.maxWords) return `stranger.line has ${n} words; at most ${cfg.stranger.maxWords}`;
  // "apis" keeps its s under the plural folding ("is" endings stay), so a plural of a jargon word is matched here too
  const jargon = new Set(cfg.stranger.jargon.map((w) => stem(w.toLowerCase())));
  const hit = foldedWords(line).map((w) => (jargon.has(w) ? w : jargon.has(w.replace(/e?s$/, '')) ? w.replace(/e?s$/, '') : null)).find((w) => w !== null);
  if (hit !== undefined) return `stranger.line uses jargon a stranger does not know: "${hit}"`;
  return r as unknown as Judge;
}

export function judgeParts(j: Judge, cfg: IdeaConfig): Part[] {
  return (['packaging', 'impact', 'feasibility'] as const).map((key) => ({
    key, label: LABELS[key], kind: 'judge' as const, weight: cfg.weights[key].weight, score: clamp(j[key].score), why: j[key].why, sources: j[key].refs,
  }));
}

/** The total: weighted parts, a failed part counts 0; a thin niche caps it. */
export function overall(parts: Part[], stats: NicheStats | null, cfg: IdeaConfig): { total: number; partial: boolean; capped: boolean } {
  const raw = Math.round(parts.reduce((t, p) => t + ((p.score ?? 0) * p.weight) / 100, 0));
  const partial = parts.some((p) => p.score === null || p.failed);
  const capped = !!stats?.thin && raw > cfg.thin.cap;
  return { total: capped ? cfg.thin.cap : raw, partial, capped };
}

/** Indexes grouped high to low; a total joins the group while it is within `gap` of the one before it. */
export function tieGroups(totals: number[], gap: number): number[][] {
  const order = totals.map((t, i) => [t, i] as const).sort((a, b) => b[0] - a[0]);
  const groups: number[][] = [];
  let prev = Infinity;
  for (const [t, i] of order) {
    if (groups.length && prev - t <= gap) groups[groups.length - 1].push(i);
    else groups.push([i]);
    prev = t;
  }
  return groups;
}

export function verdictOf(total: number, j: Judge, cfg: IdeaConfig, sampleFailed?: string, warnings: RuleWarning[] = []): { word: 'go' | 'change' | 'drop'; reason: string } {
  if (!j.rulesOk) return { word: 'drop', reason: `breaks a channel rule: ${j.ruleBroken}` };
  if (sampleFailed) return { word: 'change', reason: `incomplete: the search failed (${sampleFailed}); run idea-gather again` };
  if (!j.feasibility.pass) {
    return { word: total < cfg.verdict.change ? 'drop' : 'change', reason: `can't be made well in a week: ${j.feasibility.why}` };
  }
  const s = strangerFail(j);
  if (s) return { word: total < cfg.verdict.change ? 'drop' : 'change', reason: `fails the stranger test: ${s.key}: ${s.why}` };
  if (total >= cfg.verdict.go && warnings.length) {
    return { word: 'change', reason: `scores ${total}, but the pitch misses Idea rules: ${[...new Set(warnings.map((w) => w.rule))].join(', ')}. ${warnings[0].message}` };
  }
  if (total >= cfg.verdict.go) return { word: 'go', reason: `scores ${total}. ${j.strong}` };
  if (total >= cfg.verdict.change) return { word: 'change', reason: `scores ${total}. ${j.better}` };
  return { word: 'drop', reason: `scores ${total}. ${j.risk}` };
}
