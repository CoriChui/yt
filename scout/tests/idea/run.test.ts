import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { freshDb } from '../helpers.js';
import { getDb } from '../../src/db.js';
import { writeBrief } from '../../src/idea/brief.js';
import { loadIdeaConfig } from '../../src/idea/config.js';
import { readLedger } from '../../src/idea/ledger.js';
import { compareIdeas, gatherIdea, ideaDir, scoreIdea } from '../../src/idea/run.js';
import { getState, setState } from '../../src/db.js';
import { pacificDay } from '../../src/time.js';
import { runSweep } from '../../src/session/sweep.js';
import { upsertSignal } from '../../src/hooks/types.js';
import type { FinderRun } from '../../src/idea/sample.js';
import type { IdeaInput } from '../../src/idea/types.js';

const NOW = new Date('2026-11-10T12:00:00Z');
let root: string;
let cfg: ReturnType<typeof loadIdeaConfig>;
let ledger: string;

const idea = (over: Partial<IdeaInput> = {}): IdeaInput => ({
  slug: 'timer', title: 'An agent builds a timer from a one-page spec', searches: ['ai builds app from spec', 'agent coding challenge', 'ai makes a cli tool'],
  topic: 'ai builds a timer', effortDays: 4, trendLifeDays: 30,
  package: { promise: 'A timer runs on the first try.', title: 'I gave an agent one page', thumbnail: 'the timer at zero', outlierWhy: 'a clear result in the title', twist: 'one page, no help' },
  pitch: { title: 'An agent builds a timer', build: 'a timer', whyNow: 'w', axes: ['useful'], effortDays: 4, trendLifeDays: 30, short: 's', promote: ['r/x'], evidence: ['q:x'], packaging: { title: 'I gave an agent one page', thumbnail: 'ONE PAGE', query: 'ai builds app from spec', outliers: ['o:v1', 'o:v2'] } },
  ...over,
});
const row = (i: number, views: number, subs: number) => ({
  id: `v${i}`, title: `T ${i}`, channel: `C${i}`, channel_id: `c${i}`, view_count: views, duration: 600, queries: ['ai builds app from spec'],
  channelMedian: 1000, score: views / 1000, followers: subs, upload_date: '20261013', like_count: 40, comment_count: 4,
});
const finder = async (cfgPath: string) => {
  const c = JSON.parse(readFileSync(cfgPath, 'utf8')) as { out: string };
  writeFileSync(join(c.out, 'outliers.json'), JSON.stringify(Array.from({ length: 14 }, (_, i) => row(i, 1000 * (i + 1), 2000))));
};
const stubs = { run: finder, rivals: async () => [{ url: 'u', title: 'A timer from a one-page spec', channel: 'X', views: 3000 }], suggest: async () => ['ai build app from scratch'] };
const judge = {
  stranger: {
    line: 'Three AIs build the same game. One cheats.',
    checks: Object.fromEntries(['oneLine', 'familiar', 'stake', 'visual', 'filmable'].map((k) => [k, { pass: true, why: `${k} holds`, refs: ['channel.md'] }])),
  },
  packaging: { score: 70, why: 'stands apart', refs: ['o:v1'] }, impact: { score: 60, why: 'opens a series', refs: ['channel.md'] },
  feasibility: { score: 85, why: 'four days', refs: ['effortDays'], pass: true }, grades: { entertaining: 4, useful: 3, trendy: 4 },
  matches: [], rivals: ['u'],
  rulesOk: true, rulesApplied: ['R1', 'R4', 'R35', 'R41'], strong: 'small channels win', risk: 'a small build', better: 'one prompt only',
};

