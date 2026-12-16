// Agent Devlog behaves the same: the config of a video with no channel, loaded by the code from before the channel work and by
// this branch, is deep-equal except for the keys the channel work adds. The old code and defaults come from git
// (the merge base with main, since main may have moved on with other work), run from a temp copy, never from a real video folder.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { before, test as nodeTest } from 'node:test'
import { pathToFileURL } from 'node:url'

import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'
import { loadConfig } from '../../core/lib/project.mjs'

const HOME = '/home/parity'

/** Every video.json under tools/*\/test/fixtures/ (none today; a future one joins the check without an edit here). */
function fixtureVideos() {
  const out = []
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name)
      if (e.isDirectory()) walk(p)
      else if (e.name === 'video.json') out.push(p)
    }
  }
  const tools = join(FOUNDATION_ROOT, 'tools')
  for (const t of readdirSync(tools)) {
    const fx = join(tools, t, 'test', 'fixtures')
    if (existsSync(fx)) walk(fx)
  }
  return out
}

// Shapes a real video.json takes, written to a temp folder. No real folder is read.
const SHAPES = {
  minimal: { slug: 'a', title: 'A', pitch: { id: 'p' } },
  paths: { slug: 'b', title: 'B', pitch: { id: 'p' }, paths: { outputBase: '~/Movies/other', raw: ['takes'] } },
  scout: { slug: 'c', title: 'C', pitch: { id: 'p' }, scout: { root: '/somewhere/scout', db: 'data/own.db' } },
  guard: { slug: 'd', title: 'D', pitch: { id: 'p' }, guard: { askCommands: ['^deploy\\b'] }, hook: { provisional: false } },
}

let baseRoot
let baseProject

/** The commit to compare with: the merge base with main. Null, with the reason, when that would prove nothing or git can't say. */
function baseline() {
  const git = (...a) => execFileSync('git', a, { cwd: FOUNDATION_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  try {
    const sha = git('merge-base', 'main', 'HEAD')
    if (sha === git('rev-parse', 'HEAD')) return { skip: 'the merge base with main is HEAD (the branch is merged), so the old and new code are the same code' }
    return { sha }
  } catch {
    return { skip: 'there is no main branch to take the old code from' }
  }
}
const BASE = baseline()
if (BASE.skip) console.log(`# parity tests skipped: ${BASE.skip}`)
const test = (name, fn) => nodeTest(name, { skip: BASE.skip }, fn)

before(async () => {
  if (BASE.skip) return
  const sha = BASE.sha
  baseRoot = realpathSync(mkdtempSync(join(tmpdir(), 'yt-parity-base-')))
  const tar = execFileSync('git', ['archive', sha], { cwd: FOUNDATION_ROOT, maxBuffer: 256 * 1024 * 1024 })
  execFileSync('tar', ['-x', '-C', baseRoot], { input: tar })
  // the old code needs the same installed packages
  symlinkSync(join(FOUNDATION_ROOT, 'node_modules'), join(baseRoot, 'node_modules'))
  baseProject = await import(pathToFileURL(join(baseRoot, 'tools', 'core', 'lib', 'project.mjs')).href)
})

/** Drops what the channel work adds, and rewrites the two values that name the foundation or a moved file. */
function normalize(config, foundation) {
  const c = structuredClone(config)
  delete c.channel
  // yt archive's settings are a new key, off (null) by default
  delete c.archive
  // the automatic flow is a new key, off (null) by default
  delete c.flow
  // yt rife's settings are new with the RIFE tool
  delete c.rife
  // the channel voice work gives Agent Devlog its speech checks on purpose (channels/agent-devlog/config.json)
  delete c.speech
  // the free-take voice mode adds voice.mode and voice.free; the default mode, lines, is the old behaviour
  if (c.voice) {
    delete c.voice.mode
    delete c.voice.free
    // how the clone says a word, the owner's ask of 2026-11-30, with its why
    delete c.voice.clone?.pronunciation
    delete c.voice.clone?.why?.pronunciation
    delete c.voice.clone?.chain
    delete c.voice.clone?.why?.chain
  }
  // the storyboard draft can read its lines with the guide voice: preview.voice.engine and guideVoice, default engine say
  if (c.preview?.voice) {
    delete c.preview.voice.engine
    delete c.preview.voice.guideVoice
  }
  // the Shorts caption slot is a kit key added on purpose (captions leave the type column's slot), with its why text
  if (c.shorts) {
    delete c.shorts.kit?.captionSlot
    delete c.shorts.why?.kit
  }
  // the same-moment zoom check's thresholds are a QA key added on purpose (qa-same-moment.mjs)
  if (c.qa) {
    delete c.qa.sameMoment
    // type over footage (qa-overlay.mjs) and chapters spoken before their marker (qa-chapter-ahead.mjs), also added on purpose
    delete c.qa.chapterAhead
    // the names a video lists as cut (qa-cut-names.mjs), also added on purpose
    delete c.qa.cutNames
    for (const k of ['typeContrast', 'typeBlurShare', 'typeBandShare']) delete c.qa.overlay?.[k]
    // full-frame flashes, picture looping back and held slow-mo frames (qa-flash.mjs, qa-loop.mjs), also added on purpose
    delete c.qa.flash
    delete c.qa.loopBack
    delete c.qa.slowHold
    delete c.qa.repeatFrames
  }
  // a music cue's duck under a draft voice, off (null) by default
  delete c.audio?.music?.draftSpeech
  // the gain on the whole mix, 0 (nothing written) by default
  delete c.audio?.masterGainDb
  // a final import queues a render job, a new resolve key on purpose; its why text and the master preset's changed with it
  if (c.resolve) {
    delete c.resolve.renderQueue
    delete c.resolve.why
    // the prune after an import, off by default (docs/how-to/import-into-resolve.md)
    if (c.resolve.prune) {
      delete c.resolve.prune.afterImport
      delete c.resolve.prune.why
    }
  }
  // a Short's packaging file has its own counts, a new packaging key on purpose (tools/packaging/lib/short.mjs)
  if (c.packaging) delete c.packaging.short
  // the capture switch is a new section on purpose (docs/how-to/capture-a-build.md); build is what videos did by hand
  delete c.capture
  // the yt refs study settings are a new section on purpose (tools/refs, config/defaults.json refs)
  delete c.refs
  // the upload guard lets yt youtube upload-private through to its own ask (owner 2026-11-30)
  if (c.guard?.denyCommands) c.guard.denyCommands = c.guard.denyCommands.map((p) => p.replace('\\bupload\\b(?!-private\\b)', '\\bupload\\b'))
  // agents may only dry-run yt instagram post (docs/how-to/post-to-instagram.md)
  if (c.guard?.denyCommands) c.guard.denyCommands = c.guard.denyCommands.filter((p) => !p.includes('instagram'))
  // yt voice clone apply and takes send lines like read does, so they wait for a recording too
  // yt archive's transfers are heavy too
  if (c.guard?.heavyCommands) c.guard.heavyCommands = c.guard.heavyCommands.filter((p) => !p.includes('archive')).map((p) => p.replace('(?:read|revoice|apply|takes)', '(?:read|revoice)'))
  if (c.youtube) {
    delete c.youtube.projectQuota
    delete c.youtube.reserve
    delete c.youtube.why
    if (!Object.keys(c.youtube).length) delete c.youtube
  }
  if (c.scout?.root) c.scout.root = relative(foundation, c.scout.root).startsWith('..') ? c.scout.root : `<foundation>/${relative(foundation, c.scout.root)}`
  // this note names the file the list is copied from, and the file moved into the channel folder
  if (c.packaging?.candidates?.why) delete c.packaging.candidates.why.genericWords
  return c
}

function videoFolder(video) {
  const dir = mkdtempSync(join(tmpdir(), 'yt-parity-video-'))
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'video.json'), typeof video === 'string' ? video : JSON.stringify(video))
  return dir
}

