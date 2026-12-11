import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { localDate, localIso } from '../lib/local-date.mjs'

const TOOLS = join(dirname(fileURLToPath(import.meta.url)), '..', '..')

function* sources(dir) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'test' || name === 'fixtures') continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) yield* sources(p)
    else if (/\.(mjs|js)$/.test(name) && !/\.test\./.test(name)) yield p
  }
}

test('localDate uses the local calendar day, not the UTC one', () => {
  const d = new Date(2026, 11, 12, 2, 30, 0)
  assert.equal(localDate(d), '2026-12-12')
  assert.equal(localDate(d.getTime()), '2026-12-12')
  assert.match(localIso(d), /^2026-12-12T02:30:00[+-]\d\d:\d\d$/)
})

test('tool code stamps owner dates with localDate, not toISOString().slice(0, 10)', () => {
  const bad = []
  for (const f of sources(TOOLS)) {
    readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
      if (/toISOString\(\)\.slice\(0,\s*10\)/.test(line) && !line.includes('utc-date')) bad.push(`${f.slice(TOOLS.length + 1)}:${i + 1}`)
    })
  }
  assert.deepEqual(bad, [], 'use localDate() from tools/core/lib/local-date.mjs, or mark a true UTC day with a "utc-date" comment')
})
