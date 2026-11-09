// Every command the owner types on camera that changes state prints how to undo it (guard 10). A new
// state-changing command goes on this list with its undo line.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'
import { resolveTool, scoutArgsError } from '../lib/dispatch.mjs'

const STATE_CHANGES = [
  { command: 'yt marker <name>', file: 'tools/marker/marker.mjs', undo: /Undo: yt marker undo/ },
  { command: 'yt hook pick <id>', file: 'tools/hook/hook.mjs', undo: /undo: yt hook pick --clear/ },
  { command: 'yt scout verdict <id> <word>', file: 'scout/src/session/verdicts.ts', undo: /undo: yt scout verdict-undo/ },
  { command: 'yt shipped <video-id>', file: 'tools/measure/measure.mjs', undo: /undo: yt shipped --clear/ },
  { command: 'yt storyboard approve --words', file: 'tools/storyboard/storyboard.mjs', undo: /undo: yt storyboard approve --clear/ },
]

for (const c of STATE_CHANGES) {
  test(`${c.command} prints its undo`, () => {
    assert.match(readFileSync(join(FOUNDATION_ROOT, c.file), 'utf8'), c.undo)
  })
}

test('yt scout verdict-undo is a recipe yt may run, with one argument', () => {
  assert.ok(resolveTool('scout').exec)
  assert.equal(scoutArgsError(['verdict-undo', '5a3c9e21']), null)
  assert.match(scoutArgsError(['verdict-undo']), /takes 1 argument/)
})

test('every scout recipe that passes "$@" has [positional-arguments], or its arguments never arrive', () => {
  const lines = readFileSync(join(FOUNDATION_ROOT, 'scout', 'justfile'), 'utf8').split('\n')
  const missing = []
  lines.forEach((line, i) => {
    if (!line.includes('"$@"')) return
    let j = i - 1
    while (j >= 0 && !/^[a-z][\w-]*( [^:]*)?:\s*$/.test(lines[j])) j--
    const header = lines[j - 1] ?? ''
    if (!/^\[positional-arguments\]/.test(header)) missing.push(lines[j])
  })
  assert.deepEqual(missing, [])
})
