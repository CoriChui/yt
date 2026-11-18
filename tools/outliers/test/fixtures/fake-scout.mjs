#!/usr/bin/env node
// Stands in for `scout --channel <id> api-broker`: tells the parent it is ready, then answers its yt-api calls from the
// FAKE_WORLD file. FAKE_BROKER_LOG gets one JSON line for the arguments and one for each call.
// FAKE_BROKER_MODE: "exit" (dies before ready), "refuse:<reason>" (every call), "refuse-search:<reason>" (search only).
import { appendFileSync, readFileSync } from 'node:fs'
import { apiAnswer } from './fake-api.mjs'

const log = v => process.env.FAKE_BROKER_LOG && appendFileSync(process.env.FAKE_BROKER_LOG, JSON.stringify(v) + '\n')
const mode = process.env.FAKE_BROKER_MODE ?? ''
log({ argv: process.argv.slice(2) })
if (mode === 'exit') process.exit(1)
const world = JSON.parse(readFileSync(process.env.FAKE_WORLD, 'utf8'))
process.on('message', m => {
  if (m?.type !== 'yt-api') return
  log({ method: m.method, params: m.params })
  const [kind, reason] = mode.split(':')
  if (kind === 'refuse' || (kind === 'refuse-search' && m.method === 'search')) process.send({ type: 'yt-api-reply', id: m.id, ok: false, reason, message: reason })
  else process.send({ type: 'yt-api-reply', id: m.id, ok: true, data: apiAnswer(world, m.method, m.params) })
})
process.on('disconnect', () => process.exit(0))
process.send({ type: 'yt-api-ready' })
