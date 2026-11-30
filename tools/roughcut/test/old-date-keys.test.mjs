// The footage date check is gone (owner, 2026-12-01: "drop all af this entirely"). Older folders still carry its keys:
// they stay valid, and the cut's checks don't read them.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import { loadConfig } from '../../core/lib/project.mjs'
import { validate } from '../../core/lib/validate.mjs'
import { checkPackaging } from '../../packaging/lib/check.mjs'

const { config } = loadConfig(null)
const sample = JSON.parse(fs.readFileSync(new URL('../../../sample/cut.json', import.meta.url), 'utf8'))

test('schema: story.dates in video.json and mediaDates in a cut list are still accepted', () => {
  assert.deepEqual(validate('video', { slug: 's', title: 't', pitch: { id: 'x' }, story: { dates: ['2026-11-09'] } }), [])
  assert.deepEqual(validate('cut', { ...sample, mediaDates: { A: '2026-11-08' } }), [])
})

test('packaging: a recording from a day outside story.dates is no problem any more', () => {
  const at = (cfg, cut) => checkPackaging({ upload: { title: 'A timer' }, description: 'A timer.', cut, config: cfg, thumbnail: null })
  const dated = at({ ...config, story: { ...config.story, dates: ['2026-11-09'] } }, { ...sample, mediaDates: { A: '2020-01-01' } })
  assert.deepEqual(dated, at(config, sample))
  assert.equal(dated.filter((p) => /date/i.test(p.where)).length, 0)
})
