import { describe, it, expect, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { currentReportPath, defaultReportsDir, loadIdeaConfig } from '../../src/idea/config.js';

const SHIPPED = join(import.meta.dirname, '..', '..', '..', 'channels', 'agent-devlog', 'scout', 'idea.yaml');
let dir = '';
afterEach(() => dir && rmSync(dir, { recursive: true, force: true }));

function variant(edit: (text: string) => string): string {
  dir = mkdtempSync(join(tmpdir(), 'idea-cfg-'));
  const f = join(dir, 'idea.yaml');
  writeFileSync(f, edit(readFileSync(SHIPPED, 'utf8')));
  return f;
}

describe('loadIdeaConfig', () => {
  it('loads the shipped file: weights add up to 100, code parts to 60', () => {
    const c = loadIdeaConfig(SHIPPED);
    const all = Object.values(c.weights);
    expect(all.reduce((s, w) => s + w.weight, 0)).toBe(100);
    expect(all.filter((w) => w.kind === 'code').reduce((s, w) => s + w.weight, 0)).toBe(60);
    expect(c.weights.demand.weight).toBe(20);
    expect(c.smallChannel).toMatchObject({ min: 1000, max: 10000 });
    expect(c.thin).toMatchObject({ minSmall: 12, cap: 60 });
    expect(c.subsPer1k).toMatchObject({ low: 0.5, high: 4.6 });
    expect(c.minChecked.value).toBe(20);
    expect(c.minChecked.reason).toMatch(/2026-11-11/);
    expect(c.genericWords.words).toEqual(expect.arrayContaining(['ai', 'agent', 'tools', 'generation', 'free']));
    expect(c.genericWords.reason).toMatch(/2026-11-11/);
    expect(c.staleDays.value).toBe(3);
    expect(c.staleDays.reason).toMatch(/2026-11-11/);
    expect(c.breakoutScale.value).toBe(100);
    expect(c.breakoutScale.reason).toMatch(/2026-11-11/);
    expect(c.decay.points[2]).toEqual([28, 1]);
  });
  it('an explicit reportsDir wins, with ~ expanded', () => {
    const f = variant((t) => `${t}\nreportsDir: "~/somewhere/ideas"\n`);
    expect(loadIdeaConfig(f, '/h', 'story').reportsDir).toBe('/h/somewhere/ideas');
  });
  it('with no reportsDir, a channel reports into its own ideas folder', () => {
    expect(loadIdeaConfig(SHIPPED, '/h', 'story').reportsDir).toBe('/h/Movies/yt/channels/story/ideas');
    expect(loadIdeaConfig(SHIPPED, '/h', 'agent-devlog').reportsDir).toBe('/h/Movies/yt/channels/agent-devlog/ideas');
  });
  it('agent-devlog keeps the old folder while its own is absent and the old one exists', () => {
    const home = mkdtempSync(join(tmpdir(), 'idea-home-'));
    try {
      mkdirSync(join(home, 'Movies', 'yt', 'ideas'), { recursive: true });
      expect(loadIdeaConfig(SHIPPED, home, 'agent-devlog').reportsDir).toBe(join(home, 'Movies', 'yt', 'ideas'));
      expect(loadIdeaConfig(SHIPPED, home, 'story').reportsDir).toBe(join(home, 'Movies', 'yt', 'channels', 'story', 'ideas'));
      mkdirSync(join(home, 'Movies', 'yt', 'channels', 'agent-devlog', 'ideas', '2026-11-18-x'), { recursive: true });
      expect(loadIdeaConfig(SHIPPED, home, 'agent-devlog').reportsDir).toBe(join(home, 'Movies', 'yt', 'channels', 'agent-devlog', 'ideas'));
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
  it('an empty own folder counts as absent, like yt channel path ideas', () => {
    const home = mkdtempSync(join(tmpdir(), 'idea-home-'));
    try {
      mkdirSync(join(home, 'Movies', 'yt', 'ideas'), { recursive: true });
      mkdirSync(join(home, 'Movies', 'yt', 'channels', 'agent-devlog', 'ideas'), { recursive: true });
      expect(loadIdeaConfig(SHIPPED, home, 'agent-devlog').reportsDir).toBe(join(home, 'Movies', 'yt', 'ideas'));
      writeFileSync(join(home, 'Movies', 'yt', 'channels', 'agent-devlog', 'ideas', 'x'), '');
      expect(loadIdeaConfig(SHIPPED, home, 'agent-devlog').reportsDir).toBe(join(home, 'Movies', 'yt', 'channels', 'agent-devlog', 'ideas'));
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
  it('reads channel.paths.ideas and paths.outputBase from the channel config.json, like yt channel path ideas', () => {
    const root = mkdtempSync(join(tmpdir(), 'idea-root-'));
    try {
      mkdirSync(join(root, 'channels', 'story'), { recursive: true });
      mkdirSync(join(root, 'channels', 'other'), { recursive: true });
      mkdirSync(join(root, 'config'), { recursive: true });
      writeFileSync(join(root, 'config', 'defaults.json'), JSON.stringify({ paths: { outputBase: '~/Out' } }));
      writeFileSync(join(root, 'channels', 'story', 'config.json'), JSON.stringify({ channel: { paths: { ideas: '~/Elsewhere/story-ideas' } } }));
      writeFileSync(join(root, 'channels', 'other', 'config.json'), JSON.stringify({ channel: {} }));
      expect(defaultReportsDir('story', '/h', root)).toBe('/h/Elsewhere/story-ideas');
      expect(defaultReportsDir('other', '/h', root)).toBe('/h/Out/channels/other/ideas');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
  it('refuses weights that do not add up to 100', () => {
    const f = variant((t) => t.replace('demand:      { weight: 20', 'demand:      { weight: 21'));
    expect(() => loadIdeaConfig(f)).toThrow('weights add up to 101, not 100');
  });
  it('refuses code parts under 60', () => {
    const f = variant((t) => t.replace('demand:      { weight: 20', 'demand:      { weight: 10').replace('packaging:   { weight: 15', 'packaging:   { weight: 25'));
    expect(() => loadIdeaConfig(f)).toThrow('code parts carry 50, at least 60 needed');
  });
  it('refuses a number without its reason, naming it', () => {
    const f = variant((t) => t.replace(/trend: +\{ weight: 10, kind: code, +reason: "[^"]*" \}/, 'trend:       { weight: 10, kind: code }'));
    expect(() => loadIdeaConfig(f)).toThrow(/trend.*reason/);
  });
  it('loads stranger: 12 words and the jargon list', () => {
    const c = loadIdeaConfig(SHIPPED);
    expect(c.stranger.maxWords).toBe(12);
    expect(c.stranger.jargon).toEqual(['api', 'cli', 'mcp', 'repo', 'sdk', 'llm', 'prompt', 'token', 'deploy', 'backend', 'frontend', 'framework', 'refactor', 'terminal']);
  });
  it('loadIdeaConfig reads the sweep block', () => {
    const { reason, ...nums } = loadIdeaConfig(SHIPPED).sweep;
    expect(nums).toEqual({ maxAgeDays: 30, minSubs: 1000, maxSubs: 50000, minScore: 5, minViews: 10000, reuseDays: 7 });
    expect(reason).toMatch(/formats/);
  });
  it('loadIdeaConfig refuses a sweep block with no reason', () => {
    const f = variant((t) => t.replace(/(sweep:[\s\S]*?)  reason: "[^"]*"/, '$1  note: "x"'));
    expect(() => loadIdeaConfig(f)).toThrow('sweep has no reason');
  });
  it('the story channel carries the same sweep numbers', () => {
    const story = join(import.meta.dirname, '..', '..', '..', 'channels', 'story', 'scout', 'idea.yaml');
    expect(loadIdeaConfig(story, '/h', 'story').sweep).toEqual(loadIdeaConfig(SHIPPED).sweep);
  });
  it('refuses a stranger section without its reason', () => {
    const f = variant((t) => t.replace(/(stranger:[\s\S]*?)  reason: "[^"]*"/, '$1  note: "x"'));
    expect(() => loadIdeaConfig(f)).toThrow(/stranger has no reason/);
  });
});

describe('currentReportPath', () => {
  it('maps a gone path under the old folder to the new folder, leaves other cases alone', () => {
    dir = mkdtempSync(join(tmpdir(), 'idea-rep-'));
    const old = join(dir, 'ideas');
    const neu = join(dir, 'channels', 'agent-devlog', 'ideas');
    mkdirSync(join(neu, '2026-11-01-a'), { recursive: true });
    writeFileSync(join(neu, '2026-11-01-a', 'report.html'), 'x');
    const moved = join(old, '2026-11-01-a', 'report.html');
    expect(currentReportPath(moved, neu, old)).toBe(join(neu, '2026-11-01-a', 'report.html'));
    // a path that exists stays as it is
    expect(currentReportPath(join(neu, '2026-11-01-a', 'report.html'), neu, old)).toBe(join(neu, '2026-11-01-a', 'report.html'));
    // missing with no copy in the new folder stays missing
    const gone = join(old, '2026-11-02-b', 'report.html');
    expect(currentReportPath(gone, neu, old)).toBe(gone);
    // a path outside the old folder, or no old folder (another channel), is not mapped
    const other = join(dir, 'elsewhere', '2026-11-01-a', 'report.html');
    expect(currentReportPath(other, neu, old)).toBe(other);
    expect(currentReportPath(moved, neu, null)).toBe(moved);
  });
});
