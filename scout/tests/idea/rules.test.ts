import { describe, it, expect } from 'vitest';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CHECKED_RULES, aiHeadlineException, citeProblem, hookPicked, hookTable, laneSentence, opensWithAi, pitchWarnings, ruleSection } from '../../src/idea/rules.js';
import { renderBrief } from '../../src/idea/brief.js';
import { loadIdeaConfig } from '../../src/idea/config.js';
import type { Evidence, IdeaInput } from '../../src/idea/types.js';

const PROFILE = '# P\n\n## Lane\n\nFor curious people who do not code: watch agents build a real game, and see if it works.\n\n## Angles\n\nMystery first.\n';
const idea = (over: Partial<IdeaInput> = {}): IdeaInput => ({
  slug: 's', title: 'Three agents race to rebuild Snake', searches: ['a', 'b', 'c'], topic: 't', effortDays: 3, trendLifeDays: 30,
  package: { promise: 'Snake runs by minute two.', title: 'Rebuilding Snake in a race', thumbnail: 'two snakes, one apple', outlierWhy: 'the title named a clear race', twist: 'we film every failed run' },
  pitch: {},
  ...over,
});
const rulesOf = (i: IdeaInput, profile: string | null = PROFILE) => pitchWarnings(i, { profile }).map((w) => w.rule);

describe('the Idea section of creator-rules.md', () => {
  it('parses the rule ids from the file, including the ones the code decides', () => {
    const ids = ruleSection('Idea').rules.map((r) => r.id);
    for (const id of CHECKED_RULES) expect(ids).toContain(id);
    expect(ruleSection('Idea').text).toContain('R35');
  });
  it('refuses a missing section instead of passing on nothing', () => {
    expect(() => ruleSection('Nope')).toThrow(/no "Nope" section/);
  });
  it('a CHECK still runs when its principle was renumbered', () => {
    const dir = mkdtempSync(join(tmpdir(), 'rules-'));
    const file = join(dir, 'rules.md');
    writeFileSync(file, '## Idea\n- ID65 (grade B, ADAPT): a title.\n');
    const bad = idea({ package: { title: '', thumbnail: '', promise: '' } });
    expect(pitchWarnings(bad, { profile: PROFILE, file }).map((w) => w.rule)).toEqual(['R1', 'R1', 'R1']);
  });
  it('ruleSection reads new-shape ids and citeProblem accepts an old id through the aliases', () => {
    const dir = mkdtempSync(join(tmpdir(), 'rules-'));
    const file = join(dir, 'rules.md');
    writeFileSync(file, '## Idea\n- ID65 (grade B, ADAPT): a title.\n- Gap 9: z\n');
    const s = ruleSection('Idea', file);
    expect(s.rules.map((r) => r.id)).toEqual(['ID65']);
    expect(citeProblem(['R1', 'ID65'], s)).toBeNull();
    expect(citeProblem(['R2'], s)).toMatch(/"R2", which is not a rule/);
  });
  it('a check whose rule left the file is skipped, so the checks follow the file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'rules-'));
    const file = join(dir, 'rules.md');
    writeFileSync(file, '## Idea\n- R1 (grade B, ADAPT): a title.\n- R9 (grade C, ADOPT): ten of these.\n\n## Hook\n- R6 (grade B, ADAPT): x\n');
    const bad = idea({ title: 'Can AI Predict a Game?' });
    expect(pitchWarnings(bad, { profile: PROFILE, file }).map((w) => w.rule)).toEqual([]);
  });
});

