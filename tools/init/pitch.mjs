#!/usr/bin/env node
// yt pitch <id-or-prefix> [--fixture file]: print one scout pitch as JSON.
import { findPitch } from './lib/pitch.mjs'
import { configSource } from './lib/source.mjs'
import { loadConfigOrExit, resolveProjectRoot } from '../core/lib/project.mjs'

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
const { config } = loadConfigOrExit(root, 'yt pitch')
try {
  const fixturePath = fixture ?? config.scout.fixture
  const pitch = findPitch(id, { dbPath: configSource(config, { fixture: Boolean(fixturePath) }).dbPath, fixturePath })
  console.log(JSON.stringify(pitch, null, 2))
} catch (e) {
  console.error(e.message)
  process.exit(1)
}
