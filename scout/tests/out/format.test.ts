import { describe, it, expect } from 'vitest';
import { esc, splitMessage } from '../../src/out/telegram.js';
import { formatPitch, formatDigest, formatWeekly, formatAlert } from '../../src/out/format.js';
import type { Pitch } from '../../src/pitch/types.js';

const pitch = (over: Partial<Pitch> = {}): Pitch => ({
  id: 'p', createdAt: '2026-11-04T12:00:00Z', title: 'AI builds a game', build: 'Agents build it.', whyNow: 'Hot now.',
  axes: ['entertaining'], evidence: [{ kind: 'video', ref: 'v', url: 'https://youtu.be/v', label: 'Ch: vid', ratio: 6 }],
  effortDays: 4, trendLifeDays: 6, strength: 6, status: 'graded', risingAgain: false,
  scores: { entertaining: 5, useful: 2, trendy: 4 }, rank: 11, ...over,
});

describe('esc', () => {
  it('escapes HTML specials', () => expect(esc('<a&b>')).toBe('&lt;a&amp;b&gt;'));
});

describe('formatPitch', () => {
  it('shows the Short and where to post', () => {
    const t = formatPitch(pitch({ short: 'The <boss> fight', promote: ['itch.io', 'Show HN'] }));
    expect(t).toContain('<i>Short:</i> The &lt;boss&gt; fight');
    expect(t).toContain('<i>Post to:</i> itch.io, Show HN');
    expect(formatPitch(pitch())).not.toContain('Short:');
  });
  it('escapes the title and shows scores and evidence', () => {
    const t = formatPitch(pitch({ title: 'AI <beats> you & me' }));
    expect(t).toContain('AI &lt;beats&gt; you &amp; me');
    expect(t).toContain('entertaining 5');
    expect(t).toContain('<a href="https://youtu.be/v">');
    expect(t).toContain('6x');
  });
  it('tags a rising-again pitch and an already-made video', () => {
    const t = formatPitch(pitch({ risingAgain: true, alreadyMade: { found: true, url: 'https://y/x', channel: 'Big', views: 250000 } }));
    expect(t).toContain('rising again');
    expect(t).toContain('Already made');
    expect(t).toContain('250,000');
  });
});

describe('splitMessage', () => {
  it('keeps every chunk under the limit and every pitch whole', () => {
    const pitches = Array.from({ length: 30 }, (_, i) => pitch({ id: `p${i}`, title: `Pitch number ${i}`, build: 'x'.repeat(300) }));
    const chunks = formatDigest(pitches, 'health ok');
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(4096);
    for (let i = 0; i < 30; i++) {
      const block = formatPitch(pitches[i]);
      expect(chunks.filter((c) => c.includes(block))).toHaveLength(1);
    }
  });
  it('cuts an oversized block at a newline', () => {
    const big = Array.from({ length: 200 }, (_, i) => `line ${i} ${'y'.repeat(40)}`).join('\n');
    const chunks = splitMessage([big], 4096);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) {
      expect(c.length).toBeLessThanOrEqual(4096);
      expect(c.endsWith('y')).toBe(true);
    }
  });
});

describe('message kinds', () => {
  it('an empty digest says nothing strong today and keeps the health line', () => {
    const [m] = formatDigest([], 'collectors 6/6 ok');
    expect(m).toContain('Nothing strong today.');
    expect(m).toContain('collectors 6/6 ok');
  });
  it('weekly shows direction and channels worth adding', () => {
    const [m] = formatWeekly([{ pitch: pitch(), direction: 'fading' }], [{ title: 'New Ch', channelId: 'UCn', bestRatio: 7.5 }]);
    expect(m).toContain('fading');
    expect(m).toContain('New Ch');
    expect(m).toContain('https://www.youtube.com/channel/UCn');
  });
  it('alert leads with breakout', () => {
    expect(formatAlert(pitch())[0]).toMatch(/Breakout/);
  });
  it('no message text uses an em-dash', () => {
    const p = pitch({
      evidence: [
        { kind: 'video', ref: 'v', url: 'https://youtu.be/v', label: 'Ch: vid', ratio: 6 },
        { kind: 'signal', ref: 's', url: 'https://x.test', label: 'HN: s', multiple: 4 },
        { kind: 'signal', ref: 't', url: 'https://y.test', label: 'Lab: t', tier: 'top' },
      ],
    });
    const all = [
      ...formatDigest([p], 'ok'),
      ...formatAlert(p),
      ...formatWeekly([{ pitch: p, direction: 'rising' }], [{ title: 'New Ch', channelId: 'UCn', bestRatio: 7.5 }]),
    ].join('\n');
    expect(all).toContain('6x usual views');
    expect(all).toContain('7.5x outlier');
    expect(all).not.toContain('\u2014');
  });
});
