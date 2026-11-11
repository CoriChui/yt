#!/usr/bin/env node
// yt pitch <id-or-prefix> [--fixture file]: print one scout pitch as JSON.
import { join } from 'node:path'
import { findPitch } from './lib/pitch.mjs'
import { loadConfig, resolveProjectRoot } from '../core/lib/project.mjs'

const args = process.argv.slice(2)
const fi = args.indexOf('--fixture')
const fixture = fi >= 0 ? args.splice(fi, 2)[1] : null
const id = args[0]
if (!id) {
  console.error('usage: yt pitch <id-or-prefix> [--fixture pitch.json]')
  process.exit(2)
}
let root = null
try { root = resolveProjectRoot({ cwd: process.cwd(), env: process.env }) } catch { root = null }
const { config, errors } = loadConfig(root)
for (const e of errors) console.error(`yt pitch: config problem, defaults used: ${e}`)
try {
  const pitch = findPitch(id, { dbPath: join(config.scout.root, config.scout.db), fixturePath: fixture ?? config.scout.fixture })
  console.log(JSON.stringify(pitch, null, 2))
} catch (e) {
  console.error(e.message)
  process.exit(1)
}
