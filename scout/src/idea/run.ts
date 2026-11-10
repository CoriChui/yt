import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { suggestFor } from '../hooks/suggest.js';
import { addPitches } from '../session/add.js';
import { searchRecent, type RecentVideo } from '../yt/recent.js';
import { loadIdeaConfig, type IdeaConfig } from './config.js';
import { appendLedger, ledgerFile, readLedger, weightsVersion } from './ledger.js';
import { growthOutlook } from './outlook.js';
import { renderCompare, renderReport } from './report.js';
import { runSample, type FinderRun } from './sample.js';
import { codeParts, judgeParts, overall, readJudge, verdictOf } from './score.js';
import { aboutIdea, ideaTerms, matchSignals } from './signals.js';
import { nicheStats } from './stats.js';
import type { Evidence, IdeaInput, ScoredIdea } from './types.js';

/**
 * The two phases of /yt:idea around the scorer agent: idea-gather collects the evidence and computes the code
 * parts (no judgement), the scorer writes judge.json from that evidence, idea-score adds it up, saves the pitch,
 * freezes the forecast and writes the report. idea-compare puts scored ideas side by side.
 */

const day = (now: Date) => now.toISOString().slice(0, 10);
const cleanSlug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'idea';
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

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
}

export async function gatherIdea(idea: IdeaInput, o: GatherOptions): Promise<Evidence> {
  checkIdea(idea);
  const cfg = o.cfg ?? loadIdeaConfig();
  const log = o.log ?? ((l: string) => console.log(l));
  const dir = ideaDir(idea, o.now, cfg);
  mkdirSync(dir, { recursive: true });
  const n = idea.searches.length;
  log(`about ${n} to ${n * 3} minutes: ${n} searches, 1 to 3 minutes each${o.cheap ? ' (quick pass)' : ''}`);
  const failures: Record<string, string> = {};
  const terms = ideaTerms(`${idea.title} ${idea.topic}`);

  log('searching: the outlier finder, every result');
  const sample = await runSample(idea.searches, dir, o.now, o.run, join(cfg.reportsDir, '.finder-cache'));
  if (sample.error) failures.sample = sample.error;
  log(`  ${sample.videos.length} videos`);

  log('search suggestions');
  let suggestions: string[] | null = null;
  try {
    // the suggestion fetch returns an empty list when it fails, so an empty list means "not known"
    const got = (await (o.suggest ?? suggestFor)(idea.topic, o.now)).slice(0, 10);
    suggestions = got.length ? got : null;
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
      made = recent.filter((m) => aboutIdea(terms, m.title));
    } catch (e) {
      failures.made = msg(e);
    }
  }

  const signals = matchSignals(terms, o.now, cfg);
  const stats = sample.error && !sample.videos.length ? null : nicheStats(sample.videos, cfg, o.now);
  const evidence: Evidence = {
    version: 1, at: o.now.toISOString(), dir, cheap: !!o.cheap, idea, sample: sample.videos, stats, made, madeChecked, suggestions, signals,
    parts: [], outlook: growthOutlook(stats ?? nicheStats([], cfg, o.now), cfg, 0), failures,
  };
  evidence.parts = computedParts(evidence, cfg);
  writeFileSync(join(dir, 'evidence.json'), `${JSON.stringify(evidence, null, 2)}\n`);
  log(`evidence: ${join(dir, 'evidence.json')}`);
  return evidence;
}

const readJson = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'));

/** The code parts from the stored data. idea-score computes them again, so a hand edit of evidence.json can't change them. */
function computedParts(e: Evidence, cfg: IdeaConfig) {
  return codeParts({
    stats: e.stats, made: e.made, madeChecked: e.madeChecked ?? null, suggestions: e.suggestions, signals: e.signals,
    effortDays: e.idea.effortDays, trendLifeDays: e.idea.trendLifeDays, failures: e.failures ?? {},
  }, cfg);
}

