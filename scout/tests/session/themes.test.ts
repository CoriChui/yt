import { describe, it, expect, beforeEach } from 'vitest';
import { freshDb } from '../helpers.js';
import type { Db } from '../../src/db.js';
import { buildThemes, genericWords, themeItems, themeTerms, type ThemeItem } from '../../src/session/themes.js';
import type { Sources } from '../../src/config.js';

const NOW = new Date('2026-11-20T12:00:00Z');
let n = 0;
const item = (title: string, channel: string, perDay = 1000, over: Partial<ThemeItem> = {}): ThemeItem => ({
  ref: `v:x${++n}`, channelKey: channel, channel, title, views: perDay * 3, perDay, publishedAt: '2026-11-18T00:00:00Z', from: 'charts', ...over,
});

describe('themeTerms', () => {
  it('folds plurals and drops filler, short and generic words', () => {
    expect(themeTerms('I Built 3 Robots With The Worlds', ['built']).sort()).toEqual(['robot', 'world']);
  });

  it('keeps a named thing with its number whole', () => {
    const t = themeTerms('GTA 6 trailer breakdown');
    expect(t).toContain('gta 6');
    expect(t).toContain('gta');
    expect(themeTerms('Gemini Ultra 4.5 hacked my PC')).toContain('ultra 4.5');
  });

  it('does not make a name out of a count of time', () => {
    const t = themeTerms('I survived 100 Days in Minecraft, Part 2 and Top 10 fails');
    expect(t.filter((x) => x.includes(' '))).toEqual([]);
    expect(t).toContain('minecraft');
  });

  it('keeps a model name that is letters and digits together', () => {
    expect(themeTerms('GPT5 and o3 compared')).toEqual(expect.arrayContaining(['gpt5', 'o3']));
  });
});

describe('buildThemes', () => {
  it('needs 2 separate channels: two videos of one channel are one', () => {
    const items = [item('Minecraft speedrun one', 'A'), item('Minecraft speedrun two', 'A')];
    expect(buildThemes(items)).toEqual([]);
  });

  it('ranks by channel count, then by summed views per day', () => {
    const items = [
      item('Zelda secret found', 'A', 100), item('Zelda secret again', 'B', 100),
      item('Sandwich robot built', 'C', 9000), item('Sandwich robot lives', 'D', 9000),
      item('Sandwich robot dances', 'E', 1),
    ];
    const t = buildThemes(items);
    expect(t.map((x) => x.channels)).toEqual([3, 2]);
    expect(t[0].label).toBe('sandwich');
    // two words that tag the same two videos are one theme with the second as an alias
    expect([t[1].label, ...t[1].aliases].sort()).toEqual(['secret', 'zelda']);
  });

  it('a 3 day climber ranks its best video above a slower one in the same theme', () => {
    const items = [item('Dragon game slow', 'A', 100), item('Dragon game fast', 'B', 5000)];
    const [t] = buildThemes(items);
    expect(t.best.title).toBe('Dragon game fast');
    expect(t.items.map((i) => i.perDay)).toEqual([5000, 100]);
    expect(t.perDaySum).toBe(5100);
  });

  it('a name that tags the same videos as a bigger theme is an alias, not a second line', () => {
    const items = [item('GTA 6 trailer', 'A'), item('GTA 6 map', 'B'), item('GTA gameplay leak', 'C')];
    const t = buildThemes(items);
    expect(t.length).toBe(1);
    expect(t[0].label).toBe('gta');
    expect(t[0].aliases).toEqual(['gta 6']);
  });

  it('leaves out the idea score generic words', () => {
    const items = [item('Amazing robot today', 'A'), item('Amazing robot again', 'B')];
    expect(buildThemes(items, { generic: ['amazing'] }).map((t) => t.label)).toEqual(['robot']);
  });

  // 2026-11-29 live pack: the top themes were "day", "built", "actually", "every", "full", the sweep's own format words.
  it('a format word the sweep searched for is not a theme', () => {
    const sources = { sweepQueries: ['for 100 days', 'i built', 'can you actually'], discoveryQueries: [] } as unknown as Sources;
    const items = [
      item('I Survived 100 Days as Godzilla in Minecraft', 'A'),
      item('100 Days of Deception', 'B'),
      item('I Built a Windmill in the Forest', 'C'),
      item('I Built a Castle in Minecraft', 'D'),
      item('Can You Actually Fish in GTA 6?', 'E'),
    ];
    expect(buildThemes(items, { generic: genericWords(sources) }).map((t) => t.label)).toEqual(['minecraft']);
  });
});

