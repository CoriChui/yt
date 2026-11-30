import { describe, it, expect, beforeEach } from 'vitest';
import { join } from 'node:path';
import { freshDb } from '../helpers.js';
import { getDb } from '../../src/db.js';
import { upsertSignal } from '../../src/hooks/types.js';
import { loadIdeaConfig } from '../../src/idea/config.js';
import { aboutIdea, ideaTerms, matchSignals as match, specificTerms } from '../../src/idea/signals.js';
import { codeParts, judgeParts, overall, readJudge as readJudgeWith, refProblem, strangerFail, strangerKeys, tieGroups, verdictOf } from '../../src/idea/score.js';
import { suggestedAs } from '../../src/idea/signals.js';
import type { Evidence, Judge, NicheStats, Part, SignalMatch } from '../../src/idea/types.js';

const cfg = loadIdeaConfig();
const readJudge = (raw: unknown, c = cfg) => readJudgeWith(raw, c);
const matchSignals = (terms: string[], now: Date, c: typeof cfg, up?: Parameters<typeof match>[4]) => match(terms, terms, now, c, up);
const NOW = new Date('2026-11-10T12:00:00Z');
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86400_000);

const stats: NicheStats = {
  n: 40, hiddenSubs: 2, small: 20, winners: 9, smallWinners: 6, breakoutShare: 0.3, thin: false,
  day28: { p25: 2000, p50: 10000, p75: 30000 }, viewsPerDay: 900, likesPer1k: 38, commentsPer1k: 4, lengthMin: 11,
};
const fresh = { total: 400, newest: NOW.toISOString(), asOf: NOW.toISOString() };
const noSignals: SignalMatch = { recent: [], asks: [], window: fresh };
const base = { stats, made: [], madeChecked: 50, typed: ['a', 'b'], searches: 4, signals: noSignals, effortDays: 4, trendLifeDays: 30, failures: {} };
const part = (parts: Part[], key: string) => parts.find((p) => p.key === key)!;

const judge = (over: Partial<Judge> = {}): Record<string, unknown> => ({
  packaging: { score: 80, why: 'stands apart', refs: ['o:abc'] },
  impact: { score: 80, why: 'opens a series', refs: ['c:1'] },
  feasibility: { score: 80, why: 'four days', refs: ['effortDays'], pass: true },
  stranger: {
    line: 'Three AIs build the same game. One cheats.',
    checks: Object.fromEntries(['oneLine', 'familiar', 'stake', 'visual', 'filmable'].map((k) => [k, { pass: true, why: `${k} holds`, refs: ['o:abc'] }])),
  },
  grades: { entertaining: 4, useful: 3, trendy: 4 },
  rulesOk: true, rulesApplied: ['R1', 'R4', 'R35', 'R41'], strong: 'small channels win', risk: 'a small build', better: 'one prompt only',
  ...over,
});

describe('ideaTerms', () => {
  it('keeps the words that matter', () => {
    const t = ideaTerms('An AI agent builds a CLI timer', cfg);
    expect(t).toEqual(expect.arrayContaining(['cli', 'timer']));
    expect(t).not.toContain('an');
  });
});

