#!/usr/bin/env node
// yt init --pitch <id-or-prefix> [--slug s] [--dir d] [--no-git] [--channel <id>] [--fixture pitch.json]
// Scaffolds a video folder from a scout pitch. Never overwrites a file.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { DEFAULT_CHANNEL, channelId } from '../core/lib/channel.mjs'
import { FOUNDATION_ROOT, rtPaths } from '../core/lib/foundation.mjs'
import { expandHome, loadConfig } from '../core/lib/project.mjs'
import { findPitch } from './lib/pitch.mjs'
import { pitchSource } from './lib/source.mjs'
import { ideaReportFor } from './lib/idea.mjs'
import { conflicts, excludeWith, planScaffold, slugify } from './lib/scaffold.mjs'

const { values } = parseArgs({
  options: {
    pitch: { type: 'string' },
    slug: { type: 'string' },
    dir: { type: 'string' },
    fixture: { type: 'string' },
    channel: { type: 'string' },
    'no-git': { type: 'boolean', default: false },
    'output-base': { type: 'string' },
  },
})

function fail(msg, code = 1) {
  console.error(msg)
  process.exit(code)
}

if (!values.pitch) fail('usage: yt init --pitch <id-or-prefix> [--slug s] [--dir d] [--no-git] [--channel <id>] [--fixture pitch.json]', 2)

let channel = DEFAULT_CHANNEL
try {
  channel = channelId({ channel: values.channel })
} catch (e) {
  fail(e.message)
}

const dir = resolve(values.dir ?? process.cwd())
const { config } = loadConfig(null)
const fixturePath = values.fixture ?? config.scout.fixture
let pitch, source
try {
  // a fixture stands in for the scout database, so only a real lookup needs the channel's own data folder
  source = fixturePath ? { dbPath: join(config.scout.root, config.scout.db), forecastsPath: join(dirname(join(config.scout.root, config.scout.db)), channel === DEFAULT_CHANNEL ? '' : channel, 'forecasts.jsonl') } : pitchSource(channel, { db: config.scout.db })
  pitch = findPitch(values.pitch, { dbPath: source.dbPath, fixturePath })
} catch (e) {
  fail(e.message)
}

const slug = values.slug ?? slugify(pitch.title)
if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) fail(`slug "${slug}" must be lowercase letters, digits and dashes`)
const outputBase = expandHome(values['output-base'] ?? config.paths.outputBase)
const ideaReport = ideaReportFor(pitch.id, source.forecastsPath)
const plan = planScaffold({ dir, slug, pitch, foundationRoot: FOUNDATION_ROOT, instructionsFileName: rtPaths().instructionsFileName, outputBase, ideaReport, channel })

const taken = conflicts(plan, existsSync)
if (taken.length) fail(`nothing written; these already exist:\n${taken.map(p => `  ${p}`).join('\n')}`)

for (const d of plan.dirs) mkdirSync(d, { recursive: true })
for (const f of plan.files) writeFileSync(f.path, f.content, { flag: 'wx' })

if (!values['no-git'] && !existsSync(join(dir, '.git'))) execFileSync('git', ['init', '-q'], { cwd: dir })
if (existsSync(join(dir, '.git'))) {
  const exclude = join(dir, '.git', 'info', 'exclude')
  mkdirSync(dirname(exclude), { recursive: true })
  writeFileSync(exclude, excludeWith(existsSync(exclude) ? readFileSync(exclude, 'utf8') : '', rtPaths().instructionsFileName))
}

console.log(`video folder ready: ${dir}`)
console.log(`slug: ${slug}`)
console.log(`pitch: ${pitch.id} "${pitch.title}"`)
if (ideaReport) console.log(`idea report: ${ideaReport}`)
console.log(`outputs: ${join(outputBase, slug)}`)
