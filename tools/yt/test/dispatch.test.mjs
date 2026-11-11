import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolveTool } from '../lib/dispatch.mjs'

test('resolveTool finds a registered tool', () => {
  assert.deepEqual(resolveTool('doctor'), { entry: 'doctor/doctor.mjs' })
})

test('resolveTool rejects an unknown tool with the list', () => {
  const r = resolveTool('nope')
  assert.match(r.error, /unknown tool "nope"/)
  assert.match(r.error, /doctor/)
})

test('dispatch resolves meme', () => {
  assert.deepEqual(resolveTool('meme'), { entry: 'meme/meme.mjs' })
})