describe('matching rule', () => {
  it('folds simple plurals and ignores generic words', () => {
    expect(ideaTerms('AI agents make new 3D worlds with models and tools', cfg)).toEqual(['world']);
    expect(ideaTerms('Best free video generator boxes', cfg)).toEqual(['boxe']);
  });
  it('a plural in the title matches the singular in the idea', () => {
    const t = ideaTerms('timer worlds', cfg);
    expect(aboutIdea(t, t, 'Timers and a world')).toBe(true);
  });
  it('a title that only shares the topic words is not about the idea', () => {
    const terms = ideaTerms('An AI agent makes a motion design showreel ai motion graphics tools', cfg);
    const specific = specificTerms(terms, 'ai motion graphics tools', [], cfg);
    expect(aboutIdea(terms, specific, 'Motion graphics tutorial for beginners')).toBe(false);
    expect(aboutIdea(terms, specific, 'Motion design showreel in 2026')).toBe(true);
    expect(aboutIdea(terms, specific, 'Showreel only')).toBe(false);
  });
  // the real case that scored 100 and 74 on unrelated news
  it('everyday and niche words do not match the voice horror game to unrelated news', () => {
    const topic = 'i made a horror game';
    const searches = ['i made a horror game', 'horror game devlog', 'horror game that uses your microphone', 'unreal engine horror game'];
    const terms = ideaTerms(`A horror game in Unreal where the monster calls you with your own recorded words I Made a Horror Game Where Your Own Voice Hunts You ${topic}`, cfg);
    const specific = specificTerms(terms, topic, searches, cfg);
    for (const w of ['horror', 'game', 'own', 'where', 'made']) expect(specific).not.toContain(w);
    for (const t of ['Foltyn Has His Own HORROR GAME..', 'Show HN: I built a game where you are an LLM\'s subagent', 'We made it so every custom character gets their own unique zombie version!', 'A port of the game to your own console']) {
      expect(aboutIdea(terms, specific, t), t).toBe(false);
    }
    expect(aboutIdea(terms, specific, 'A monster that learns your voice')).toBe(true);
  });
});

describe('matchSignals', () => {
  beforeEach(() => freshDb());
  it('takes recent signals and viewer asks that share 2 or more words with the idea', () => {
    upsertSignal({ id: 'hn:1', source: 'hn', url: 'u1', title: 'Agent builds a timer in Rust', score: 300 }, daysAgo(3));
    upsertSignal({ id: 'hn:2', source: 'hn', url: 'u2', title: 'Agent builds a timer again', score: 50 }, daysAgo(20));
    upsertSignal({ id: 'reddit:3', source: 'reddit', url: 'u3', title: 'Timer only', score: 1 }, daysAgo(1));
    const ins = getDb().prepare('INSERT INTO comment_requests (id, video_id, text, likes, published_at, fetched_at) VALUES (?, ?, ?, ?, ?, ?)');
    ins.run('c1', 'v', 'please make a rust timer', 12, NOW.toISOString(), NOW.toISOString());
    ins.run('c2', 'v', 'more timer videos', 3, NOW.toISOString(), NOW.toISOString());
    const m = matchSignals(ideaTerms('rust timer', cfg), NOW, cfg);
    expect(m.recent.map((r) => r.id)).toEqual(['hn:1']);
    expect(m.asks.map((a) => a.id)).toEqual(['c1']);
  });
});

describe('generic words do not match signals', () => {
  beforeEach(() => freshDb());
  it('a signal that shares only generic words with the idea is not about it', () => {
    upsertSignal({ id: 'gh:1', source: 'github', url: 'u1', title: 'AI agent video generation tools', score: 1 }, daysAgo(1));
    upsertSignal({ id: 'gh:2', source: 'github', url: 'u2', title: 'Endless worlds with Unreal', score: 1 }, daysAgo(1));
    const m = matchSignals(ideaTerms('An AI agent builds an endless world in Unreal video generation', cfg), NOW, cfg);
    expect(m.recent.map((r) => r.id)).toEqual(['gh:2']);
  });
});

describe('evidence gathered with the old match rule', () => {
  it('competition, trend and influence fail instead of using the old matches', () => {
    const w = { total: 400, newest: daysAgo(1).toISOString(), asOf: NOW.toISOString() };
    const p = codeParts({ ...base, signals: { recent: [], asks: [], window: w }, oldMatchRule: true }, cfg);
    for (const k of ['competition', 'trend', 'influence']) {
      expect(part(p, k).score).toBeNull();
      expect(part(p, k).failed).toMatch(/old match rule: run idea-gather again/);
    }
  });
});