beforeEach(() => {
  freshDb();
  root = mkdtempSync(join(tmpdir(), 'idea-run-'));
  cfg = { ...loadIdeaConfig(), reportsDir: join(root, 'ideas') };
  ledger = join(root, 'forecasts.jsonl');
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const inZone = <T>(tz: string, f: () => T): T => {
  const was = process.env.TZ;
  process.env.TZ = tz;
  try {
    return f();
  } finally {
    if (was === undefined) delete process.env.TZ;
    else process.env.TZ = was;
  }
};

describe('ideaDir', () => {
  it('gather refuses an idea without its rough package', async () => {
    const bad = (i: IdeaInput) => gatherIdea(i, { now: NOW, cfg, ...stubs });
    const { package: _p, ...bare } = idea();
    await expect(bad(bare as unknown as IdeaInput)).rejects.toThrow(/rough package: promise, title, thumbnail, outlierWhy and twist/);
    await expect(bad(idea({ package: { ...idea().package, twist: ' ' } }))).rejects.toThrow(/rough package: promise, title, thumbnail, outlierWhy and twist/);
  });
  it('is a dated folder with a clean slug', () => {
    expect(inZone('UTC', () => ideaDir(idea({ slug: 'Timer: "1 page"!' }), NOW, cfg))).toBe(join(root, 'ideas', '2026-11-10-timer-1-page'));
  });
  it('uses the local day, not the UTC one', () => {
    expect(inZone('Pacific/Auckland', () => ideaDir(idea(), NOW, cfg))).toBe(join(root, 'ideas', '2026-11-11-timer'));
  });
});

describe('gatherIdea', () => {
  it('writes evidence.json with the five code parts and the outlook', async () => {
    const e = await gatherIdea(idea(), { now: NOW, cfg, ...stubs, log: () => {} });
    expect(existsSync(join(e.dir, 'evidence.json'))).toBe(true);
    expect(e.parts.map((p) => p.key)).toEqual(['demand', 'breakout', 'competition', 'trend', 'influence']);
    expect(e.sample.length).toBe(14);
    expect(e.made).toBeNull();
    expect(e.rivalsChecked?.length).toBe(1);
    expect(e.matchRule).toBe(3);
    expect(e.outlook.views).not.toBeNull();
    expect(e.failures).toEqual({});
  });
  const twenty = Array.from({ length: 20 }, (_, i) => ({ url: `r${i}`, title: `Video ${i}`, channel: 'A', views: 100 * i }));
  it('searches rivals by the package title and the idea\'s own rival searches, and keeps every video for the scorer', async () => {
    const asked: string[][] = [];
    const rivals = async (q: string[]) => { asked.push(q); return twenty; };
    const e = await gatherIdea(idea({ rivalSearches: ['one prompt timer'] }), { now: NOW, cfg, ...stubs, rivals, log: () => {} });
    expect(asked).toEqual([['I gave an agent one page', 'one prompt timer']]);
    expect(e.rivalsChecked).toHaveLength(20);
    const c = e.parts.find((p) => p.key === 'competition')!;
    expect(c.score).toBeNull();
    expect(c.failed).toBe('waiting for the scorer to confirm the rivals');
    const brief = readFileSync(join(e.dir, 'judge-brief.md'), 'utf8');
    expect(brief).toContain('`r19` Video 19');
  });
  it('refuses more than 2 rival searches', async () => {
    await expect(gatherIdea(idea({ rivalSearches: ['a', 'b', 'c'] }), { now: NOW, cfg, ...stubs, log: () => {} })).rejects.toThrow('at most 2');
  });
  it('counts only the rivals and signals the scorer confirmed', async () => {
    for (const [id, title] of [['hn:1', 'A timer from one page spec'], ['hn:2', 'One page about spec sheets']]) {
      upsertSignal({ id, source: 'hn', url: id, title, score: 100 }, NOW);
    }
    const e = await gatherIdea(idea(), { now: NOW, cfg, ...stubs, rivals: async () => twenty, log: () => {} });
    expect(e.signals.recent.map((r) => r.id).sort()).toEqual(['hn:1', 'hn:2']);
    const score = (over: object) => {
      writeFileSync(join(e.dir, 'judge.json'), JSON.stringify({ ...judge, matches: [], rivals: [], ...over }));
      return scoreIdea(e.dir, NOW, { cfg, ledger, save: false });
    };
    const value = (s: ReturnType<typeof score>, k: string) => (typeof s === 'string' ? s : s.parts.find((p) => p.key === k)?.score);
    const none = score({});
    expect([value(none, 'competition'), value(none, 'trend'), value(none, 'influence')]).toEqual([100, 0, 0]);
    const some = score({ matches: ['hn:1'], rivals: ['r1', 'r2'] });
    expect([value(some, 'competition'), value(some, 'trend'), value(some, 'influence')]).toEqual([90, 20, 20]);
    expect(score({ matches: undefined })).toMatch(/^judge\.json: matches is missing/);
    expect(score({ rivals: undefined })).toMatch(/^judge\.json: rivals is missing/);
    expect(score({ rivals: ['nope'] })).toMatch(/rivals names "nope", which is not one of/);
    expect(score({ matches: ['hn:9'] })).toMatch(/matches names "hn:9"/);
  });
  it('rescoring evidence gathered with the old rule fails the parts that depend on it', async () => {
    const e = await gatherIdea(idea(), { now: NOW, cfg, ...stubs, log: () => {} });
    writeFileSync(join(e.dir, 'judge.json'), JSON.stringify(judge));
    const old = JSON.parse(readFileSync(join(e.dir, 'evidence.json'), 'utf8'));
    delete old.matchRule;
    writeFileSync(join(e.dir, 'evidence.json'), JSON.stringify(old));
    const s = scoreIdea(e.dir, NOW, { cfg, ledger, save: false });
    if (typeof s === 'string') throw new Error(s);
    for (const k of ['competition', 'trend', 'influence']) expect(s.parts.find((p) => p.key === k)?.failed).toMatch(/old match rule/);
  });
  it('the quick pass skips the rival search without calling it a failure', async () => {
    const e = await gatherIdea(idea(), { now: NOW, cfg, ...stubs, cheap: true, rivals: async () => { throw new Error('should not run'); }, log: () => {} });
    expect(e.rivalsChecked).toBeNull();
    expect(e.failures).toEqual({});
    expect(e.parts.find((p) => p.key === 'competition')?.failed).toBe('not checked in the quick pass');
  });
  it('a failed finder still writes the evidence, with the parts that needed it failed', async () => {
    const e = await gatherIdea(idea(), { now: NOW, cfg, ...stubs, run: async () => { throw new Error('no network'); }, log: () => {} });
    expect(e.failures.sample).toBe('no network');
    expect(e.parts.find((p) => p.key === 'demand')?.failed).toBe('no network');
    expect(existsSync(join(e.dir, 'evidence.json'))).toBe(true);
  });
  it('says how long it will take before it starts', async () => {
    const lines: string[] = [];
    await gatherIdea(idea(), { now: NOW, cfg, ...stubs, log: (l) => lines.push(l) });
    expect(lines[0]).toMatch(/about 3 to 9 minutes/);
  });
  it('tags the finder and rival calls with one source per gather run, so the sweep reserve can count each run', async () => {
    const seen: Array<string | undefined> = [];
    const run = async (p: string, opts?: { source?: string }) => { seen.push(opts?.source); await finder(p); };
    const rivals = async (_q: string[], _n: Date, source?: string) => { seen.push(source); return []; };
    await gatherIdea(idea(), { now: NOW, cfg, ...stubs, run, rivals, log: () => {} });
    await gatherIdea(idea(), { now: NOW, cfg, ...stubs, run, rivals, log: () => {} });
    expect(seen).toHaveLength(4);
    expect(seen[0]).toMatch(/^gather:/);
    expect(seen[1]).toBe(seen[0]);
    expect(seen[2]).toMatch(/^gather:/);
    expect(seen[2]).not.toBe(seen[0]);
    expect(seen[3]).toBe(seen[2]);
  });
  it('an empty suggestion list is not known, not zero', async () => {
    const e = await gatherIdea(idea(), { now: NOW, cfg, ...stubs, suggest: async () => [], log: () => {} });
    expect(e.suggestions).toBeNull();
    expect(e.typed).toBeNull();
  });
  it('asks YouTube to complete each search and keeps the ones it suggests', async () => {
    const asked: string[] = [];
    const suggest = async (q: string) => {
      asked.push(q);
      return q === 'agent coding challenge' ? ['agent coding challenge 2026', 'agent code'] : ['something else'];
    };
    const e = await gatherIdea(idea(), { now: NOW, cfg, ...stubs, suggest, log: () => {} });
    expect(asked).toEqual(idea().searches);
    expect(e.typed).toEqual([{ search: 'agent coding challenge', suggestion: 'agent coding challenge 2026' }]);
    expect(e.suggestions).toEqual(['something else', 'agent coding challenge 2026', 'agent code']);
    expect(e.parts[0].why).toMatch(/1 of 3 searches YouTube suggests/);
  });
  it('gathering again moves the old judge.json aside, since it judged other evidence', async () => {
    const e = await gatherIdea(idea(), { now: NOW, cfg, ...stubs, log: () => {} });
    writeFileSync(join(e.dir, 'judge.json'), JSON.stringify(judge));
    const lines: string[] = [];
    await gatherIdea(idea(), { now: NOW, cfg, ...stubs, log: (l) => lines.push(l) });
    expect(existsSync(join(e.dir, 'judge.json'))).toBe(false);
    expect(existsSync(join(e.dir, 'judge.old.json'))).toBe(true);
    expect(lines.join('\n')).toMatch(/judge\.old\.json/);
  });
  it('refuses an idea without a slug, a topic or a pitch', async () => {
    await expect(gatherIdea(idea({ topic: undefined as unknown as string }), { now: NOW, cfg, ...stubs, log: () => {} })).rejects.toThrow('the idea needs a slug, a topic and a pitch');
  });
  it('refuses an idea without 3 or 4 searches', async () => {
    await expect(gatherIdea(idea({ searches: ['one'] }), { now: NOW, cfg, ...stubs, log: () => {} })).rejects.toThrow('3 or 4 searches');
  });
});

describe('a pitch built from a sweep breakout', () => {
  const SWEEP_Q = 'can you actually';
  // the sweep finds bk1 under its search; the idea's own finder (no date filter) never returns it
  const sweepFinder: FinderRun = async (cfgPath) => {
    const c = JSON.parse(readFileSync(cfgPath, 'utf8')) as { window: string; out: string };
    const rows = c.window === 'month' ? [{
      id: 'bk1', title: 'Can you actually ship in a day', channel: 'Small', channel_id: 'UCs', followers: 20000, view_count: 90000,
      channelMedian: 6000, score: 15, upload_date: '20261101', duration: 600, queries: [SWEEP_Q],
    }] : [];
    writeFileSync(join(c.out, 'outliers.json'), JSON.stringify(rows));
  };
  const big = async (cfgPath: string) => {
    const c = JSON.parse(readFileSync(cfgPath, 'utf8')) as { out: string };
    writeFileSync(join(c.out, 'outliers.json'), JSON.stringify(Array.from({ length: 14 }, (_, i) => row(i, 30000 * (i + 1), 2000))));
  };
  const fromSweep = (over: Partial<IdeaInput> = {}) => {
    const base = idea({ searches: ['ai builds app from spec', 'agent coding challenge', SWEEP_Q], ...over });
    return { ...base, pitch: { ...base.pitch, packaging: { ...(base.pitch.packaging as Record<string, unknown>), query: SWEEP_Q, outliers: ['o:bk1', 'o:v1'] } } };
  };

  beforeEach(async () => {
    getDb().prepare('INSERT INTO suggestions (query, suggestion, first_seen, last_seen) VALUES (?, ?, ?, ?)').run('t', 'x', NOW.toISOString(), NOW.toISOString());
    const s = await runSweep(new Date(NOW.getTime() - 86400_000), {
      run: sweepFinder, cfg, log: () => {},
      sources: { discoveryQueries: [], sweepQueries: [SWEEP_Q], subreddits: [], feeds: [], hnMinPoints: 100 },
    });
    expect(s.kept).toBe(1);
  });

  it('idea-gather adds the breakout to the sample, marked from the sweep, and idea-score saves the pitch citing it', async () => {
    const e = await gatherIdea(fromSweep(), { now: NOW, cfg, ...stubs, run: big, log: () => {} });
    const bk = e.sample.find((v) => v.id === 'bk1');
    expect(bk).toMatchObject({ from: 'sweep', queries: [SWEEP_Q], views: 90000, subs: 20000, channelMedian: 6000, score: 15, uploadDate: '2026-11-01' });
    writeFileSync(join(e.dir, 'judge.json'), JSON.stringify({ ...judge, packaging: { ...judge.packaging, refs: ['o:bk1', 'o:v1'] } }));
    const s = scoreIdea(e.dir, NOW, { cfg, ledger });
    if (typeof s === 'string') throw new Error(s);
    expect(s.pitchId, s.saved).toBeTruthy();
    expect(s.saved).toMatch(/^saved/);
    const html = readFileSync(join(e.dir, 'report.html'), 'utf8');
    expect(html).toContain(`<span>${SWEEP_Q}</span><b class="num">0 videos</b>`);
    expect(html).toContain('14 videos in the sample');
  });

  it('adding the breakout changes neither the stats nor the outlook', async () => {
    const plain = await gatherIdea(idea({ slug: 'plain', searches: ['ai builds app from spec', 'agent coding challenge', SWEEP_Q] }), { now: NOW, cfg, ...stubs, run: big, log: () => {} });
    getDb().prepare('DELETE FROM sweep_breakouts').run();
    const without = await gatherIdea(idea({ slug: 'without', searches: ['ai builds app from spec', 'agent coding challenge', SWEEP_Q] }), { now: NOW, cfg, ...stubs, run: big, log: () => {} });
    expect(plain.sample.length).toBe(without.sample.length + 1);
    expect(plain.stats).toEqual(without.stats);
    expect(plain.outlook).toEqual(without.outlook);
    expect(plain.parts).toEqual(without.parts);
  });

  it('a pitch whose searches do not include the sweep search gets no breakout', async () => {
    const e = await gatherIdea(idea(), { now: NOW, cfg, ...stubs, run: big, log: () => {} });
    expect(e.sample.some((v) => v.id === 'bk1')).toBe(false);
  });
});

describe('scoreIdea', () => {
  it('adds it up, writes the report and one ledger row', async () => {
    const e = await gatherIdea(idea(), { now: NOW, cfg, ...stubs, log: () => {} });
    writeFileSync(join(e.dir, 'judge.json'), JSON.stringify(judge));
    const s = scoreIdea(e.dir, NOW, { cfg, ledger });
    if (typeof s === 'string') throw new Error(s);
    expect(s.parts.length).toBe(8);
    expect(['go', 'change', 'drop']).toContain(s.verdict.word);
    expect(s.saved).toMatch(/^(saved|rejected|duplicate|rising-again)/);
    expect(existsSync(join(e.dir, 'report.html'))).toBe(true);
    expect(existsSync(join(e.dir, 'scored.json'))).toBe(true);
    const rows = readLedger(ledger);
    expect(rows.length).toBe(1);
    expect(rows[0]).toMatchObject({ type: 'score', slug: 'timer', total: s.total, report: join(e.dir, 'report.html') });
  });
  it('scoring again reuses the saved pitch and adds no second forecast', async () => {
    // a pitch add-pitches accepts: its two cited winners are 20k+ views (imported), its q: ref is a stored suggestion
    getDb().prepare('INSERT INTO suggestions (query, suggestion, first_seen, last_seen) VALUES (?, ?, ?, ?)').run('t', 'x', NOW.toISOString(), NOW.toISOString());
    const big = async (cfgPath: string) => {
      const c = JSON.parse(readFileSync(cfgPath, 'utf8')) as { out: string };
      writeFileSync(join(c.out, 'outliers.json'), JSON.stringify(Array.from({ length: 14 }, (_, i) => row(i, 30000 * (i + 1), 2000))));
    };
    const e = await gatherIdea(idea(), { now: NOW, cfg, ...stubs, run: big, log: () => {} });
    writeFileSync(join(e.dir, 'judge.json'), JSON.stringify(judge));
    const first = scoreIdea(e.dir, NOW, { cfg, ledger });
    if (typeof first === 'string' || !first.pitchId) throw new Error(`first score did not save: ${JSON.stringify(first)}`);
    const again = scoreIdea(e.dir, NOW, { cfg, ledger });
    if (typeof again === 'string') throw new Error(again);
    expect(again.pitchId).toBe(first.pitchId);
    expect(again.saved).toBe(`saved earlier: ${first.pitchId.slice(0, 8)}`);
    expect(readLedger(ledger).length).toBe(1);
  });
  it('a forecast row with the pre-move report path counts as the same report, so scoring again adds no row', async () => {
    const e = await gatherIdea(idea(), { now: NOW, cfg, ...stubs, log: () => {} });
    writeFileSync(join(e.dir, 'judge.json'), JSON.stringify(judge));
    const first = scoreIdea(e.dir, NOW, { cfg, ledger, save: false });
    if (typeof first === 'string') throw new Error(first);
    // the ledger as migrate leaves it: the row names the old folder, the report now sits under the new one
    const old = join(root, 'old-ideas');
    const rows = readLedger(ledger).map((r) => ({ ...r, report: r.type === 'score' ? join(old, relative(cfg.reportsDir, r.report)) : undefined }));
    writeFileSync(ledger, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
    const again = scoreIdea(e.dir, NOW, { cfg, ledger, save: false, legacyIdeas: old });
    if (typeof again === 'string') throw new Error(again);
    expect(readLedger(ledger).length).toBe(1);
  });
  it('recomputes the code parts at score time, so a hand edit cannot change them', async () => {
    const e = await gatherIdea(idea(), { now: NOW, cfg, ...stubs, log: () => {} });
    const ev = JSON.parse(readFileSync(join(e.dir, 'evidence.json'), 'utf8'));
    ev.parts[0].score = 99;
    writeFileSync(join(e.dir, 'evidence.json'), JSON.stringify(ev));
    writeFileSync(join(e.dir, 'judge.json'), JSON.stringify(judge));
    const s = scoreIdea(e.dir, NOW, { cfg, ledger });
    if (typeof s === 'string') throw new Error(s);
    expect(s.parts[0].score).toBe(e.parts[0].score);
  });
  it('an alternative folder gets its own links even with copied evidence', async () => {
    const e = await gatherIdea(idea(), { now: NOW, cfg, ...stubs, log: () => {} });
    const alt = join(root, 'ideas', 'alt');
    mkdirSync(alt, { recursive: true });
    copyFileSync(join(e.dir, 'evidence.json'), join(alt, 'evidence.json'));
    writeBrief(alt, cfg);
    writeFileSync(join(alt, 'judge.json'), JSON.stringify(judge));
    const s = scoreIdea(alt, NOW, { cfg, ledger });
    if (typeof s === 'string') throw new Error(s);
    expect(s.evidence.dir).toBe(alt);
  });
  it('a failed search gives an incomplete verdict, saves nothing and freezes no forecast', async () => {
    const e = await gatherIdea(idea(), { now: NOW, cfg, ...stubs, run: async () => { throw new Error('no network'); }, log: () => {} });
    // no videos came back, so the scorer can only cite what exists
    writeFileSync(join(e.dir, 'judge.json'), JSON.stringify({ ...judge, packaging: { score: 70, why: 'stands apart', refs: ['searches'] } }));
    const s = scoreIdea(e.dir, NOW, { cfg, ledger });
    if (typeof s === 'string') throw new Error(s);
    expect(s.verdict.word).toBe('change');
    expect(s.verdict.reason).toMatch(/incomplete/);
    expect(s.saved).toBe('not saved: the search failed');
    expect(readLedger(ledger)).toEqual([]);
  });
  it('refuses without judge.json and writes nothing', async () => {
    const e = await gatherIdea(idea(), { now: NOW, cfg, ...stubs, log: () => {} });
    expect(scoreIdea(e.dir, NOW, { cfg, ledger })).toBe(`judge.json is missing in ${e.dir}: run yt scout idea-brief ${e.dir}, give the scorer judge-brief.md and evidence.json, and have it write judge.json`);
    expect(existsSync(join(e.dir, 'report.html'))).toBe(false);
    expect(readLedger(ledger)).toEqual([]);
  });
  it('refuses an old judge.json without stranger and writes nothing', async () => {
    const e = await gatherIdea(idea(), { now: NOW, cfg, ...stubs, log: () => {} });
    const { stranger, ...old } = judge;
    writeFileSync(join(e.dir, 'judge.json'), JSON.stringify(old));
    expect(scoreIdea(e.dir, NOW, { cfg, ledger })).toMatch(/^judge\.json: stranger is missing/);
    expect(existsSync(join(e.dir, 'report.html'))).toBe(false);
    expect(readLedger(ledger)).toEqual([]);
  });
  it('refuses a bad judge.json with the reason', async () => {
    const e = await gatherIdea(idea(), { now: NOW, cfg, ...stubs, log: () => {} });
    writeFileSync(join(e.dir, 'judge.json'), JSON.stringify({ ...judge, impact: { score: 60, why: 'x', refs: [] } }));
    expect(scoreIdea(e.dir, NOW, { cfg, ledger })).toMatch(/^judge\.json: impact/);
    expect(readLedger(ledger)).toEqual([]);
  });
  it('refuses a judge ref that is not in the evidence', async () => {
    const e = await gatherIdea(idea(), { now: NOW, cfg, ...stubs, log: () => {} });
    writeFileSync(join(e.dir, 'judge.json'), JSON.stringify({ ...judge, packaging: { score: 70, why: 'x', refs: ['o:made-up'] } }));
    expect(scoreIdea(e.dir, NOW, { cfg, ledger })).toMatch(/^judge\.json: packaging ref "o:made-up" is not in the evidence/);
    expect(existsSync(join(e.dir, 'report.html'))).toBe(false);
  });
  /** Scores a copy of the main idea as an alternative: its own title and package, its own brief and judge.json. */
  const altOf = async (e: { dir: string }, name: string, title: string, pkgTitle = 'A rough alt title') => {
    const alt = join(root, 'ideas', name);
    mkdirSync(alt, { recursive: true });
    const ev = JSON.parse(readFileSync(join(e.dir, 'evidence.json'), 'utf8'));
    ev.idea.title = title;
    ev.idea.package.title = pkgTitle;
    writeFileSync(join(alt, 'evidence.json'), JSON.stringify(ev));
    writeBrief(alt, cfg);
    writeFileSync(join(alt, 'judge.json'), JSON.stringify(judge));
    const s = scoreIdea(alt, NOW, { cfg, ledger, save: false });
    if (typeof s === 'string') throw new Error(s);
    return alt;
  };
  it('links alternatives with their hook family, listed by a path relative to the idea folder', async () => {
    const e = await gatherIdea(idea(), { now: NOW, cfg, ...stubs, log: () => {} });
    const a = await altOf(e, 'alt', 'A timer, built one page at a time');
    const b = await altOf(e, 'alt2', 'The timer nobody could stop');
    writeFileSync(join(e.dir, 'judge.json'), JSON.stringify(judge));
    writeFileSync(join(e.dir, 'alternatives.json'), JSON.stringify([{ dir: '../alt', family: 'result-show' }, { dir: '../alt2', family: 'mystery' }]));
    const s = scoreIdea(e.dir, NOW, { cfg, ledger });
    if (typeof s === 'string') throw new Error(s);
    expect(s.alternatives?.map((x) => x.report)).toEqual([join(a, 'report.html'), join(b, 'report.html')]);
    expect(s.alternatives?.map((x) => x.family)).toEqual(['result-show', 'mystery']);
  });
  it('refuses an alternative that is not scored yet instead of leaving it off', async () => {
    const e = await gatherIdea(idea(), { now: NOW, cfg, ...stubs, log: () => {} });
    writeFileSync(join(e.dir, 'judge.json'), JSON.stringify(judge));
    const nope = join(root, 'ideas', 'nope');
    writeFileSync(join(e.dir, 'alternatives.json'), JSON.stringify([{ dir: nope, family: 'mystery' }, { dir: nope, family: 'how-to' }]));
    expect(scoreIdea(e.dir, NOW, { cfg, ledger })).toBe(`alternatives.json lists ${nope}, which is not scored yet: run idea-score on it first`);
    writeFileSync(join(e.dir, 'alternatives.json'), JSON.stringify({ dir: 'x' }));
    expect(scoreIdea(e.dir, NOW, { cfg, ledger })).toMatch(/^alternatives\.json must be a list of/);
  });
  it('refuses alternatives with no hook family, an unknown one, or fewer than two families', async () => {
    const e = await gatherIdea(idea(), { now: NOW, cfg, ...stubs, log: () => {} });
    await altOf(e, 'alt', 'A timer, built one page at a time');
    await altOf(e, 'alt2', 'The timer nobody could stop');
    writeFileSync(join(e.dir, 'judge.json'), JSON.stringify(judge));
    const write = (v: unknown) => writeFileSync(join(e.dir, 'alternatives.json'), JSON.stringify(v));
    write(['../alt', '../alt2']);
    expect(scoreIdea(e.dir, NOW, { cfg, ledger })).toMatch(/\.\.\/alt has no hook family/);
    write([{ dir: '../alt', family: 'mystery' }, { dir: '../alt2', family: 'vibes' }]);
    expect(scoreIdea(e.dir, NOW, { cfg, ledger })).toMatch(/"vibes", which is not in the hook table/);
    write([{ dir: '../alt', family: 'mystery' }, { dir: '../alt2', family: 'mystery' }]);
    expect(scoreIdea(e.dir, NOW, { cfg, ledger })).toMatch(/span 1 hook family \(mystery\); they need at least two/);
  });
  it('refuses an alternative whose title opens with AI as the headline (R35)', async () => {
    const e = await gatherIdea(idea(), { now: NOW, cfg, ...stubs, log: () => {} });
    await altOf(e, 'alt', 'Can AI Predict a Game 25 Seconds Ahead?');
    await altOf(e, 'alt2', 'The timer nobody could stop');
    writeFileSync(join(e.dir, 'judge.json'), JSON.stringify(judge));
    writeFileSync(join(e.dir, 'alternatives.json'), JSON.stringify([{ dir: '../alt', family: 'mystery' }, { dir: '../alt2', family: 'how-to' }]));
    expect(scoreIdea(e.dir, NOW, { cfg, ledger })).toMatch(/title "Can AI Predict a Game 25 Seconds Ahead\?" opens with AI as the headline \(R35\)/);
  });
  it('flags the pitch against R1, R4, R35 and R41, and a go becomes a change', async () => {
    const bad = idea({ title: 'Can AI Predict a Game 25 Seconds Ahead?', package: { promise: 'x', title: '', thumbnail: ' ', outlierWhy: 'worked', twist: '' } as IdeaInput['package'] });
    // gather refuses the empty package, so the evidence is edited after gathering, as an alternative's would be
    const e = await gatherIdea(idea(), { now: NOW, cfg, ...stubs, log: () => {} });
    const ev = JSON.parse(readFileSync(join(e.dir, 'evidence.json'), 'utf8'));
    ev.idea = { ...ev.idea, title: bad.title, package: bad.package };
    writeFileSync(join(e.dir, 'evidence.json'), JSON.stringify(ev));
    writeFileSync(join(e.dir, 'judge.json'), JSON.stringify(judge));
    const s = scoreIdea(e.dir, NOW, { cfg, ledger, profile: '# Profile\n\n## Audience\n\nx\n' });
    if (typeof s === 'string') throw new Error(s);
    expect(new Set(s.ruleWarnings?.map((w) => w.rule))).toEqual(new Set(['R1', 'R4', 'R35', 'R41']));
    expect(s.verdict.word).not.toBe('go');
  });
  it('the report says hook untested until hook/pick.json exists for the video', async () => {
    const e = await gatherIdea(idea(), { now: NOW, cfg, ...stubs, log: () => {} });
    writeFileSync(join(e.dir, 'judge.json'), JSON.stringify(judge));
    const s = scoreIdea(e.dir, NOW, { cfg, ledger, save: false, hookTested: false });
    if (typeof s === 'string') throw new Error(s);
    expect(s.hookTested).toBe(false);
    expect(readFileSync(join(e.dir, 'report.html'), 'utf8')).toContain('hook untested');
    const t = scoreIdea(e.dir, NOW, { cfg, ledger, save: false, hookTested: true });
    if (typeof t === 'string') throw new Error(t);
    expect(readFileSync(join(e.dir, 'report.html'), 'utf8')).not.toContain('hook untested');
  });
  it('refuses to score without the judge brief', async () => {
    const e = await gatherIdea(idea(), { now: NOW, cfg, ...stubs, log: () => {} });
    writeFileSync(join(e.dir, 'judge.json'), JSON.stringify(judge));
    rmSync(join(e.dir, 'judge-brief.md'));
    expect(scoreIdea(e.dir, NOW, { cfg, ledger })).toMatch(/^judge-brief\.md is missing .*idea-brief/);
  });
  it('without saving, the forecast is frozen but no pitch is saved; scoring again with saving saves it', async () => {
    getDb().prepare('INSERT INTO suggestions (query, suggestion, first_seen, last_seen) VALUES (?, ?, ?, ?)').run('t', 'x', NOW.toISOString(), NOW.toISOString());
    const big = async (cfgPath: string) => {
      const c = JSON.parse(readFileSync(cfgPath, 'utf8')) as { out: string };
      writeFileSync(join(c.out, 'outliers.json'), JSON.stringify(Array.from({ length: 14 }, (_, i) => row(i, 30000 * (i + 1), 2000))));
    };
    const e = await gatherIdea(idea(), { now: NOW, cfg, ...stubs, run: big, log: () => {} });
    writeFileSync(join(e.dir, 'judge.json'), JSON.stringify(judge));
    const draft = scoreIdea(e.dir, NOW, { cfg, ledger, save: false });
    if (typeof draft === 'string') throw new Error(draft);
    expect(draft.pitchId).toBeNull();
    expect(draft.saved).toMatch(/^not saved: scored without saving/);
    expect((getDb().prepare('SELECT COUNT(*) AS n FROM pitches').get() as { n: number }).n).toBe(0);
    const kept = scoreIdea(e.dir, NOW, { cfg, ledger });
    if (typeof kept === 'string') throw new Error(kept);
    expect(kept.pitchId).not.toBeNull();
    expect(readLedger(ledger).map((r) => (r.type === 'score' ? r.pitchId : 'x'))).toEqual([null, kept.pitchId]);
  });
  it('a broken channel rule is not saved and not scored in the ledger', async () => {
    const e = await gatherIdea(idea(), { now: NOW, cfg, ...stubs, log: () => {} });
    writeFileSync(join(e.dir, 'judge.json'), JSON.stringify({ ...judge, rulesOk: false, ruleBroken: 'copies a game' }));
    const s = scoreIdea(e.dir, NOW, { cfg, ledger });
    if (typeof s === 'string') throw new Error(s);
    expect(s.verdict.word).toBe('drop');
    expect(s.saved).toBe('not saved: breaks a channel rule');
    expect(readLedger(ledger)).toEqual([]);
  });
});

describe('compareIdeas', () => {
  it('writes compare.html for scored ideas', async () => {
    const dirs: string[] = [];
    for (const slug of ['a', 'b']) {
      const e = await gatherIdea(idea({ slug }), { now: NOW, cfg, ...stubs, log: () => {} });
      writeFileSync(join(e.dir, 'judge.json'), JSON.stringify(judge));
      scoreIdea(e.dir, NOW, { cfg, ledger });
      dirs.push(e.dir);
    }
    const out = compareIdeas(dirs, NOW, cfg);
    expect(out.endsWith('compare.html')).toBe(true);
    expect(readFileSync(out, 'utf8')).toContain('Pick one idea');
  });
  it('names the compare folder by the local day and time', async () => {
    const e = await gatherIdea(idea(), { now: NOW, cfg, ...stubs, log: () => {} });
    writeFileSync(join(e.dir, 'judge.json'), JSON.stringify(judge));
    scoreIdea(e.dir, NOW, { cfg, ledger });
    expect(inZone('Pacific/Auckland', () => compareIdeas([e.dir], NOW, cfg))).toBe(join(root, 'ideas', '2026-11-11-compare-0100', 'compare.html'));
  });
  it('refuses a folder that was never scored', () => {
    expect(() => compareIdeas([join(root, 'nope')], NOW, cfg)).toThrow(/not scored yet/);
  });
});
