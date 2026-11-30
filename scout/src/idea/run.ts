import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { activeChannel } from '../channel.js';
import { suggestFor } from '../hooks/suggest.js';
import { addPitches } from '../session/add.js';
import { packagingOutlier } from '../session/outliers.js';
import { recentBreakouts } from '../session/sweep.js';
import { searchRivals, type RecentVideo } from '../yt/recent.js';
import { BRIEF_FILE, writeBrief } from './brief.js';
import { aiHeadlineException, hookPicked, hookTable, opensWithAi, pitchTitles, pitchWarnings, ruleSection } from './rules.js';
import { currentReportPath, legacyIdeasDir, loadIdeaConfig, type IdeaConfig } from './config.js';
import { appendLedger, configVersion, ledgerFile, readLedger } from './ledger.js';
import { growthOutlook } from './outlook.js';
import { renderCompare, renderReport } from './report.js';
import { runSample, type FinderRun } from './sample.js';
import { codeParts, confirmed, confirmProblem, judgeParts, overall, readJudge, refProblem, verdictOf } from './score.js';
import { currentEvents } from '../events/events.js';
import { ideaTerms, MATCH_RULE, matchSignals, specificTerms, suggestedAs } from './signals.js';
import { nicheStats, smallWins } from './stats.js';
import type { Evidence, IdeaInput, NicheVideo, Part, ScoredIdea } from './types.js';

/**
 * The two phases of /yt:idea around the scorer agent: idea-gather collects the evidence and computes the code
 * parts (no judgement), the scorer writes judge.json from that evidence, idea-score adds it up, saves the pitch,
 * freezes the forecast and writes the report. idea-compare puts scored ideas side by side.
 */