describe('missing signal data', () => {
  beforeEach(() => freshDb());
  it('matchSignals reports how many signals the window holds and how old the newest one is', () => {
    expect(matchSignals(ideaTerms('agent builds timer', cfg), NOW, cfg).window).toEqual({ total: 0, newest: null, asOf: NOW.toISOString() });
    upsertSignal({ id: 'hn:1', source: 'hn', url: 'u1', title: 'Unrelated post', score: 3 }, daysAgo(4));
    upsertSignal({ id: 'hn:2', source: 'hn', url: 'u2', title: 'Old post', score: 3 }, daysAgo(30));
    const w = matchSignals(ideaTerms('agent builds timer', cfg), NOW, cfg).window!;
    expect(w.total).toBe(1);
    expect(w.newest).toBe(daysAgo(4).toISOString());
  });
  it('trend and influence fail, not score 0, when no signal was collected in the window', () => {
    const signals: SignalMatch = { recent: [], asks: [], window: { total: 0, newest: null, asOf: NOW.toISOString() } };
    const p = codeParts({ ...base, signals }, cfg);
    expect(part(p, 'trend')).toMatchObject({ score: null });
    expect(part(p, 'trend').failed).toMatch(/no signals/);
    expect(part(p, 'influence')).toMatchObject({ score: null });
  });
  it('signals that exist but none about the idea is a real 0, and an older newest signal is said', () => {
    const signals: SignalMatch = { recent: [], asks: [], window: { total: 400, newest: daysAgo(2).toISOString(), asOf: NOW.toISOString() } };
    const t = part(codeParts({ ...base, signals }, cfg), 'trend');
    expect(t.score).toBe(0);
    expect(t.failed).toBeUndefined();
    expect(t.why).toMatch(/newest collected signal is 2 days old/);
  });
  it('trend and influence fail when the newest collected signal is older than 3 days', () => {
    const hit = [{ id: 'hn:1', source: 'hn', title: 't', score: 100, url: 'u' }];
    const at = (days: number): SignalMatch => ({ recent: hit, asks: [], window: { total: 400, newest: daysAgo(days).toISOString(), asOf: NOW.toISOString() } });
    for (const key of ['trend', 'influence']) {
      const p = part(codeParts({ ...base, signals: at(4) }, cfg), key);
      expect(p.score).toBeNull();
      expect(p.failed).toBe('the newest collected signal is 4 days old: run yt scout scout');
    }
    expect(part(codeParts({ ...base, signals: at(3) }, cfg), 'trend').score).toBe(20);
    expect(part(codeParts({ ...base, signals: at(3.5) }, cfg), 'trend').failed).toMatch(/is 4 days old/);
  });
  it('trend and influence fail when the evidence has no signal window', () => {
    const p = codeParts({ ...base, signals: { recent: [], asks: [] } }, cfg);
    expect(part(p, 'trend').failed).toMatch(/no signal window/);
    expect(part(p, 'influence').score).toBeNull();
  });
  it('influence no longer reads the made-videos check, so that check failing does not fail it', () => {
    const p = codeParts({ ...base, made: null, failures: { made: 'quota' } }, cfg);
    expect(part(p, 'influence').failed).toBeUndefined();
    expect(part(p, 'competition').failed).toMatch(/quota/);
  });
});

