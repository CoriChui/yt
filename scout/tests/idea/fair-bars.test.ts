import { describe, expect, it } from 'vitest';
import { loadIdeaConfig, type IdeaConfig } from '../../src/idea/config.js';
import { configVersion } from '../../src/idea/ledger.js';
import { growthOutlook } from '../../src/idea/outlook.js';
import { codeParts } from '../../src/idea/score.js';
import { nicheStats, smallWins } from '../../src/idea/stats.js';
import type { NicheVideo } from '../../src/idea/types.js';

const cfg = loadIdeaConfig();
const bare: IdeaConfig = { ...cfg, smallWin: undefined, sizeNotes: undefined };
const NOW = new Date('2026-11-30T00:00:00Z');
const v = (id: string, score: number, views: number, channelMedian: number, subs = 5000): NicheVideo => ({
  id, title: id, channel: id, channelId: id, subs, views, durationS: 600, uploadDate: '2026-10-01', likes: null, comments: null, channelMedian, score, queries: ['q'],
});
const list = [
  v('win', 12, 24000, 2000), v('sleepy', 100, 20000, 200), v('tooFewViews', 30, 3000, 100), v('threeX', 4, 40000, 10000),
  v('bigChannel', 50, 900000, 18000, 400000), v('flop', 0.5, 500, 1000),
];

describe('the size-fair bar of "Small channels win"', () => {
  it('needs both the ratio and the views, on a small channel', () => {
    expect(smallWins(list, cfg)).toMatchObject({ small: 5, smallWinners: 2, breakoutShare: 0.4, smallWin: { minX: 10, minViews: 10000 } });
  });
  it('counts a win on a sleepy channel apart', () => expect(smallWins(list, cfg).sleepyWins).toBe(1));
  it('without smallWin it counts as before', () => {
    const s = smallWins(list, bare);
    expect(s.smallWinners).toBe(4);
    expect(s).not.toHaveProperty('smallWin');
  });
  it('leaves the winners list and views per day on winnerX', () => {
    expect(nicheStats(list, cfg, NOW).winners).toBe(nicheStats(list, bare, NOW).winners);
    expect(nicheStats(list, cfg, NOW).viewsPerDay).toBe(nicheStats(list, bare, NOW).viewsPerDay);
  });
  it('says the bar and the sleepy wins in the part', () => {
    const p = codeParts({ stats: nicheStats(list, cfg, NOW), made: null, madeChecked: null, typed: null, searches: 1, signals: { recent: [], asks: [] }, effortDays: 4, trendLifeDays: 30, failures: {} }, cfg).find((x) => x.key === 'breakout')!;
    expect(p.why).toContain('2 of 5 small-channel videos beat 10x their usual views and 10k views; 1 of those on channels that usually get very few views');
  });
  it('a new bar is a new config version, a note or the sleepy line is not', () => {
    const at = configVersion(cfg);
    expect(configVersion({ ...cfg, smallWin: { ...cfg.smallWin!, minX: 8 } })).not.toBe(at);
    expect(configVersion({ ...cfg, smallWin: { ...cfg.smallWin!, sleepyMedian: 1 } })).toBe(at);
    expect(configVersion({ ...cfg, sizeNotes: [] })).toBe(at);
  });
});

describe('size notes', () => {
  const notes = (subject: string, c = cfg) => growthOutlook(nicheStats(list, c, NOW), c, 0, subject).confidence.notes.join(' | ');
  it('show only when the idea names the word', () => {
    expect(notes('I made a Horror game')).toContain('under 100 subscribers');
    expect(notes('a cozy farm game')).not.toContain('under 100 subscribers');
    expect(notes('horrorful things')).not.toContain('under 100 subscribers');
    expect(notes('I made a horror game', bare)).not.toContain('under 100 subscribers');
  });
  it('change no range', () => {
    expect(growthOutlook(nicheStats(list, cfg, NOW), cfg, 0, 'horror').views).toEqual(growthOutlook(nicheStats(list, bare, NOW), bare, 0, 'horror').views);
  });
});
