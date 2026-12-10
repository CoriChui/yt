// skills/shorts/SKILL.md: the drafting brief for a Short. The refusal without a style points at its step 2.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { NO_STYLE } from '../../motion/lib/short-style.mjs'

const text = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'skills', 'shorts', 'SKILL.md'), 'utf8')
const step = (n) => text.match(new RegExp(`^${n}\\. \\*\\*([^*]+)\\*\\*`, 'm'))?.[1]

test('step 2 is the style bakeoff, the step the no-style refusal names', () => {
  assert.match(NO_STYLE, /skills\/shorts\/SKILL\.md, step 2/)
  assert.equal(step(2), 'The style.')
  // the bakeoff's own steps live in style.md, which step 2 points at
  const two = text.slice(text.indexOf('2. **The style.**'), text.indexOf('3. **The pieces.**'))
  assert.match(two, /style\.md/)
  const bake = two + readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'skills', 'shorts', 'style.md'), 'utf8')
  assert.match(two, /style bakeoff/)
  assert.match(bake, /2 or 3 distinct directions/)
  assert.match(bake, /style gate \(gate 3\)/)
  assert.match(two, /shorts\.style/)
  assert.match(bake, /another video's style only when the owner says so/)
})

test('the brief names the self-checks, the storyboard strip, the phone look copy and the Resolve build', () => {
  for (const s of ['yt cut lint shorts/<name>/cut.json', 'yt cut qa shorts/<name>/cut.json --final', 'yt cut strip shorts/<name>/cut.json', 'yt cut review --copy shorts/<name>/cut.json', 'yt build shorts/<name>/cut.json --resolve', 'one still a second']) {
    assert.ok(text.includes(s), `missing: ${s}`)
  }
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map(step), ['The beats.', 'The style.', 'The pieces.', 'The motion list.', 'Self-checks, before the owner sees anything.', 'The storyboard.', 'The phone look check and Resolve, after the owner\'s yes.'])
})

test('the owner gates 1 to 9 are named in order', () => {
  const gates = text.slice(text.indexOf('## Owner gates for Shorts'), text.indexOf('## Report'))
  const nums = [...gates.matchAll(/^(\d)\. /gm)].map((m) => Number(m[1]))
  assert.deepEqual(nums, [1, 2, 3, 4, 5, 6, 7, 8, 9])
  assert.match(gates, /^3\. The video's Shorts style/m)
  assert.match(gates, /^4\. Each Short's storyboard/m)
  assert.match(gates, /^6\. The look check on the phone/m)
})