describe('codeParts', () => {
  it('scores demand, breakout, competition, trend and influence from the data', () => {
    const p = codeParts({ ...base, made: [{ url: 'x', title: 't', channel: 'c', views: 1 }, { url: 'y', title: 't', channel: 'c', views: 1 }] }, cfg);
    expect(part(p, 'demand').score).toBe(60);
    expect(part(p, 'breakout').score).toBe(30);
    expect(part(p, 'competition').score).toBe(96);
    expect(part(p, 'trend').score).toBe(0);
    expect(p.every((x) => x.kind === 'code')).toBe(true);
    expect(p.reduce((s, x) => s + x.weight, 0)).toBe(60);
  });
  it('a thin niche pulls demand and breakout toward a low prior, by how few videos there are', () => {
    const p = codeParts({ ...base, typed: ['a'], stats: { ...stats, small: 2, smallWinners: 1, breakoutShare: 0.5, thin: true } }, cfg);
    expect(part(p, 'breakout')).toMatchObject({ score: 29 });
    expect(part(p, 'breakout').why).toMatch(/too thin to judge/);
    expect(part(p, 'demand').score).toBe(34);
    expect(part(p, 'demand').why).toMatch(/too thin to judge/);
    expect(part(p, 'demand').why).toMatch(/1 of 4 searches YouTube suggests/);
  });
  it('influence stays at most 100', () => {
    const signals: SignalMatch = { recent: [{ id: 'hn:1', source: 'hn', title: 't', score: 900, url: 'u' }], asks: [], window: fresh };
    expect(part(codeParts({ ...base, signals }, cfg), 'influence').score).toBe(100);
  });
  it('a trend that ends before upload scores 0 and says so', () => {
    const signals: SignalMatch = { recent: [{ id: 'hn:1', source: 'hn', title: 't', score: 100, url: 'u' }], asks: [], window: fresh };
    const t = part(codeParts({ ...base, signals, effortDays: 5, trendLifeDays: 10 }, cfg), 'trend');
    expect(t.score).toBe(0);
    expect(t.why).toMatch(/ends before upload/);
    expect(part(codeParts({ ...base, signals }, cfg), 'trend').score).toBe(20);
    expect(part(codeParts({ ...base, signals }, cfg), 'trend').why).toBe('1 signal about it in the last 14 days');
  });
  it('influence adds HN points and other signals, with no bonus for a big maker', () => {
    const signals: SignalMatch = { recent: [{ id: 'hn:1', source: 'hn', title: 't', score: 200, url: 'u' }, { id: 'reddit:1', source: 'reddit', title: 't', score: 1, url: 'u' }], asks: [], window: fresh };
    const made = [{ url: 'x', title: 't', channel: 'big', views: 50000 }];
    const i = part(codeParts({ ...base, signals, made }, cfg), 'influence');
    expect(i.score).toBe(50);
    expect(i.why).toBe('200 HN points, 1 other signal');
  });
  it('an empty sample fails demand instead of scoring it', () => {
    const empty = { ...stats, n: 0, small: 0, smallWinners: 0, breakoutShare: null, thin: true, day28: null };
    expect(part(codeParts({ ...base, stats: empty }, cfg), 'demand')).toMatchObject({ score: null, failed: 'no videos in the sample' });
  });
  it('breakout is the share of small-channel winners times the configured factor, not saturating at 50%', () => {
    const b = (share: number, small = 12) => part(codeParts({ ...base, stats: { ...stats, small, smallWinners: Math.round(share * small), breakoutShare: share } }, cfg), 'breakout').score;
    expect(b(11 / 12)).toBe(92);
    expect(b(0.5)).toBe(50);
    expect(b(1)).toBe(100);
  });
  it('competition is the share of checked videos not about the idea', () => {
    const m = (n: number) => Array.from({ length: n }, (_, i) => ({ url: `u${i}`, title: 't', channel: 'c', views: 1 }));
    expect(part(codeParts({ ...base, made: m(14), madeChecked: 50 }, cfg), 'competition').score).toBe(72);
    expect(part(codeParts({ ...base, made: m(7), madeChecked: 41 }, cfg), 'competition').score).toBe(83);
    expect(part(codeParts({ ...base, made: m(20), madeChecked: 20 }, cfg), 'competition').score).toBe(0);
  });
  it('competition fails, with the count, when fewer than 20 videos were checked', () => {
    const c = part(codeParts({ ...base, made: [{ url: 'u', title: 't', channel: 'c', views: 1 }], madeChecked: 8 }, cfg), 'competition');
    expect(c.score).toBeNull();
    expect(c.failed).toBe('too few checked (8)');
    expect(overall([c], null, cfg).partial).toBe(true);
  });
  it('competition fails when the checked count is not in the evidence', () => {
    const c = part(codeParts({ ...base, made: [], madeChecked: null }, cfg), 'competition');
    expect(c.score).toBeNull();
    expect(c.failed).toMatch(/checked/);
  });
  it('says how many recent videos were checked for competition', () => {
    const c = part(codeParts({ ...base, made: [], madeChecked: 50 }, cfg), 'competition');
    expect(c.why).toBe('0 of the 50 closest videos from the last 12 months are the same idea');
  });
  it('unknown suggestions are said, not counted as none', () => {
    expect(part(codeParts({ ...base, typed: null }, cfg), 'demand').why).toMatch(/search suggestions not known/);
  });
  it('the suggestion bonus counts the searches YouTube suggests, scaled to how many searches there are', () => {
    expect(part(codeParts({ ...base, typed: ['a', 'b', 'c'], searches: 3 }, cfg), 'demand').score).toBe(70);
    expect(part(codeParts({ ...base, typed: [], searches: 3 }, cfg), 'demand').score).toBe(50);
    expect(part(codeParts({ ...base, typed: ['a b'], searches: 3 }, cfg), 'demand').sources).toEqual(['q:a b']);
  });
  it('a failed step fails its parts instead of guessing', () => {
    const p = codeParts({ ...base, stats: null, made: null, failures: { sample: 'no network', made: 'quota' } }, cfg);
    expect(part(p, 'demand')).toMatchObject({ score: null, failed: 'no network' });
    expect(part(p, 'breakout')).toMatchObject({ score: null, failed: 'no network' });
    expect(part(p, 'competition')).toMatchObject({ score: null, failed: 'quota' });
  });
});