describe('genericWords', () => {
  it('takes the sweep search words but leaves the discovery topics', () => {
    const w = genericWords({ sweepQueries: ['for 100 days'], discoveryQueries: ['nes enemy ai explained'] } as unknown as Sources);
    expect(w).toContain('day');
    expect(w).not.toContain('nes');
  });
});

describe('function words', () => {
  // 2026-11-29 live pack, after the format words went: "his", "her", "she", "they", "now", "all" led the themes.
  it('pronouns and helpers are not themes', () => {
    expect(themeTerms('She Paid Him and Now They All Were Here With Her')).toEqual(['paid']);
  });

  it('christmas keeps its s', () => {
    expect(themeTerms('Top Christmas Songs')).toEqual(['christmas', 'song']);
  });
});

describe('title framing words', () => {
  it('are dropped: full, every, only, top, best, actually, worth', () => {
    expect(themeTerms('【FULL】 Every Windmill Only the Top Best, Actually Worth It?')).toEqual(['windmill']);
  });

  it('caps the list', () => {
    const items: ThemeItem[] = [];
    for (let i = 0; i < 20; i++) items.push(item(`alpha${i}zz story`, 'A'), item(`alpha${i}zz story`, 'B'));
    expect(buildThemes(items, { limit: 5, generic: ['story'] }).length).toBe(5);
  });
});

describe('themeItems', () => {
  let db: Db;
  beforeEach(() => { db = freshDb(); n = 0; });

  const sweep = (started: string) => {
    const id = Number(db.prepare(`INSERT INTO sweeps (started_at, status, reason, units, searches, kept) VALUES (?, 'ok', '', 0, 0, 0)`).run(started).lastInsertRowid);
    db.prepare(`INSERT INTO sweep_breakouts (sweep_id, video_id, title, channel, subs, views, score, upload_date, queries, channel_id) VALUES (?, 'sw1', 'Sweep one', 'Sweep chan', 10, 30000, 9, '2026-11-18', '[]', 'UCsw')`).run(id);
    db.prepare(`INSERT INTO sweep_breakouts (sweep_id, video_id, title, channel, subs, views, score, upload_date, queries, channel_id) VALUES (?, 'swold', 'Old one', 'Old chan', 10, 30000, 9, '2026-10-01', '[]', 'UCold')`).run(id);
  };

  it('collects the last 14 days of sweep breakouts, chart outliers and network flags, one per video', () => {
    sweep('2026-11-19T00:00:00Z');
    const ins = db.prepare(`INSERT INTO chart_videos VALUES (?, 'US', '0', 1, ?, 'Chart chan', ?, ?, 60000, 600, 0, ?, '2026-11-20T10:00:00Z')`);
    ins.run('ch1', 'UCch', 'Chart one', '2026-11-17T12:00:00Z', 8);
    ins.run('ch2', 'UCbig', 'Chart ordinary', '2026-11-17T12:00:00Z', 1.2);
    ins.run('sw1', 'UCsw', 'Sweep one', '2026-11-18T00:00:00Z', 9);
    const items = themeItems(NOW);
    expect(items.map((i) => i.ref).sort()).toEqual(['o:sw1', 'v:ch1']);
    expect(items.find((i) => i.ref === 'v:ch1')!.perDay).toBe(20000);
    expect(items.find((i) => i.ref === 'o:sw1')!.channelKey).toBe('UCsw');
  });
});