describe('the pitch checks', () => {
  it('a clean pitch has no warnings', () => expect(pitchWarnings(idea(), { profile: PROFILE })).toEqual([]));
  it('R35: AI as the headline, in any title the pitch carries', () => {
    for (const t of ['Can AI Predict a Game 25 Seconds Ahead?', 'AI builds a game', 'An AI agent plays Doom', 'Three AIs build the same game', 'How AI beat Tetris', 'Artificial intelligence plays chess']) {
      expect(opensWithAi(t), t).toBe(true);
    }
    for (const t of ['Rebuilding Snake in a race', 'Doom, rebuilt by AI', 'Aim trainer from a spec', 'The agent that cheated at Tetris']) expect(opensWithAi(t), t).toBe(false);
    expect(rulesOf(idea({ title: 'Can AI Predict a Game 25 Seconds Ahead?' }))).toEqual(['R35']);
    const pk = idea({ pitch: { packaging: { title: 'AI plays Snake' } } });
    expect(pitchWarnings(pk, { profile: PROFILE })[0].message).toContain('pitch.packaging.title');
  });
  it('R1: a rough title, a thumbnail sketch and a promise', () => {
    const p = idea().package;
    expect(rulesOf(idea({ package: { ...p, title: ' ' } }))).toEqual(['R1']);
    expect(rulesOf(idea({ package: { ...p, thumbnail: '' } }))).toEqual(['R1']);
    expect(rulesOf(idea({ package: { ...p, promise: '' } }))).toEqual(['R1']);
    expect(rulesOf({ ...idea(), package: undefined } as unknown as IdeaInput)).toContain('R1');
  });
  it('R4: why the outlier worked and the twist', () => {
    const p = idea().package;
    expect(rulesOf(idea({ package: { ...p, outlierWhy: 'good' } }))).toEqual(['R4']);
    expect(rulesOf(idea({ package: { ...p, twist: '' } }))).toEqual(['R4']);
    expect(rulesOf(idea({ package: { ...p, twist: p.outlierWhy } }))).toEqual(['R4']);
  });
  it('R41: one lane sentence in the channel profile', () => {
    expect(rulesOf(idea(), null)).toEqual(['R41']);
    expect(rulesOf(idea(), '# P\n\n## Angles\n\nx\n')).toEqual(['R41']);
    expect(rulesOf(idea(), '## Lane\n\nOne thing. Another thing.\n')).toEqual(['R41']);
    expect(laneSentence(PROFILE)).toMatch(/^For curious people/);
  });
});

describe('citing rule ids', () => {
  const idea_ = ruleSection('Idea');
  it('needs a list of ids from the section', () => {
    expect(citeProblem(undefined, idea_)).toMatch(/rulesApplied must list the Idea rule ids/);
    expect(citeProblem([], idea_)).toMatch(/rulesApplied must list/);
    expect(citeProblem(['R6'], idea_)).toMatch(/"R6", which is not a rule in the Idea section/);
    expect(citeProblem(['R1', 'R35'], idea_)).toBeNull();
  });
});

describe('the hook table and the video folder', () => {
  it('reads the families from config/defaults.json', () => expect(Object.keys(hookTable().families)).toContain('mystery'));
  it('hookPicked looks for hook/pick.json in YT_VIDEO_ROOT', () => {
    const dir = mkdtempSync(join(tmpdir(), 'video-'));
    expect(hookPicked({})).toBe(false);
    expect(hookPicked({ YT_VIDEO_ROOT: dir })).toBe(false);
    writeFileSync(join(dir, 'x'), '');
    mkdirSync(join(dir, 'hook'));
    writeFileSync(join(dir, 'hook', 'pick.json'), '{}');
    expect(hookPicked({ YT_VIDEO_ROOT: dir })).toBe(true);
  });
});

describe('the judge brief', () => {
  const ev = { idea: idea() } as unknown as Evidence;
  it('holds the Idea section, the hook family table and the channel profile, written by code', () => {
    const brief = renderBrief(ev, loadIdeaConfig(), { profile: PROFILE });
    expect(brief).toContain(ruleSection('Idea').text);
    for (const f of Object.keys(hookTable().families)) expect(brief).toContain(`- ${f}: lift`);
    expect(brief).toContain('lift 0.56');
    expect(brief).toContain('Mystery first.');
    expect(brief).toContain('rulesApplied');
  });
  it('names what the code found in the pitch', () => {
    const bad = { idea: idea({ title: 'AI plays Snake' }) } as unknown as Evidence;
    expect(renderBrief(bad, loadIdeaConfig(), { profile: PROFILE })).toContain('- R35: title "AI plays Snake" opens with AI as the headline');
  });
  it('gives the grade scale and the refs this evidence allows', () => {
    const withStats = { idea: idea(), stats: { medianViews: 1 } } as unknown as Evidence;
    const brief = renderBrief(withStats, loadIdeaConfig(), { profile: PROFILE });
    expect(brief).toContain('1 (very weak) to 5 (very strong)');
    expect(brief).toContain('"entertaining": 3');
    expect(brief).toContain('`effortDays`');
    expect(brief).toContain('`stats.medianViews`');
    expect(brief).toContain('not a path into a field');
  });
  it('refuses to write without a channel profile', () => {
    expect(() => renderBrief(ev, loadIdeaConfig(), { profile: null })).toThrow(/no profile\.md/);
  });
});