describe('suggestedAs', () => {
  it('finds the suggestion that is the search or starts with it', () => {
    expect(suggestedAs('AI builds app', ['ai builds app from spec', 'ai builds'])).toBe('ai builds app from spec');
    expect(suggestedAs('ai builds app', ['ai builds app'])).toBe('ai builds app');
    expect(suggestedAs('ai builds app', ['ai builds apps', 'how ai builds app'])).toBeNull();
  });
});

describe('refProblem', () => {
  const ev = {
    idea: { slug: 's', title: 't', searches: ['a'], topic: 't', effortDays: 4, trendLifeDays: 30, package: { promise: 'A timer runs on the first try.', title: 'I gave an agent one page', thumbnail: 'the timer at zero', outlierWhy: 'a clear result in the title', twist: 'one page, no help' }, pitch: {} },
    sample: [{ id: 'abc' }], stats, typed: [{ search: 'a', suggestion: 'a b' }], suggestions: ['a b'],
    made: [{ url: 'https://youtu.be/m', title: 't', channel: 'c', views: 1 }],
    signals: { recent: [{ id: 'hn:9', source: 'hn', title: 't', score: 1, url: 'https://news/9' }], asks: [{ id: '1', text: 'x', likes: 1 }] },
  } as unknown as Evidence;
  it('accepts refs that point into the evidence', () => {
    const j = readJudge(judge({
      packaging: { score: 80, why: 'x', refs: ['o:abc', 'v:abc', 'q:a b', 'q:a'] },
      impact: { score: 80, why: 'x', refs: ['c:1', 'hn:9', 'https://news/9', 'https://youtu.be/m', 'channel.md', 'outlook'] },
      feasibility: { score: 80, why: 'x', refs: ['effortDays', 'stats.day28'], pass: true },
    })) as Judge;
    expect(refProblem(j, ev)).toBeNull();
  });
  it('names a made-up ref and the part that cites it', () => {
    const j = readJudge(judge({ packaging: { score: 80, why: 'x', refs: ['o:abc', 'o:xyz'] } })) as Judge;
    expect(refProblem(j, ev)).toMatch(/packaging ref "o:xyz" is not in the evidence/);
    const k = readJudge(judge({ feasibility: { score: 80, why: 'x', refs: ['stats.nope'], pass: true } })) as Judge;
    expect(refProblem(k, ev)).toMatch(/feasibility ref "stats.nope"/);
  });
});

