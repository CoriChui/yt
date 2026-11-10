import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { suggestFor } from '../hooks/suggest.js';
import { addPitches } from '../session/add.js';
import { searchRecent, type RecentVideo } from '../yt/recent.js';
import { loadIdeaConfig, type IdeaConfig } from './config.js';
import { appendLedger, ledgerFile, weightsVersion } from './ledger.js';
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

function checkIdea(idea: IdeaInput): void {
  if (!idea || typeof idea.title !== 'string' || !idea.title.trim()) throw new Error('the idea needs a title');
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
  const sample = await runSample(idea.searches, dir, o.now, o.run);
  if (sample.error) failures.sample = sample.error;
  log(`  ${sample.videos.length} videos`);

  log('search suggestions');
  let suggestions: string[] | null = null;
  try {
    suggestions = (await (o.suggest ?? suggestFor)(idea.topic, o.now)).slice(0, 10);
  } catch (e) {
    failures.suggest = msg(e);
  }

  let made: RecentVideo[] | null = null;
  if (!o.cheap) {
    log('who made it in the last 30 days');
    try {
      // the search returns the most viewed recent videos on the topic; only the ones about this idea count
      made = (await (o.made ?? ((t, now) => searchRecent(t, now)))(idea.topic, o.now)).filter((m) => aboutIdea(terms, m.title));
    } catch (e) {
      failures.made = msg(e);
    }
  }

  const signals = matchSignals(terms, o.now, cfg);
  const stats = sample.error && !sample.videos.length ? null : nicheStats(sample.videos, cfg, o.now);
  const parts = codeParts({ stats, made, suggestions, signals, effortDays: idea.effortDays, trendLifeDays: idea.trendLifeDays, failures }, cfg);
  const evidence: Evidence = {
    version: 1, at: o.now.toISOString(), dir, cheap: !!o.cheap, idea, sample: sample.videos, stats, made, suggestions, signals, parts,
    outlook: growthOutlook(stats ?? nicheStats([], cfg, o.now), cfg, 0), failures,
  };
  writeFileSync(join(dir, 'evidence.json'), `${JSON.stringify(evidence, null, 2)}\n`);
  log(`evidence: ${join(dir, 'evidence.json')}`);
  return evidence;
}

const readJson = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'));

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

  const parts = [...evidence.parts, ...judgeParts(judge, cfg)];
  const { total, partial, capped } = overall(parts, evidence.stats, cfg);
  const verdict = verdictOf(total, judge, cfg);
  let pitchId: string | null = null;
  let saved = 'not saved: breaks a channel rule';
  if (judge.rulesOk) {
    const pitch = { ...evidence.idea.pitch, scores: judge.grades, effortDays: evidence.idea.effortDays, trendLifeDays: evidence.idea.trendLifeDays };
    const r = addPitches([pitch], now)[0];
    pitchId = r.id ?? null;
    saved = r.id ? `${r.status}: ${r.id.slice(0, 8)} rank ${r.rank}` : `${r.status}: ${r.reason ?? 'not saved'}`;
  }
  const scored: ScoredIdea = { evidence, judge, parts, total, partial, capped, verdict, pitchId, saved, alternatives: alternatives(dir) };
  const report = join(dir, 'report.html');
  writeFileSync(report, renderReport(scored, cfg));
  writeFileSync(join(dir, 'scored.json'), `${JSON.stringify(scored, null, 2)}\n`);
  if (judge.rulesOk) {
    appendLedger({
      type: 'score', at: now.toISOString(), pitchId, slug: evidence.idea.slug, report, total, partial,
      parts: parts.map((p) => ({ key: p.key, score: p.score, weight: p.weight })), weightsVersion: weightsVersion(cfg), outlook: evidence.outlook,
    }, o.ledger ?? ledgerFile());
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
