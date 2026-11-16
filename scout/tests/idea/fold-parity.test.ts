import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { loadIdeaConfig } from '../../src/idea/config.js';
import { ideaTerms } from '../../src/idea/signals.js';

describe('word folding parity with the packaging check', () => {
  it('ideaTerms gives the same pinned terms as the packaging copy', () => {
    const file = join(import.meta.dirname, '..', '..', '..', 'tools', 'packaging', 'test', 'fixtures', 'fold-cases.json');
    const cases = JSON.parse(readFileSync(file, 'utf8')) as { text: string; terms: string[] }[];
    const cfg = loadIdeaConfig();
    expect(cases.length).toBeGreaterThanOrEqual(8);
    for (const c of cases) expect(ideaTerms(c.text, cfg), c.text).toEqual(c.terms);
  });
});