const two = (n: number) => String(n).padStart(2, '0');
/** The owner's local day and time: folders are named the way the owner reads a date. */
const day = (now: Date) => `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
const hhmm = (now: Date) => `${two(now.getHours())}${two(now.getMinutes())}`;
const cleanSlug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'idea';
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

const normQ = (q: string) => q.toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * The newest sweep's breakouts found by one of the idea's searches, as sample rows marked `from: 'sweep'`. The idea's
 * own finder has no date filter, so it rarely returns them; without them a pitch built from a breakout could not cite
 * it. Each keeps only the idea's searches that found it, so the packaging check counts it as found by that search.
 */
function sweepSample(searches: string[], have: NicheVideo[], now: Date, cfg: IdeaConfig): NicheVideo[] {
  const seen = new Set(have.map((v) => v.id));
  const out: NicheVideo[] = [];
  for (const b of recentBreakouts(now, cfg.sweep?.reuseDays ?? 7)) {
    const found = new Set(b.queries.map(normQ));
    const queries = searches.filter((q) => found.has(normQ(q)));
    if (!queries.length || seen.has(b.videoId)) continue;
    const median = packagingOutlier(b.videoId)?.channelMedian || Math.round(b.views / b.score);
    out.push({
      id: b.videoId, title: b.title, channel: b.channel, channelId: '', subs: b.subs, views: b.views, durationS: 0,
      uploadDate: b.uploadDate, likes: null, comments: null, channelMedian: median, score: b.score, queries, from: 'sweep',
    });
  }
  return out;
}

export function ideaDir(idea: IdeaInput, now: Date, cfg: IdeaConfig): string {
  return join(cfg.reportsDir, `${day(now)}-${cleanSlug(idea.slug)}`);
}

export interface GatherOptions {
  now: Date;
  cheap?: boolean;
  run?: FinderRun;
  /** The rival search. `source` is this gather run's quota_log tag. */
  rivals?: (queries: string[], now: Date, source?: string) => Promise<RecentVideo[]>;
  suggest?: (topic: string, now: Date) => Promise<string[]>;
  cfg?: IdeaConfig;
  log?: (line: string) => void;
}

const filled = (v: unknown) => typeof v === 'string' && v.trim() !== '';

function checkIdea(idea: IdeaInput): void {
  if (!idea || !filled(idea.title)) throw new Error('the idea needs a title');
  if (!filled(idea.slug) || !filled(idea.topic) || !idea.pitch || typeof idea.pitch !== 'object') throw new Error('the idea needs a slug, a topic and a pitch');
  if (!Array.isArray(idea.searches) || idea.searches.length < 3 || idea.searches.length > 4) throw new Error('the idea needs 3 or 4 searches');
  const rs: unknown = idea.rivalSearches;
  if (rs !== undefined && (!Array.isArray(rs) || rs.length > 2 || !rs.every(filled))) throw new Error('rivalSearches is a list of at most 2 searches');
  if (!(idea.effortDays > 0) || !(idea.trendLifeDays > 0)) throw new Error('the idea needs effortDays and trendLifeDays above 0');
  const p = idea.package;
  if (!p || typeof p !== 'object' || !(['promise', 'title', 'thumbnail', 'outlierWhy', 'twist'] as const).every((k) => filled(p[k]))) {
    throw new Error('the idea needs a rough package: promise, title, thumbnail, outlierWhy and twist (see /yt:idea)');
  }
}

export async function gatherIdea(idea: IdeaInput, o: GatherOptions): Promise<Evidence> {
  checkIdea(idea);
  const cfg = o.cfg ?? loadIdeaConfig();
  const log = o.log ?? ((l: string) => console.log(l));
  const dir = ideaDir(idea, o.now, cfg);
  mkdirSync(dir, { recursive: true });
  const n = idea.searches.length;
  if (existsSync(join(dir, 'judge.json'))) {
    // the old judgement was made from other evidence: keep it for reference, but never score with it
    renameSync(join(dir, 'judge.json'), join(dir, 'judge.old.json'));
    log('the old judge.json judged earlier evidence: moved to judge.old.json, run the scorer again');
  }
  log(`about ${n} to ${n * 3} minutes: ${n} searches, 1 to 3 minutes each${o.cheap ? ' (quick pass)' : ''}`);
  if (!idea.watch?.first15s || !idea.watch?.terminalShare) log('note: the idea has no watch lines (first15s, terminalShare): say what the viewer sees in the first 15 seconds and how much is a terminal');
  const failures: Record<string, string> = {};
  const terms = ideaTerms(`${idea.title} ${idea.package.title} ${idea.topic}`, cfg);
  const specific = specificTerms(terms, idea.topic, idea.searches, cfg);

  log('searching: the outlier finder, every result');
  // every API call of this run carries one tag, so the sweep can keep back what a single gather spends
  const source = `gather:${idea.slug}:${randomUUID().slice(0, 8)}`;
  const sample = await runSample(idea.searches, dir, o.now, o.run, join(cfg.reportsDir, '.finder-cache'), source);
  if (sample.error) failures.sample = sample.error;
  log(`  ${sample.videos.length} videos`);

  log('search suggestions: does YouTube suggest each search');
  let suggestions: string[] | null = null;
  let typed: Evidence['typed'] = null;
  try {
    const all: string[] = [];
    const found: NonNullable<Evidence['typed']> = [];
    for (const q of idea.searches) {
      const got = await (o.suggest ?? suggestFor)(q, o.now);
      for (const s of got) if (!all.includes(s)) all.push(s);
      const hit = suggestedAs(q, got);
      if (hit) found.push({ search: q, suggestion: hit });
    }
    // the suggestion fetch returns an empty list when it fails, so nothing at all means "not known"
    if (all.length) {
      suggestions = all;
      typed = found;
    }
  } catch (e) {
    failures.suggest = msg(e);
  }

  let rivalsChecked: RecentVideo[] | null = null;
  if (!o.cheap) {
    log('rivals from the last 12 months');
    try {
      // the idea's own words, not the topic: the topic search only says who works in the niche
      const queries = [idea.package.title, ...(idea.rivalSearches ?? [])];
      rivalsChecked = await (o.rivals ?? searchRivals)(queries, o.now, source);
      log(`  ${rivalsChecked.length} videos for the scorer to check`);
    } catch (e) {
      failures.made = msg(e);
    }
  }

  const signals = matchSignals(terms, specific, o.now, cfg, currentEvents(o.now));
  // the stats and the outlook come from the finder's fair sample only; the sweep's breakouts are picked winners
  const stats = sample.error && !sample.videos.length ? null : nicheStats(sample.videos, cfg, o.now);
  const fromSweep = sweepSample(idea.searches, sample.videos, o.now, cfg);
  if (fromSweep.length) log(`  ${fromSweep.length} breakouts from the sweep, found by ${[...new Set(fromSweep.flatMap((v) => v.queries))].map((q) => `"${q}"`).join(', ')}`);
  const evidence: Evidence = {
    version: 1, matchRule: MATCH_RULE, at: o.now.toISOString(), dir, cheap: !!o.cheap, idea, sample: [...sample.videos, ...fromSweep], stats, made: null, rivalsChecked, madeChecked: rivalsChecked?.length ?? null, suggestions, typed, signals,
    parts: [], outlook: growthOutlook(stats ?? nicheStats([], cfg, o.now), cfg, 0, subjectOf(idea)), failures,
  };
  evidence.parts = computedParts(evidence, cfg, true);
  writeFileSync(join(dir, 'evidence.json'), `${JSON.stringify(evidence, null, 2)}\n`);
  log(`evidence: ${join(dir, 'evidence.json')}`);
  log(`judge brief: ${writeBrief(dir, cfg)}`);
  return evidence;
}

const readJson = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'));

const subjectOf = (i: IdeaInput): string => `${i.title} ${i.topic}`;

/** The code parts from the stored data. idea-score computes them again, so a hand edit of evidence.json can't change them. */
function computedParts(e: Evidence, cfg: IdeaConfig, unconfirmed = false) {
  return codeParts({
    stats: e.stats, made: e.made, madeChecked: e.madeChecked ?? null, typed: e.typed ? e.typed.map((t) => t.suggestion) : null,
    searches: e.idea.searches.length, signals: e.signals,
    effortDays: e.idea.effortDays, trendLifeDays: e.idea.trendLifeDays, failures: e.failures ?? {}, oldMatchRule: e.matchRule !== MATCH_RULE, unconfirmed,
  }, cfg);
}

/**
 * The alternatives listed in <dir>/alternatives.json, for the report: [{ dir, family }] with folders already scored (a
 * relative path is read from the idea's folder) and the hook family each one is built on. A listed folder that is not
 * scored, a missing family, fewer than two families, or a title that opens with AI as the headline (R35) is a reason to refuse.
 */
function alternatives(dir: string, main: () => Part[]): ScoredIdea['alternatives'] | string {
  const file = join(dir, 'alternatives.json');
  if (!existsSync(file)) return undefined;
  let list: unknown;
  try {
    list = readJson(file);
  } catch (e) {
    return `alternatives.json: ${msg(e)}`;
  }
  const table = Object.keys(hookTable().families);
  const named = (d: unknown): d is { dir: string; family?: string } => !!d && typeof d === 'object' && typeof (d as { dir?: unknown }).dir === 'string' && (d as { dir: string }).dir.trim() !== '';
  const entries = Array.isArray(list) ? list.map((d) => (typeof d === 'string' && d.trim() !== '' ? { dir: d, family: undefined } : d)) : null;
  if (!entries || !entries.every(named)) return 'alternatives.json must be a list of { "dir": "<folder>", "family": "<hook family>" }';
  const needFamily = table.length > 0;
  const noFamily = entries.find((x) => needFamily && (typeof x.family !== 'string' || x.family.trim() === ''));
  if (noFamily) return `alternatives.json: ${noFamily.dir} has no hook family. Each entry is { "dir": "<folder>", "family": "<one of ${table.join(', ')}>" }`;
  const unknown = entries.find((x) => needFamily && !table.includes(x.family!));
  if (unknown) return `alternatives.json: ${unknown.dir} has the family "${unknown.family}", which is not in the hook table (${table.join(', ')})`;
  const families = new Set(entries.map((x) => x.family).filter(Boolean));
  if (needFamily && families.size < 2) return `alternatives.json: the alternatives span ${families.size} hook family (${[...families].join(', ') || 'none'}); they need at least two different families`;
  const aiRule = ruleSection('Idea').rules.some((r) => r.id === 'R35') && !aiHeadlineException();
  const mine = new Map(main().map((p) => [p.key, p]));
  const out: NonNullable<ScoredIdea['alternatives']> = [];
  for (const x of entries) {
    const alt = resolve(dir, x.dir);
    const f = join(alt, 'scored.json');
    if (!existsSync(f)) return `alternatives.json lists ${x.dir}, which is not scored yet: run idea-score on it first`;
    const s = readJson(f) as ScoredIdea;
    const ai = aiRule ? pitchTitles(s.evidence.idea).find((t) => opensWithAi(t.title)) : undefined;
    if (ai) return `alternatives.json lists ${x.dir}, whose ${ai.field} "${ai.title}" opens with AI as the headline (R35): ride the known thing, not the AI`;
    // the weight of the code parts both got from the same data: those points can't rank one over the other
    const sharedPoints = s.parts.filter((p) => p.kind === 'code' && p.score !== null && mine.get(p.key)?.score === p.score).reduce((n, p) => n + p.weight, 0);
    out.push({ title: s.evidence.idea.title, report: join(alt, 'report.html'), total: s.total, ...(x.family ? { family: x.family } : {}), sharedPoints });
  }
  return out;
}

/** `save: false` scores without saving the pitch (an alternative the owner has not taken); the forecast is still frozen. */
export function scoreIdea(dir: string, now: Date, o: { cfg?: IdeaConfig; ledger?: string; save?: boolean; legacyIdeas?: string | null; profile?: string | null; hookTested?: boolean } = {}): ScoredIdea | string {
  const cfg = o.cfg ?? loadIdeaConfig();
  const evFile = join(dir, 'evidence.json');
  if (!existsSync(evFile)) return `evidence.json is missing in ${dir}: run idea-gather first`;
  const jFile = join(dir, 'judge.json');
  if (!existsSync(jFile)) return `judge.json is missing in ${dir}: run yt scout idea-brief ${dir}, give the scorer judge-brief.md and evidence.json, and have it write judge.json`;
  if (!existsSync(join(dir, BRIEF_FILE))) return `${BRIEF_FILE} is missing in ${dir}: run yt scout idea-brief ${dir} and have the scorer judge from it`;
  const gathered = readJson(evFile) as Evidence;
  let raw: unknown;
  try {
    raw = readJson(jFile);
  } catch (e) {
    return `judge.json: ${msg(e)}`;
  }
  const judge = readJudge(raw, cfg);
  if (typeof judge === 'string') return `judge.json: ${judge}`;
  const badRef = refProblem(judge, gathered);
  if (badRef) return `judge.json: ${badRef}`;
  // evidence from before match rule 3 has no candidates to confirm: its parts fail as the old rule
  const current = gathered.matchRule === MATCH_RULE;
  const badConfirm = current ? confirmProblem(judge, gathered) : null;
  if (badConfirm) return `judge.json: ${badConfirm}`;
  const evidence = current ? confirmed(judge, gathered) : gathered;

  // the folder is where it is now (alternatives start from a copy), and the numbers come from the data, not from the file
  evidence.dir = dir;
  // counted again from the sample, so an older idea is held to today's bar
  const own = (evidence.sample ?? []).filter((v) => !v.from);
  if (evidence.stats && own.length) evidence.stats = { ...evidence.stats, ...smallWins(own, cfg) };
  evidence.parts = computedParts(evidence, cfg);
  const alts = alternatives(dir, () => evidence.parts);
  if (typeof alts === 'string') return alts;
  evidence.outlook = growthOutlook(evidence.stats ?? nicheStats([], cfg, now), cfg, 0, subjectOf(evidence.idea));
  const sampleFailed = evidence.failures?.sample;
  const parts = [...evidence.parts, ...judgeParts(judge, cfg)];
  const { total, partial, capped } = overall(parts, evidence.stats, cfg);
  const aiException = aiHeadlineException();
  if (aiException) console.log(`idea: R35 exception on (packaging.allowAiHeadline, ${aiException.date}): "${aiException.why}"`);
  const ruleWarnings = pitchWarnings(evidence.idea, { profile: o.profile, aiException });
  const verdict = verdictOf(total, judge, cfg, sampleFailed, ruleWarnings);
  const earlier = existsSync(join(dir, 'scored.json')) ? (readJson(join(dir, 'scored.json')) as ScoredIdea).pitchId : null;
  let pitchId: string | null = null;
  let saved: string;
  if (!judge.rulesOk) saved = 'not saved: breaks a channel rule';
  else if (sampleFailed) saved = 'not saved: the search failed';
  else if (earlier) {
    // checked before the no-save case: a pitch saved once stays linked
    pitchId = earlier;
    saved = `saved earlier: ${earlier.slice(0, 8)}`;
  } else if (o.save === false) saved = 'not saved: scored without saving; score it again without --no-save if the owner takes it';
  else {
    const pitch = { ...evidence.idea.pitch, scores: judge.grades, effortDays: evidence.idea.effortDays, trendLifeDays: evidence.idea.trendLifeDays };
    const r = addPitches([pitch], now)[0];
    pitchId = r.id ?? null;
    saved = r.id ? `${r.status}: ${r.id.slice(0, 8)} rank ${r.rank}` : `${r.status}: ${r.reason ?? 'not saved'}`;
  }
  const scored: ScoredIdea = { evidence, judge, parts, total, partial, capped, verdict, pitchId, saved, alternatives: alts, ruleWarnings, hookTested: o.hookTested ?? hookPicked() };
  const report = join(dir, 'report.html');
  writeFileSync(report, renderReport(scored, cfg));
  writeFileSync(join(dir, 'scored.json'), `${JSON.stringify(scored, null, 2)}\n`);
  const ledger = o.ledger ?? ledgerFile();
  const version = configVersion(cfg);
  const legacy = o.legacyIdeas !== undefined ? o.legacyIdeas : legacyIdeasDir(activeChannel().id);
  // one forecast per idea folder and result: scoring again with the same outcome adds nothing
  const same = readLedger(ledger).some((r) => r.type === 'score' && currentReportPath(r.report, cfg.reportsDir, legacy) === report && r.total === total && r.pitchId === pitchId && r.configVersion === version);
  if (judge.rulesOk && !sampleFailed && !same) {
    appendLedger({
      type: 'score', at: now.toISOString(), pitchId, slug: evidence.idea.slug, report, total, partial,
      parts: parts.map((p) => ({ key: p.key, score: p.score, weight: p.weight })), configVersion: version, outlook: evidence.outlook,
    }, ledger);
  }
  return scored;
}

export function compareIdeas(dirs: string[], now: Date, cfg: IdeaConfig = loadIdeaConfig()): string {
  const list = dirs.map((d) => {
    const f = join(d, 'scored.json');
    if (!existsSync(f)) throw new Error(`${d} is not scored yet: run idea-score on it first`);
    return readJson(f) as ScoredIdea;
  });
  const out = join(cfg.reportsDir, `${day(now)}-compare-${hhmm(now)}`);
  mkdirSync(out, { recursive: true });
  const file = join(out, 'compare.html');
  writeFileSync(file, renderCompare(list, cfg));
  return file;
}