describe('readJudge', () => {
  it('accepts a full judge file', () => {
    expect(typeof readJudge(judge())).toBe('object');
  });
  it('refuses a part with no refs, naming the part', () => {
    expect(readJudge(judge({ impact: { score: 80, why: 'x', refs: [] } }))).toMatch(/impact/);
  });
  it('refuses a score outside 0 to 100 and grades outside 1 to 5', () => {
    expect(readJudge(judge({ packaging: { score: 120, why: 'x', refs: ['o:a'] } }))).toMatch(/packaging/);
    expect(readJudge(judge({ grades: { entertaining: 6, useful: 3, trendy: 3 } }))).toMatch(/grades/);
  });
  it('refuses a broken channel rule without saying which', () => {
    expect(readJudge(judge({ rulesOk: false }))).toMatch(/ruleBroken/);
  });
  it('rulesOk is true only when the judge cites Idea rule ids from creator-rules.md', () => {
    const { rulesApplied: _r, ...bare } = judge();
    expect(readJudge(bare)).toMatch(/^rulesOk is true but rulesApplied must list the Idea rule ids/);
    expect(readJudge(judge({ rulesApplied: [] }))).toMatch(/rulesApplied must list/);
    expect(readJudge(judge({ rulesApplied: ['R6'] }))).toMatch(/"R6", which is not a rule in the Idea section/);
    expect(typeof readJudge(judge({ rulesApplied: ['R35'] }))).toBe('object');
    // a judge that broke a rule needs no list: it says which rule instead
    expect(typeof readJudge({ ...bare, rulesOk: false, ruleBroken: 'copies a game' })).toBe('object');
  });
});

describe('overall', () => {
  const all = (score: number | null, failKey?: string): Part[] => {
    const code = codeParts(base, cfg).map((p) => ({ ...p, score, failed: undefined }));
    const j = judgeParts(readJudge(judge()) as Judge, cfg).map((p) => ({ ...p, score }));
    return [...code, ...j].map((p) => (p.key === failKey ? { ...p, score: null, failed: 'no network' } : p));
  };
  it('adds the weighted parts up', () => {
    expect(overall(all(80), stats, cfg)).toEqual({ total: 80, partial: false, capped: false });
  });
  it('a failed part counts 0 and marks the total partial', () => {
    expect(overall(all(80, 'competition'), stats, cfg)).toEqual({ total: 72, partial: true, capped: false });
  });
  it('a thin niche caps the total at 60', () => {
    expect(overall(all(80), { ...stats, thin: true }, cfg)).toEqual({ total: 60, partial: false, capped: true });
  });
});

describe('tieGroups', () => {
  it('groups totals within 5 points of the group top', () => {
    expect(tieGroups([74, 71, 58], 5)).toEqual([[0, 1], [2]]);
    expect(tieGroups([74, 71, 68], 5)).toEqual([[0, 1, 2]]);
    expect(tieGroups([74, 69, 64], 5)).toEqual([[0, 1, 2]]);
    expect(tieGroups([80, 70], 5)).toEqual([[0], [1]]);
    expect(tieGroups([50, 80], 5)).toEqual([[1], [0]]);
  });
});

