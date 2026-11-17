import { describe, it, expect } from 'vitest';
import { loadIdeaConfig } from '../../src/idea/config.js';
import { STRANGER_LABELS, renderCompare, renderReport } from '../../src/idea/report.js';
import { codeParts, judgeParts, LABELS } from '../../src/idea/score.js';
import { growthOutlook } from '../../src/idea/outlook.js';
import type { Judge, NicheStats, NicheVideo, ScoredIdea } from '../../src/idea/types.js';

const cfg = loadIdeaConfig();
const stats: NicheStats = {
  n: 40, hiddenSubs: 2, small: 20, winners: 9, smallWinners: 6, breakoutShare: 0.3, thin: false,
  day28: { p25: 2000, p50: 10000, p75: 30000 }, viewsPerDay: 900, likesPer1k: 38, commentsPer1k: 4.2, lengthMin: 11,
};
const judge: Judge = {
  stranger: {
    line: 'Three AIs build the same game. One cheats.',
    checks: Object.fromEntries(['oneLine', 'familiar', 'stake', 'visual', 'filmable'].map((k) => [k, { pass: true, why: `${k} holds`, refs: ['o:abc'] }])) as Judge['stranger']['checks'],
  },
  packaging: { score: 70, why: 'stands apart', refs: ['o:abc'] },
  impact: { score: 60, why: 'opens a series', refs: ['c:1'] },
  feasibility: { score: 85, why: 'about four days', refs: ['effortDays'], pass: true },
  grades: { entertaining: 4, useful: 3, trendy: 4 }, rulesOk: true,
  strong: 'small channels win', risk: 'a small build', better: 'one prompt only',
};
const video = (id: string, subs: number, score: number): NicheVideo => ({
  id, title: `Video ${id}`, channel: `Chan ${id}`, channelId: id, subs, views: score * 1000, durationS: 600,
  uploadDate: '2026-09-01', likes: 40, comments: 4, channelMedian: 1000, score, queries: ['q'],
});

function scored(over: Partial<ScoredIdea> = {}, title = 'An agent builds a timer'): ScoredIdea {
  const code = codeParts({ stats, made: [], madeChecked: null, typed: ['ai timer'], searches: 3, signals: { recent: [], asks: [], window: { total: 9, newest: '2026-11-10T00:00:00Z', asOf: '2026-11-10T12:00:00Z' } }, effortDays: 4, trendLifeDays: 30, failures: {} }, cfg);
  return {
    evidence: {
      version: 1, at: '2026-11-10T12:00:00Z', dir: '/r', cheap: false,
      idea: { slug: 'timer', title, searches: ['ai builds timer'], topic: 'ai timer', effortDays: 4, trendLifeDays: 30, package: { promise: 'A timer runs on the first try.', title: 'I gave an agent one page', thumbnail: 'the timer at zero', outlierWhy: 'a clear result in the title', twist: 'one page, no help' }, pitch: { title, packaging: { title: 'I gave an agent one page', thumbnail: 'ONE PAGE' } } },
      sample: [video('a', 5000, 9), video('b', 80000, 4), video('c', 3000, 1)], stats, made: [], madeChecked: null, suggestions: ['ai timer'], typed: [{ search: 'ai timer', suggestion: 'ai timer' }],
      signals: { recent: [], asks: [], window: { total: 9, newest: '2026-11-10T00:00:00Z', asOf: '2026-11-10T12:00:00Z' } }, parts: code, outlook: growthOutlook(stats, cfg, 0), failures: {},
    },
    judge, parts: [...code, ...judgeParts(judge, cfg)], total: 74, partial: false, capped: false,
    verdict: { word: 'go', reason: 'scores 74. small channels win' }, pitchId: 'abcdef12-3456', saved: 'saved: abcdef12 rank 11',
    ...over,
  };
}

describe('renderReport', () => {
  const html = renderReport(scored(), cfg);
  it('puts the verdict and score first, then the outlook, then the parts, then the winners', () => {
    const at = (s: string) => html.indexOf(s);
    expect(at('Go')).toBeGreaterThan(-1);
    expect(at('Go')).toBeLessThan(at('Growth outlook'));
    expect(at('Growth outlook')).toBeLessThan(at('How the score adds up'));
    expect(at('How the score adds up')).toBeLessThan(at('Winners'));
    for (const label of Object.values(LABELS)) expect(html).toContain(label);
  });
  it('marks the subscriber range rough and shows the confidence notes', () => {
    expect(html).toContain('rough, from a general rule');
    expect(html).toMatch(/a new channel usually lands below this range/i);
    expect(html).toMatch(/low confidence: a ranking of niches, not a promise/i);
  });
  it('says how many channels hide their subscribers', () => {
    expect(html).toContain('2 channels hide their subscriber count and are left out');
  });
  it('starts each confidence note with a capital letter', () => {
    expect(html).toContain('A new channel usually lands below this range. Low confidence:');
  });
  it('shows a failed part as failed', () => {
    const s = scored();
    s.parts = s.parts.map((p) => (p.key === 'competition' ? { ...p, score: null, failed: 'no network' } : p));
    expect(renderReport({ ...s, partial: true }, cfg)).toContain('failed: no network');
    expect(renderReport({ ...s, partial: true }, cfg)).toContain('partial');
  });
  it('says too thin when the total is capped', () => {
    expect(renderReport(scored({ capped: true, total: 60 }), cfg)).toContain('too thin');
  });
  it('a broken channel rule shows the drop and no score', () => {
    const out = renderReport(scored({ judge: { ...judge, rulesOk: false, ruleBroken: 'copies a game' }, verdict: { word: 'drop', reason: 'breaks a channel rule: copies a game' } }), cfg);
    expect(out).toContain('dropped: copies a game');
    expect(out).not.toContain('of 100');
  });
  it('escapes text from outside', () => {
    const out = renderReport(scored({}, '<script>alert(1)</script>'), cfg);
    expect(out).not.toContain('<script>alert');
    expect(out).toContain('&lt;script&gt;');
  });
  it('has no em-dash, NaN or undefined, and never promises success', () => {
    for (const out of [html, renderReport(scored({ evidence: { ...scored().evidence, stats: null, outlook: growthOutlook({ ...stats, day28: null }, cfg, 0) } }), cfg)]) {
      expect(out).not.toMatch(/\u2014|NaN|undefined|likely to succeed/);
    }
  });
});

