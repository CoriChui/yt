import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { activeChannel } from '../channel.js';
import { suggestFor } from '../hooks/suggest.js';
import { addPitches } from '../session/add.js';
import { searchRecent, type RecentVideo } from '../yt/recent.js';
import { unitsUsedToday } from '../yt/api.js';
import { getState, setState } from '../db.js';
import { BRIEF_FILE, writeBrief } from './brief.js';
import { aiHeadlineException, hookPicked, hookTable, opensWithAi, pitchTitles, pitchWarnings, ruleSection } from './rules.js';
import { currentReportPath, legacyIdeasDir, loadIdeaConfig, type IdeaConfig } from './config.js';
import { appendLedger, configVersion, ledgerFile, readLedger } from './ledger.js';
import { growthOutlook } from './outlook.js';
import { renderCompare, renderReport } from './report.js';
import { runSample, type FinderRun } from './sample.js';
import { codeParts, judgeParts, overall, readJudge, refProblem, verdictOf } from './score.js';
import { currentEvents } from '../events/events.js';
import { aboutMade, ideaTerms, MATCH_RULE, matchSignals, suggestedAs } from './signals.js';
import { nicheStats } from './stats.js';
import type { Evidence, IdeaInput, ScoredIdea } from './types.js';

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

/** The most API units one idea-gather has spent, so the sweep can keep that much of the day's budget back. */
const GATHER_UNITS_MAX = 'idea_gather_units_max';
/** With no gather recorded yet: a cold pass of 16 searches (docs/how-to/find-outlier-videos.md). */
const COLD_GATHER_UNITS = 430;

/** The units one full idea-gather needs: the largest recorded, else the cold 16-search figure. */
export function gatherReserve(): number {
  const v = Number(getState(GATHER_UNITS_MAX));
  return Number.isFinite(v) && v > 0 ? v : COLD_GATHER_UNITS;
}

function recordGatherUnits(units: number): void {
  const old = Number(getState(GATHER_UNITS_MAX)) || 0;
  if (units > old) setState(GATHER_UNITS_MAX, String(units));
}

export function ideaDir(idea: IdeaInput, now: Date, cfg: IdeaConfig): string {
  return join(cfg.reportsDir, `${day(now)}-${cleanSlug(idea.slug)}`);
}

export interface GatherOptions {
  now: Date;
  cheap?: boolean;
  run?: FinderRun;
  made?: (topic: string, now: Date) => Promise<RecentVideo[]>;
  suggest?: (topic: string, now: Date) => Promise<string[]>;
  cfg?: IdeaConfig;
  log?: (line: string) => void;
}

const filled = (v: unknown) => typeof v === 'string' && v.trim() !== '';