describe('R35 per-video exception', () => {
  const bad = idea({ title: 'AI builds Doom', package: undefined });
  it('is quiet when the video.json carries allowAiHeadline with why and date', () => {
    const dir = mkdtempSync(join(tmpdir(), 'r35-'));
    writeFileSync(join(dir, 'video.json'), JSON.stringify({ packaging: { allowAiHeadline: { why: 'The AI is the story', date: '2026-11-18' } } }));
    expect(aiHeadlineException({ YT_VIDEO_ROOT: dir })?.why).toBe('The AI is the story');
    expect(pitchWarnings(bad, { profile: null, aiException: aiHeadlineException({ YT_VIDEO_ROOT: dir }) }).some((w) => w.rule === 'R35')).toBe(false);
  });
  it('still warns without it, or with a blank why', () => {
    const dir = mkdtempSync(join(tmpdir(), 'r35-'));
    writeFileSync(join(dir, 'video.json'), JSON.stringify({ packaging: { allowAiHeadline: { why: ' ', date: '2026-11-18' } } }));
    expect(aiHeadlineException({ YT_VIDEO_ROOT: dir })).toBeNull();
    expect(aiHeadlineException({})).toBeNull();
    expect(pitchWarnings(bad, { profile: null }).some((w) => w.rule === 'R35')).toBe(true);
  });
});

describe('R35 per-channel switch', () => {
  const bad = idea({ title: 'AI builds Doom', package: undefined });
  const channel = (hook: unknown) => {
    const dir = mkdtempSync(join(tmpdir(), 'r35-ch-'));
    mkdirSync(join(dir, 'scout'));
    writeFileSync(join(dir, 'config.json'), JSON.stringify({ hook }));
    return join(dir, 'scout');
  };
  it('is off for a channel whose config.json empties hook.aiHeadline, with the owner\'s dated why', () => {
    const configDir = channel({ aiHeadline: {}, why: { aiHeadline: 'owner 2026-12-08: AI is this channel\'s topic' } });
    const a = aiHeadlineException({}, configDir);
    expect(a).toEqual({ why: "owner 2026-12-08: AI is this channel's topic", date: '2026-12-08' });
    expect(pitchWarnings(bad, { profile: null, aiException: a }).some((w) => w.rule === 'R35')).toBe(false);
  });
  it('stays on when the channel keeps a pattern, or empties it without a dated why', () => {
    expect(aiHeadlineException({}, channel({ aiHeadline: { pattern: '^ai' } }))).toBeNull();
    expect(aiHeadlineException({}, channel({ aiHeadline: {} }))).toBeNull();
    expect(aiHeadlineException({}, channel({ aiHeadline: {}, why: { aiHeadline: 'no date here' } }))).toBeNull();
    expect(aiHeadlineException({}, join(tmpdir(), 'no-such-channel', 'scout'))).toBeNull();
  });
  it('the video\'s own exception still wins when both are set', () => {
    const dir = mkdtempSync(join(tmpdir(), 'r35-'));
    writeFileSync(join(dir, 'video.json'), JSON.stringify({ packaging: { allowAiHeadline: { why: 'The AI is the story', date: '2026-11-18' } } }));
    const configDir = channel({ aiHeadline: {}, why: { aiHeadline: 'owner 2026-12-08: topic' } });
    expect(aiHeadlineException({ YT_VIDEO_ROOT: dir }, configDir)?.why).toBe('The AI is the story');
  });
});