describe('renderCompare, more', () => {
  it('marks the best overall score when it is not a tie', () => {
    const out = renderCompare([scored({ total: 80 }, 'A'), scored({ total: 60 }, 'B')], cfg);
    expect((out.match(/class="n best"/g) ?? []).length).toBe(1);
  });
  it('shows a dropped idea as not scored, outside the ties and the best marks', () => {
    const dropped = scored({ total: 75, judge: { ...judge, rulesOk: false, ruleBroken: 'copies a game' }, verdict: { word: 'drop', reason: 'x' } }, 'Dropped one');
    const out = renderCompare([scored({ total: 74 }, 'Kept one'), dropped], cfg);
    expect(out).toContain('class="rank">dropped');
    expect(out).not.toContain('tie A');
    expect(out).toMatch(/<td class="n">not scored<\/td>/);
  });
});

describe('renderCompare', () => {
  it('orders by total, labels ties, and marks the best value per row', () => {
    const a = scored({ total: 74 }, 'Timer from a spec');
    const b = scored({ total: 71 }, 'Two agents');
    const c = scored({ total: 58 }, 'Game to the web');
    const out = renderCompare([c, a, b], cfg);
    expect(out.indexOf('Timer from a spec')).toBeLessThan(out.indexOf('Game to the web'));
    expect((out.match(/class="rank">tie A/g) ?? []).length).toBe(2);
    expect(out).not.toMatch(/class="rank">1\b/);
    expect(out).toContain('class="rank">3');
    expect((out.match(/class="n best"/g) ?? []).length).toBe(0);
    expect(out).not.toMatch(/\u2014|NaN|undefined/);
  });
});

describe('rough package on the report', () => {
  it('shows the five values, escaped, under a Rough package heading', () => {
    const s = scored();
    s.evidence.idea.package = { promise: 'A <b>timer</b> runs', title: 'T & T', thumbnail: 'zero', outlierWhy: 'clear result', twist: 'one page' };
    const html = renderReport(s, cfg);
    expect(html).toContain('Rough package');
    expect(html).toContain('A &lt;b&gt;timer&lt;/b&gt; runs');
    expect(html).toContain('T &amp; T');
    for (const v of ['zero', 'clear result', 'one page']) expect(html).toContain(v);
  });
  it('an idea gathered before the package existed still renders', () => {
    const s = scored();
    delete (s.evidence.idea as unknown as { package?: unknown }).package;
    expect(() => renderReport(s, cfg)).not.toThrow();
  });
});

describe('stranger test on the pages', () => {
  const failed = (): Judge => ({ ...judge, stranger: { ...judge.stranger, checks: { ...judge.stranger.checks, stake: { pass: false, why: 'nothing can go wrong', refs: ['o:abc'] } } } });
  const old = (): ScoredIdea => {
    const s = scored();
    const { stranger, ...rest } = s.judge;
    return { ...s, judge: rest as unknown as Judge };
  };
  it('shows the stranger line and the five checks with pass or fail and why', () => {
    const out = renderReport(scored({ judge: failed() }), cfg);
    expect(out).toContain('Three AIs build the same game. One cheats.');
    for (const label of Object.values(STRANGER_LABELS)) expect(out).toContain(label);
    expect(out).toMatch(/Something to win or lose[\s\S]*fails[\s\S]*nothing can go wrong/);
    expect(out).toContain('passes');
  });
  it('an idea scored before the stranger test says not tested, and does not crash', () => {
    const out = renderReport(old(), cfg);
    expect(out).toMatch(/Not tested: scored before the stranger test/);
    expect(out).not.toContain('undefined');
  });
  it('the compare page shows each idea\'s stranger line, or that it was not tested', () => {
    const out = renderCompare([scored({}, 'A'), old()], cfg);
    expect(out).toContain('Three AIs build the same game. One cheats.');
    expect(out).toMatch(/no stranger line: scored before the test/);
    expect(out).not.toContain('undefined');
  });
  it('a report with a failed check has no em-dash, NaN or undefined', () => {
    expect(renderReport(scored({ judge: failed() }), cfg)).not.toMatch(/\u2014|NaN|undefined/);
  });
});