function checkIdea(idea: IdeaInput): void {
  if (!idea || !filled(idea.title)) throw new Error('the idea needs a title');
  if (!filled(idea.slug) || !filled(idea.topic) || !idea.pitch || typeof idea.pitch !== 'object') throw new Error('the idea needs a slug, a topic and a pitch');
  if (!Array.isArray(idea.searches) || idea.searches.length < 3 || idea.searches.length > 4) throw new Error('the idea needs 3 or 4 searches');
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
  const failures: Record<string, string> = {};
  const terms = ideaTerms(`${idea.title} ${idea.topic}`, cfg);
  const topicTerms = ideaTerms(idea.topic, cfg);

  log('searching: the outlier finder, every result');
  const unitsBefore = unitsUsedToday(new Date());
  const sample = await runSample(idea.searches, dir, o.now, o.run, join(cfg.reportsDir, '.finder-cache'));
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

  let made: RecentVideo[] | null = null;
  let madeChecked: number | null = null;
  if (!o.cheap) {
    log('who made it in the last 30 days');
    try {
      // the 50 most viewed recent videos on the topic (one search costs the same for 5 or 50); only the ones about this idea count
      const recent = await (o.made ?? ((t, now) => searchRecent(t, now, 50)))(idea.topic, o.now);
      madeChecked = recent.length;
      made = recent.filter((m) => aboutMade(terms, topicTerms, m.title));
    } catch (e) {
      failures.made = msg(e);
    }
  }

  // the whole gather's units (the sample and the made-it search), real time: quota_log is kept by the real day
  recordGatherUnits(unitsUsedToday(new Date()) - unitsBefore);

  const signals = matchSignals(terms, o.now, cfg, currentEvents(o.now));
  const stats = sample.error && !sample.videos.length ? null : nicheStats(sample.videos, cfg, o.now);
  const evidence: Evidence = {
    version: 1, matchRule: MATCH_RULE, at: o.now.toISOString(), dir, cheap: !!o.cheap, idea, sample: sample.videos, stats, made, madeChecked, suggestions, typed, signals,
    parts: [], outlook: growthOutlook(stats ?? nicheStats([], cfg, o.now), cfg, 0), failures,
  };
  evidence.parts = computedParts(evidence, cfg);
  writeFileSync(join(dir, 'evidence.json'), `${JSON.stringify(evidence, null, 2)}\n`);
  log(`evidence: ${join(dir, 'evidence.json')}`);
  log(`judge brief: ${writeBrief(dir, cfg)}`);
  return evidence;
}

const readJson = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'));

/** The code parts from the stored data. idea-score computes them again, so a hand edit of evidence.json can't change them. */
function computedParts(e: Evidence, cfg: IdeaConfig) {
  return codeParts({
    stats: e.stats, made: e.made, madeChecked: e.madeChecked ?? null, typed: e.typed ? e.typed.map((t) => t.suggestion) : null,
    searches: e.idea.searches.length, signals: e.signals,
    effortDays: e.idea.effortDays, trendLifeDays: e.idea.trendLifeDays, failures: e.failures ?? {}, oldMatchRule: e.matchRule !== MATCH_RULE,
  }, cfg);
}

/**
 * The alternatives listed in <dir>/alternatives.json, for the report: [{ dir, family }] with folders already scored (a
 * relative path is read from the idea's folder) and the hook family each one is built on. A listed folder that is not
 * scored, a missing family, fewer than two families, or a title that opens with AI as the headline (R35) is a reason to refuse.
 */
function alternatives(dir: string): ScoredIdea['alternatives'] | string {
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
  const out: NonNullable<ScoredIdea['alternatives']> = [];
  for (const x of entries) {
    const alt = resolve(dir, x.dir);
    const f = join(alt, 'scored.json');
    if (!existsSync(f)) return `alternatives.json lists ${x.dir}, which is not scored yet: run idea-score on it first`;
    const s = readJson(f) as ScoredIdea;
    const ai = aiRule ? pitchTitles(s.evidence.idea).find((t) => opensWithAi(t.title)) : undefined;
    if (ai) return `alternatives.json lists ${x.dir}, whose ${ai.field} "${ai.title}" opens with AI as the headline (R35): ride the known thing, not the AI`;
    out.push({ title: s.evidence.idea.title, report: join(alt, 'report.html'), total: s.total, ...(x.family ? { family: x.family } : {}) });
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
  const evidence = readJson(evFile) as Evidence;
  let raw: unknown;
  try {
    raw = readJson(jFile);
  } catch (e) {
    return `judge.json: ${msg(e)}`;
  }
  const judge = readJudge(raw, cfg);
  if (typeof judge === 'string') return `judge.json: ${judge}`;
  const badRef = refProblem(judge, evidence);
  if (badRef) return `judge.json: ${badRef}`;
  const alts = alternatives(dir);
  if (typeof alts === 'string') return alts;

  // the folder is where it is now (alternatives start from a copy), and the numbers come from the data, not from the file
  evidence.dir = dir;
  evidence.parts = computedParts(evidence, cfg);
  evidence.outlook = growthOutlook(evidence.stats ?? nicheStats([], cfg, now), cfg, 0);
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
