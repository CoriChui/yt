import test from 'node:test'
import assert from 'node:assert/strict'
import { namesIn, unintroducedNames } from '../lib/clarity.mjs'

const L = (label, text, context = '') => ({ label, id: `${label}-a`, text, context })

test('names a line says: not the first word of a sentence, not I, once each', () => {
  assert.deepEqual(namesIn('Then Rex builds a tank. I think Rex wins. Gemini loses.'), ['Rex'])
  assert.deepEqual(namesIn("Rex's tank beats Gemini's, honestly."), ['Gemini'])
})

test('a name nothing set up is flagged once, on its first line', () => {
  const out = unintroducedNames([L('a', 'Here comes Rex.'), L('b', 'Rex builds a tank.')])
  assert.deepEqual(out, [{ label: 'a', id: 'a-a', name: 'Rex' }])
})

test('a name an earlier line, the picture or voice.terms set up is fine', () => {
  assert.deepEqual(unintroducedNames([L('a', 'A bot called Rex.', 'Rex'), L('b', 'It meets Rex again.')]), [])
  assert.deepEqual(unintroducedNames([L('a', 'The board shows Rex.', 'a scene with Rex on screen')]), [])
  assert.deepEqual(unintroducedNames([L('a', 'It hits the Rhino.')], { known: ['rhino'] }), [])
})