function same(root) {
  const old = baseProject.loadConfig(root, { home: HOME })
  assert.deepEqual(old.errors, [])
  const now = loadConfig(root, { home: HOME })
  assert.deepEqual(now.errors, [])
  assert.deepEqual(normalize(now.config, FOUNDATION_ROOT), normalize(old.config, baseRoot))
  return now.config
}

for (const [name, video] of Object.entries(SHAPES)) {
  test(`a ${name} video.json loads the same config as before the channel work`, () => {
    const config = same(videoFolder(video))
    assert.equal(config.channel.id, 'agent-devlog')
  })
}

test('the foundation defaults alone (no video) load the same config as before the channel work', () => {
  same(null)
})

test('every video.json under tools/*/test/fixtures loads the same config as before the channel work', () => {
  for (const file of fixtureVideos()) same(dirname(file))
})

test('naming agent-devlog in video.json is the same as naming no channel', () => {
  const plain = loadConfig(videoFolder(SHAPES.minimal), { home: HOME }).config
  const named = loadConfig(videoFolder({ ...SHAPES.minimal, channel: 'agent-devlog' }), { home: HOME }).config
  assert.deepEqual(named, plain)
})

test('the only keys the branch adds to the default channel config are channel and youtube.projectQuota and its note', () => {
  const old = baseProject.loadConfig(videoFolder(SHAPES.minimal), { home: HOME }).config
  const now = loadConfig(videoFolder(SHAPES.minimal), { home: HOME }).config
  const added = []
  const walk = (a, b, p) => {
    for (const k of Object.keys(b ?? {})) {
      if (a?.[k] === undefined) added.push(`${p}${k}`)
      else if (a[k] && typeof a[k] === 'object' && !Array.isArray(a[k]) && typeof b[k] === 'object') walk(a[k], b[k], `${p}${k}.`)
    }
  }
  walk(old, now, '')
  const allowed = ['archive', 'audio.music.draftSpeech', 'capture', 'channel', 'flow', 'packaging.short', 'preview.voice.engine', 'preview.voice.guideVoice', 'qa.chapterAhead', 'qa.cutNames', 'qa.overlay.typeBandShare', 'qa.overlay.typeBlurShare', 'qa.overlay.typeContrast', 'qa.flash', 'qa.loopBack', 'qa.slowHold', 'qa.repeatFrames', 'qa.sameMoment', 'resolve.prune.afterImport', 'rife', 'resolve.renderQueue', 'resolve.why.renderQueue', 'speech.scripted', 'speech.why.scripted', 'channel.keychain.instagram', 'shorts.kit.captionSlot', 'audio.masterGainDb', 'voice.clone.chain', 'voice.clone.pronunciation', 'voice.clone.why.chain', 'voice.clone.why.pronunciation', 'voice.free', 'voice.mode', 'youtube', 'refs']
  assert.deepEqual(added.filter((k) => !allowed.includes(k)), [])
  assert.deepEqual(Object.keys(now.youtube).sort(), ['projectQuota', 'why'])
})
