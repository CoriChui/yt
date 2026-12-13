import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { references, revision, searchReferences } from '../lib/registry/catalog.mjs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

test('registry references are pinned, searchable, and do not claim to be scenes', () => {
  assert.equal(searchReferences('morph icon')[0].id, 'icon-morph-beat')
  assert.deepEqual(searchReferences('there-is-no-such-component'), [])
  assert.equal(new Set(references.map((r) => r.id)).size, references.length)
  for (const item of references) {
    assert.match(item.url, new RegExp(`/blob/${revision}/`))
    assert.ok(item.summary && item.caution && item.tags.length)
  }
})

test('registry CLI runs without network and explains these are references', () => {
  const command = join(fileURLToPath(new URL('..', import.meta.url)), 'motion.mjs')
  const r = spawnSync(process.execPath, [command, 'registry', 'morph', 'swap'], { encoding: 'utf8', env: { ...process.env, HTTPS_PROXY: 'http://127.0.0.1:1', HTTP_PROXY: 'http://127.0.0.1:1', NO_PROXY: '' } })
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /offline; adaptation required/)
  assert.match(r.stdout, /morph-swap/)
  assert.match(r.stdout, /not a geometric shape morph/)
  assert.doesNotMatch(r.stdout, /facet-morph/)
})