/** The alternatives listed in <dir>/alternatives.json (folders already scored), for the report. */
function alternatives(dir: string): ScoredIdea['alternatives'] {
  const file = join(dir, 'alternatives.json');
  if (!existsSync(file)) return undefined;
  const dirs = readJson(file) as string[];
  return dirs.flatMap((d) => {
    const f = join(d, 'scored.json');
    if (!existsSync(f)) return [];
    const s = readJson(f) as ScoredIdea;
    return [{ title: s.evidence.idea.title, report: join(d, 'report.html'), total: s.total }];
  });
}

export function scoreIdea(dir: string, now: Date, o: { cfg?: IdeaConfig; ledger?: string } = {}): ScoredIdea | string {
  const cfg = o.cfg ?? loadIdeaConfig();
  const evFile = join(dir, 'evidence.json');
  if (!existsSync(evFile)) return `evidence.json is missing in ${dir}: run idea-gather first`;
  const jFile = join(dir, 'judge.json');
  if (!existsSync(jFile)) return `judge.json is missing in ${dir}`;
  const evidence = readJson(evFile) as Evidence;
  let raw: unknown;
  try {
    raw = readJson(jFile);
  } catch (e) {
    return `judge.json: ${msg(e)}`;
  }
  const judge = readJudge(raw);
  if (typeof judge === 'string') return `judge.json: ${judge}`;

  // the folder is where it is now (alternatives start from a copy), and the numbers come from the data, not from the file
  evidence.dir = dir;
  evidence.parts = computedParts(evidence, cfg);
  evidence.outlook = growthOutlook(evidence.stats ?? nicheStats([], cfg, now), cfg, 0);
  const sampleFailed = evidence.failures?.sample;
  const parts = [...evidence.parts, ...judgeParts(judge, cfg)];
  const { total, partial, capped } = overall(parts, evidence.stats, cfg);
  const verdict = verdictOf(total, judge, cfg, sampleFailed);
  const earlier = existsSync(join(dir, 'scored.json')) ? (readJson(join(dir, 'scored.json')) as ScoredIdea).pitchId : null;
  let pitchId: string | null = null;
  let saved: string;
  if (!judge.rulesOk) saved = 'not saved: breaks a channel rule';
  else if (sampleFailed) saved = 'not saved: the search failed';
  else if (earlier) {
    pitchId = earlier;
    saved = `saved earlier: ${earlier.slice(0, 8)}`;
  } else {
    const pitch = { ...evidence.idea.pitch, scores: judge.grades, effortDays: evidence.idea.effortDays, trendLifeDays: evidence.idea.trendLifeDays };
    const r = addPitches([pitch], now)[0];
    pitchId = r.id ?? null;
    saved = r.id ? `${r.status}: ${r.id.slice(0, 8)} rank ${r.rank}` : `${r.status}: ${r.reason ?? 'not saved'}`;
  }
  const scored: ScoredIdea = { evidence, judge, parts, total, partial, capped, verdict, pitchId, saved, alternatives: alternatives(dir) };
  const report = join(dir, 'report.html');
  writeFileSync(report, renderReport(scored, cfg));
  writeFileSync(join(dir, 'scored.json'), `${JSON.stringify(scored, null, 2)}\n`);
  const ledger = o.ledger ?? ledgerFile();
  const version = weightsVersion(cfg);
  // one forecast per idea folder and result: scoring again with the same outcome adds nothing
  const same = readLedger(ledger).some((r) => r.type === 'score' && r.report === report && r.total === total && r.pitchId === pitchId && r.weightsVersion === version);
  if (judge.rulesOk && !sampleFailed && !same) {
    appendLedger({
      type: 'score', at: now.toISOString(), pitchId, slug: evidence.idea.slug, report, total, partial,
      parts: parts.map((p) => ({ key: p.key, score: p.score, weight: p.weight })), weightsVersion: version, outlook: evidence.outlook,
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
  const out = join(cfg.reportsDir, `${day(now)}-compare-${now.toISOString().slice(11, 16).replace(':', '')}`);
  mkdirSync(out, { recursive: true });
  const file = join(out, 'compare.html');
  writeFileSync(file, renderCompare(list, cfg));
  return file;
}
