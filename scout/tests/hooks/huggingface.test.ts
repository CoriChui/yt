import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { freshDb, jsonResponse, stubFetch } from '../helpers.js';
import { collectHuggingface, HF_DEFAULTS } from '../../src/hooks/huggingface.js';
import { loadSources, type Sources } from '../../src/config.js';
import { upsertSignal } from '../../src/hooks/types.js';
import { isRising } from '../../src/hooks/rising.js';

const NOW = new Date('2026-11-17T12:00:00Z');
const fx = (n: string) => JSON.parse(readFileSync(`tests/fixtures/${n}`, 'utf8'));
const sources = (hf = {}): Sources => ({
  discoveryQueries: [], sweepQueries: [], subreddits: [], feeds: [], hnMinPoints: 100, huggingface: { ...HF_DEFAULTS, ...hf },
});

beforeEach(() => { freshDb(); });

describe('collectHuggingface', () => {
  it('keeps the buildable models and spaces and drops the noise', async () => {
    const fetchMock = stubFetch(jsonResponse(fx('hf-models.json')), jsonResponse(fx('hf-spaces.json')));
    const s = await collectHuggingface(sources(), NOW);
    expect(s.map((x) => x.id)).toEqual([
      'hf:model:MiniMaxAI/MiniMax-H3-Image',
      'hf:model:labx/Covered-By-Blog',
      'hf:space:huggingface/moe-blogpost',
      'hf:space:dev/voice-clone-demo',
    ]);
    const calls = (fetchMock.mock.calls as unknown[][]).map((c) => String(c[0]));
    expect(calls[0]).toContain('https://huggingface.co/api/models?sort=trendingScore');
    expect(calls[1]).toContain('https://huggingface.co/api/spaces?sort=trendingScore');
  });

  it('keeps an official model derived from its own org base, drops third-party finetunes and quants', async () => {
    stubFetch(jsonResponse(fx('hf-models.json')), jsonResponse([]));
    const ids = (await collectHuggingface(sources(), NOW)).map((x) => x.id);
    expect(ids).toContain('hf:model:MiniMaxAI/MiniMax-H3-Image');
    expect(ids).not.toContain('hf:model:someone/llama-spam-ft');
    expect(ids).not.toContain('hf:model:unsloth/Cool-GGUF');
  });

  it('skipRelations can be emptied to keep finetunes', async () => {
    stubFetch(jsonResponse(fx('hf-models.json')), jsonResponse([]));
    const ids = (await collectHuggingface(sources({ skipRelations: [] }), NOW)).map((x) => x.id);
    expect(ids).toContain('hf:model:someone/llama-spam-ft');
  });

  it('maps a model to a signal with name, link, task and why', async () => {
    stubFetch(jsonResponse(fx('hf-models.json')), jsonResponse(fx('hf-spaces.json')));
    const [m, , sp] = await collectHuggingface(sources(), NOW);
    expect(m).toMatchObject({ source: 'hf', url: 'https://huggingface.co/MiniMaxAI/MiniMax-H3-Image', score: 976 });
    expect(m.title).toBe('Hugging Face model MiniMaxAI/MiniMax-H3-Image (text-to-image): trending, 1,394 likes, 727,110 downloads');
    expect(sp.url).toBe('https://huggingface.co/spaces/huggingface/moe-blogpost');
    expect(sp.title).toContain('The Ultimate MoE Training Handbook');
    expect(sp.title).toContain('712 likes');
  });

  it('config raises the like floor and shrinks the window', async () => {
    stubFetch(jsonResponse(fx('hf-models.json')), jsonResponse(fx('hf-spaces.json')));
    const ids = (await collectHuggingface(sources({ minLikes: 1000, windowDays: 7 }), NOW)).map((x) => x.id);
    expect(ids).toEqual(['hf:model:MiniMaxAI/MiniMax-H3-Image']);
  });

  it('dedupes against what releases already reported', async () => {
    upsertSignal({ id: 'release:https://huggingface.co/blog/x', source: 'release', url: 'https://huggingface.co/labx/Covered-By-Blog', title: 'Hugging Face: Meet it', score: 1 }, NOW);
    upsertSignal({ id: 'release:https://lab/y', source: 'release', url: 'https://lab/y', title: 'Lab: we ship dev/voice-clone-demo today', score: 1 }, NOW);
    stubFetch(jsonResponse(fx('hf-models.json')), jsonResponse(fx('hf-spaces.json')));
    const ids = (await collectHuggingface(sources(), NOW)).map((x) => x.id);
    expect(ids).not.toContain('hf:model:labx/Covered-By-Blog');
    expect(ids).not.toContain('hf:space:dev/voice-clone-demo');
    expect(ids).toContain('hf:model:MiniMaxAI/MiniMax-H3-Image');
  });

  it('survives one endpoint failing and throws when both fail', async () => {
    stubFetch(new Response('slow down', { status: 429 }), jsonResponse(fx('hf-spaces.json')));
    expect((await collectHuggingface(sources(), NOW)).length).toBe(2);
    stubFetch(new Response('', { status: 429 }), new Response('', { status: 500 }));
    await expect(collectHuggingface(sources(), NOW)).rejects.toThrow(/Hugging Face/);
  });

  it('sends no token and a generic user agent', async () => {
    const f = stubFetch(jsonResponse([]), jsonResponse([]));
    await collectHuggingface(sources(), NOW);
    const h = ((f.mock.calls as unknown[][])[0][1] as { headers: Record<string, string> }).headers;
    expect(Object.keys(h).map((k) => k.toLowerCase())).not.toContain('authorization');
    expect(h['User-Agent']).toMatch(/^video-idea-scout/);
  });
});

describe('hf as a chart', () => {
  it('a new entry rises once the chart has history', () => {
    expect(isRising({ score: 500, firstSeen: '2026-11-17T08:00:00Z', source: 'hf' }, null, NOW, true)).toBe(true);
    expect(isRising({ score: 500, firstSeen: '2026-11-17T08:00:00Z', source: 'hf' }, null, NOW, false)).toBe(false);
  });
});

describe('loadSources', () => {
  it('fills huggingface defaults when the block is missing and reads overrides', () => {
    expect(loadSources('tests/fixtures/sources.yaml').huggingface).toEqual(HF_DEFAULTS);
  });
});