describe('verdictOf', () => {
  const j = (over: Partial<Judge> = {}) => readJudge(judge(over)) as Judge;
  it('go, change and drop by the totals, and the feasibility gate', () => {
    expect(verdictOf(70, j(), cfg).word).toBe('go');
    expect(verdictOf(50, j(), cfg).word).toBe('change');
    expect(verdictOf(40, j(), cfg).word).toBe('drop');
    const fail = j({ feasibility: { score: 20, why: 'three weeks of work', refs: ['effortDays'], pass: false } });
    expect(verdictOf(70, fail, cfg)).toMatchObject({ word: 'change' });
    expect(verdictOf(70, fail, cfg).reason).toMatch(/three weeks of work/);
    expect(verdictOf(40, fail, cfg).word).toBe('drop');
  });
  it('a failed search makes the verdict incomplete, never go or drop', () => {
    const v = verdictOf(90, j(), cfg, 'no network');
    expect(v.word).toBe('change');
    expect(v.reason).toMatch(/incomplete.*no network.*again/);
  });
  it('a pitch that misses an Idea rule cannot be a go, and the reason names the rule', () => {
    const v = verdictOf(90, j(), cfg, undefined, [{ rule: 'R35', message: 'title "AI plays Snake" opens with AI as the headline' }]);
    expect(v.word).toBe('change');
    expect(v.reason).toMatch(/misses Idea rules: R35/);
    expect(verdictOf(90, j(), cfg, undefined, []).word).toBe('go');
  });
  it('a broken channel rule drops the idea and names the rule', () => {
    const v = verdictOf(90, j({ rulesOk: false, ruleBroken: 'copies a game' }), cfg);
    expect(v).toMatchObject({ word: 'drop' });
    expect(v.reason).toMatch(/copies a game/);
  });
});

type Stranger = { line: string; checks: Record<string, { pass: boolean; why: string; refs: string[] }> };
const strangerOf = (): Stranger => structuredClone(judge().stranger as Stranger);
const withStranger = (f: (s: Stranger) => void) => { const s = strangerOf(); f(s); return judge({ stranger: s } as Partial<Judge>); };
const withLine = (line: string) => withStranger((s) => { s.line = line; });
const withoutCheck = (key: string) => withStranger((s) => { delete s.checks[key]; });
const failing = (key: string, why: string) => readJudge(withStranger((s) => { s.checks[key] = { pass: false, why, refs: ['o:abc'] }; })) as Judge;

describe('stranger test', () => {
  it('refuses a judge.json without stranger, saying the scorer must run again', () => {
    const { stranger, ...old } = judge();
    expect(readJudge(old, cfg)).toMatch(/stranger is missing.*scorer/);
  });
  it('refuses a missing check, naming it', () => {
    expect(readJudge(withoutCheck('visual'), cfg)).toMatch(/stranger\.checks\.visual/);
  });
  it('refuses a check with no refs or no why', () => {
    expect(readJudge(withStranger((s) => { s.checks.familiar.refs = []; }), cfg)).toMatch(/stranger\.checks\.familiar/);
    expect(readJudge(withStranger((s) => { s.checks.stake.why = ' '; }), cfg)).toMatch(/stranger\.checks\.stake/);
  });
  it('refuses a line over 12 words, with the count', () => {
    expect(readJudge(withLine('one two three four five six seven eight nine ten eleven twelve thirteen'), cfg)).toMatch(/13 words.*at most 12/);
  });
  it('counts a hyphenated word once', () => {
    expect(typeof readJudge(withLine('one-line two three four five six seven eight nine ten eleven twelve'), cfg)).toBe('object');
  });
  it('refuses jargon after folding case and plurals', () => {
    expect(readJudge(withLine('Two APIs fight in a Terminal'), cfg)).toMatch(/jargon.*"api"/);
    expect(readJudge(withLine('My terminal wins'), cfg)).toMatch(/"terminal"/);
  });
});

describe('refProblem for the stranger checks', () => {
  it('names a stranger check ref that is not in the evidence', () => {
    const ev = { idea: { effortDays: 4 }, sample: [{ id: 'abc' }], stats, signals: { recent: [], asks: [{ id: '1', text: 'x', likes: 1 }] } } as unknown as Evidence;
    const j = readJudge(withStranger((s) => { s.checks.stake.refs = ['o:nope']; })) as Judge;
    expect(refProblem(j, ev)).toMatch(/stranger\.stake ref "o:nope" is not in the evidence/);
    expect(refProblem(readJudge(judge()) as Judge, ev)).toBeNull();
  });
});

