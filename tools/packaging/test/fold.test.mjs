// The word folding the near-duplicate title check uses is a small copy of the idea score's (scout/src/idea/signals.ts).
// Both read the same pinned cases (fixtures/fold-cases.json); scout/tests/idea/fold-parity.test.ts runs the other half.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'
import { loadConfig } from '../../core/lib/project.mjs'
import { foldTerms } from '../lib/fold.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const { config } = loadConfig(null)
const generic = config.packaging.candidates.genericWords

test('foldTerms gives the pinned terms for every case', () => {
  const cases = JSON.parse(readFileSync(join(here, 'fixtures', 'fold-cases.json'), 'utf8'))
  assert.ok(cases.length >= 8)
  for (const c of cases) assert.deepEqual(foldTerms(c.text, generic), c.terms, c.text)
})

test("the generic words are the same as the idea score's", () => {
  const yaml = readFileSync(join(FOUNDATION_ROOT, 'channels', 'agent-devlog', 'scout', 'idea.yaml'), 'utf8')
  const m = yaml.match(/genericWords:\s*\n\s*words:\s*\[([^\]]*)\]/)
  assert.ok(m, 'no genericWords list in channels/agent-devlog/scout/idea.yaml')
  const fromYaml = m[1].split(',').map(w => w.trim()).filter(Boolean)
  assert.deepEqual(generic, fromYaml)
})
