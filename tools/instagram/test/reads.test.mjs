// whoami and stats: the lines they print and what they do when a metric is refused.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { instagramClient } from '../lib/client.mjs'
import { stats, whoami } from '../lib/reads.mjs'
import { DAY, fakeFetch, fakeKeychain, G, ITEMS, json, NOW, TOKEN } from './fakes.mjs'

const mk = (routes, start = {}) => {
  const kc = fakeKeychain({ token: TOKEN, ...start })
  const fetch = fakeFetch(routes)
  return { c: instagramClient({ fetch, secret: kc.secret.bind(kc), items: ITEMS, now: () => NOW }), fetch }
}
const q = (url) => Object.fromEntries(new URL(url).searchParams)

test('whoami prints the name, the id, the counts and the token expiry', async () => {
  const { c, fetch } = mk({ [`${G}178400`]: () => json(200, { username: 'agentdevlog', media_count: 4, followers_count: 12 }) }, { user: '178400', times: `${NOW - DAY}:${NOW + 59 * DAY}` })
  const r = await whoami(c)
  assert.equal(r.lines[0], '@agentdevlog | 178400 | posts 4 | followers 12')
  assert.match(r.lines[1], /^token expires \d{4}-\d\d-\d\d \(\d+ days left\)/)
  assert.match(q(fetch.calls[0].url).fields, /username/)
})

test('whoami with no account in the reply says to log in', async () => {
  const { c } = mk({ [`${G}178400`]: () => json(200, {}) }, { user: '178400' })
  await assert.rejects(whoami(c), /run yt instagram login/)
})

test('stats asks for every metric at once and prints one line', async () => {
  const row = (name, value) => ({ name, period: 'lifetime', values: [{ value }] })
  const { c, fetch } = mk({ [`${G}9001/insights`]: () => json(200, { data: [row('views', 1200), row('reach', 900), row('likes', 80), row('comments', 5), row('saved', 7), row('shares', 3), row('ig_reels_avg_watch_time', 4200)] }) })
  const r = await stats(c, '9001')
  assert.equal(r.lines[0], '9001 | views 1200 | reach 900 | likes 80 | comments 5 | saves 7 | shares 3 | avg watch 4.2 s')
  assert.equal(fetch.calls.length, 1)
  assert.match(q(fetch.calls[0].url).metric, /^views,reach,likes/)
})

test('stats falls back to one metric at a time and names the ones Instagram refused', async () => {
  const { c } = mk({
    [`${G}9001/insights`]: (u) => {
      const m = q(u).metric
      if (m.includes(',')) return json(400, { error: { message: 'metric not supported', code: 100 } })
      if (m === 'shares') return json(400, { error: { message: 'not allowed', code: 100 } })
      return json(200, { data: [{ name: m, values: [{ value: 1 }] }] })
    },
  })
  const r = await stats(c, '9001')
  assert.match(r.lines[0], /views 1 \| reach 1/)
  assert.match(r.lines[1], /not available: .*shares/)
})

test('stats with nothing back names the permission it needs', async () => {
  const { c } = mk({ [`${G}9001/insights`]: () => json(403, { error: { message: 'permission', code: 10 } }) })
  await assert.rejects(stats(c, '9001'), /instagram_manage_insights/)
})