describe('verdictOf with the stranger test', () => {
  it('a failed stranger check makes the verdict at best change, naming the first failed check and its why', () => {
    expect(verdictOf(90, failing('stake', 'nothing can go wrong'), cfg)).toEqual({ word: 'change', reason: 'fails the stranger test: stake: nothing can go wrong' });
    expect(verdictOf(40, failing('stake', 'x'), cfg).word).toBe('drop');
    expect(strangerFail(failing('visual', 'v'))).toEqual({ key: 'visual', why: 'v' });
    expect(strangerFail(readJudge(judge()) as Judge)).toBeNull();
  });
  it('a broken channel rule still drops first', () => {
    const j = readJudge({ ...judge({ rulesOk: false, ruleBroken: 'copies a game' }), stranger: withStranger((s) => { s.checks.stake.pass = false; }).stranger }) as Judge;
    const v = verdictOf(90, j, cfg);
    expect(v.word).toBe('drop');
    expect(v.reason).toMatch(/copies a game/);
  });
  it('the stranger test does not change the total', () => {
    const parts = (j: Judge) => [...codeParts(base, cfg), ...judgeParts(j, cfg)];
    expect(overall(parts(failing('stake', 'x')), stats, cfg)).toEqual(overall(parts(readJudge(judge()) as Judge), stats, cfg));
  });
});

describe('dated events', () => {
  const ev = (name: string, daysUntil: number) => ({ id: `event:${name}`, name, date: '2026-12-01', kind: 'game' as const, topics: [] as string[], source: 'https://x.test', daysUntil });
  beforeEach(() => freshDb());
  it('matchSignals carries the upcoming events that match the idea', () => {
    const up = [ev('Big Game', 2), ev('Other', 5)];
    up[0].topics = ['bigtitle'];
    const m = matchSignals(ideaTerms('agent plays bigtitle', cfg), NOW, cfg, up);
    expect(m.events?.map((e) => e.name)).toEqual(['Big Game']);
  });
  it('a matched event the video can still catch counts toward trend and is a source', () => {
    const signals: SignalMatch = { recent: [], asks: [], window: { total: 50, newest: NOW.toISOString(), asOf: NOW.toISOString() }, events: [ev('Big Game', 10)] };
    const t = part(codeParts({ ...base, signals }, cfg), 'trend');
    expect(t.score).toBeGreaterThan(0);
    expect(t.why).toMatch(/Big Game in 10 days/);
    expect(t.sources).toContain('event:Big Game');
  });
  it('an event sooner than the build takes is named but does not count', () => {
    const signals: SignalMatch = { recent: [], asks: [], window: { total: 50, newest: NOW.toISOString(), asOf: NOW.toISOString() }, events: [ev('Big Game', 2)] };
    const t = part(codeParts({ ...base, signals }, cfg), 'trend');
    expect(t.score).toBe(0);
    expect(t.why).toMatch(/Big Game in 2 days.*too soon/);
  });
  it('evidence without events scores as before', () => {
    const signals: SignalMatch = { recent: [], asks: [], window: { total: 50, newest: NOW.toISOString(), asOf: NOW.toISOString() } };
    expect(part(codeParts({ ...base, signals }, cfg), 'trend').why).not.toMatch(/event|too soon/);
  });
});

describe('stranger checks come from the idea config', () => {
  const STORY = join(import.meta.dirname, '..', '..', '..', 'channels', 'story', 'scout', 'idea.yaml');
  const story = loadIdeaConfig(STORY);
  const withoutFilmable = () => withStranger((s) => { delete s.checks.filmable; });

  it('agent-devlog lists all five, in order', () => {
    expect(strangerKeys(cfg)).toEqual(['oneLine', 'familiar', 'stake', 'visual', 'filmable']);
  });
  it('story lists the checks in its own file, without filmable', () => {
    expect(strangerKeys(story)).toEqual(['oneLine', 'familiar', 'stake', 'visual']);
  });
  it('story accepts a judge.json without filmable; agent-devlog refuses it', () => {
    expect(typeof readJudge(withoutFilmable(), story)).toBe('object');
    expect(readJudge(withoutFilmable(), cfg)).toMatch(/stranger\.checks\.filmable/);
  });
});
