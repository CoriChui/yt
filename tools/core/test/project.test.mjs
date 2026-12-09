import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ConfigError, findProjectRoot, resolveProjectRoot, loadConfig, expandHome } from '../lib/project.mjs'
import { validate } from '../lib/validate.mjs'
import { FOUNDATION_ROOT } from '../lib/foundation.mjs'

function tmp() { return mkdtempSync(join(tmpdir(), 'yt-project-')) }
function video(dir, obj) { writeFileSync(join(dir, 'video.json'), typeof obj === 'string' ? obj : JSON.stringify(obj)) }
const GOOD = { slug: 'my-video', title: 'My video', pitch: { id: 'abc123def' } }

test('findProjectRoot walks up to video.json', () => {
  const root = tmp(); video(root, GOOD)
  const deep = join(root, 'b', 'c'); mkdirSync(deep, { recursive: true })
  assert.equal(findProjectRoot(deep), root)
})

test('findProjectRoot returns null with no video.json', () => {
  assert.equal(findProjectRoot(tmp()), null)
})

test('YT_PROJECT wins over cwd', () => {
  const a = tmp(); video(a, GOOD)
  const b = tmp(); video(b, GOOD)
  assert.equal(resolveProjectRoot({ cwd: a, env: { YT_PROJECT: b } }), b)
})

test('YT_PROJECT without video.json is an error naming the path', () => {
  const b = tmp()
  assert.throws(() => resolveProjectRoot({ cwd: tmp(), env: { YT_PROJECT: b } }), new RegExp(b))
})

test('loadConfig merges objects and replaces arrays, but paths.raw adds to the defaults', () => {
  const root = tmp(); video(root, { ...GOOD, paths: { raw: ['x', 'raw'] }, privacy: { blurWords: ['y'] } })
  const { config, errors } = loadConfig(root)
  assert.deepEqual(errors, [])
  assert.deepEqual(config.privacy.blurWords, ['y'])
  // voice, casts and raw stay protected whatever a video lists
  assert.deepEqual(config.paths.raw, ['raw', 'casts', 'voice', 'x'])
})

test('loadConfig puts the default scout in the foundation folder', () => {
  const root = tmp(); video(root, GOOD)
  const { config } = loadConfig(root)
  assert.equal(config.scout.root, join(FOUNDATION_ROOT, 'scout'))
  assert.equal(config.scout.db, 'data/scout.db')
})

test('loadConfig keeps an absolute or home scout root', () => {
  const root = tmp(); video(root, { ...GOOD, scout: { root: '~/elsewhere' } })
  const { config } = loadConfig(root, { home: '/Users/someone' })
  assert.equal(config.scout.root, '/Users/someone/elsewhere')
})

test('loadConfig fills paths.output from slug', () => {
  const root = tmp(); video(root, GOOD)
  const { config } = loadConfig(root, { home: '/Users/someone' })
  assert.equal(config.paths.output, '/Users/someone/Movies/yt/my-video')
})

test('an invalid video.json stops the command: loadConfig throws a ConfigError listing every problem, never the defaults', () => {
  const root = tmp(); video(root, { ...GOOD, slug: 5, audio: { music: { library: '/tmp/x', nope: 1 } } })
  assert.throws(() => loadConfig(root), (e) => {
    assert.ok(e instanceof ConfigError)
    assert.ok(e.errors.length >= 2, e.errors.join('\n'))
    assert.match(e.message, /^video\.json has \d+ problems, so nothing was run:/)
    assert.match(e.message, /\/slug/)
    assert.match(e.message, /additional properties: nope/)
    return true
  })
  const broken = tmp(); video(broken, '{"slug": "x",')
  assert.throws(() => loadConfig(broken), ConfigError)
})

test('broken JSON reports file and position', () => {
  const root = tmp(); video(root, '{"slug": "x",')
  const { errors } = loadConfig(root, { lenient: true })
  assert.match(errors[0], /video\.json/)
  assert.match(errors[0], /position|line/)
})

test('missing slug reports the pointer', () => {
  const root = tmp(); video(root, { title: 'x', pitch: { id: 'abcdef' } })
  const { errors } = loadConfig(root, { lenient: true })
  assert.ok(errors.includes(`${join(root, 'video.json')}: must have required property 'slug'`), errors.join('\n'))
})

test('lenient: an invalid video.json is not merged, the defaults apply alone', () => {
  const root = tmp(); video(root, { ...GOOD, slug: 5, paths: { raw: 'raw' }, guard: 'off' })
  const { config, errors } = loadConfig(root, { lenient: true })
  assert.ok(errors.length > 0)
  assert.deepEqual(config.paths.raw, ['raw', 'casts', 'voice'])
  assert.ok(config.guard.denyCommands.length > 0)
})

test('a guard pattern that is not a valid regex is an error', () => {
  const root = tmp(); video(root, { ...GOOD, guard: { denyCommands: ['('] } })
  const { config, errors } = loadConfig(root, { lenient: true })
  assert.match(errors.join('\n'), /\/guard\/denyCommands\/0 is not a valid pattern/)
  assert.notDeepEqual(config.guard.denyCommands, ['('])
})

test('a hook pattern that is not a valid regex is an error', () => {
  const root = tmp(); video(root, { ...GOOD, hook: { methodPatterns: ['('], aiHeadline: { pattern: '[' } } })
  const { config, errors } = loadConfig(root, { lenient: true })
  const all = errors.join('\n')
  assert.match(all, /\/hook\/methodPatterns\/0 is not a valid pattern/)
  assert.match(all, /\/hook\/aiHeadline\/pattern is not a valid pattern/)
  assert.notDeepEqual(config.hook.methodPatterns, ['('])
})

test('wrong type reports the JSON pointer', () => {
  assert.deepEqual(validate('video', { ...GOOD, title: 5 }), ['video.json: /title must be string'])
})

test('defaults alone validate as a config base', () => {
  const { config, errors } = loadConfig(null)
  assert.deepEqual(errors, [])
  assert.equal(config.resolve.maxTestedMajor, 20)
})

test('expandHome only expands a leading tilde', () => {
  assert.equal(expandHome('~/Movies', '/h'), '/h/Movies')
  assert.equal(expandHome('/a/~/b', '/h'), '/a/~/b')
})

test('a schema error for an unknown field names the field', () => {
  const errors = validate('hook-candidates', { candidates: [], extra: 1 })
  assert.match(errors.join('\n'), /must NOT have additional properties: extra/)
})

test('the cache folder comes from config: a default under the home folder, set by paths.cacheDir', () => {
  const root = tmp(); video(root, GOOD)
  assert.equal(loadConfig(root, { home: '/h' }).config.paths.cacheDir, '/h/Library/Caches/yt')
  const other = tmp(); video(other, { ...GOOD, paths: { cacheDir: '~/somewhere' } })
  const { config, errors } = loadConfig(other, { home: '/h' })
  assert.deepEqual(errors, [])
  assert.equal(config.paths.cacheDir, '/h/somewhere')
})

test('format is a short lowercase slug with dashes, 2 to 40 characters', () => {
  const doc = format => ({ slug: 'v', title: 'T', pitch: { id: 'p' }, format })
  assert.deepEqual(validate('video', doc('ai-builds-breaks')), [])
  for (const bad of ['A', 'Has Space', 'x', 'a'.repeat(41), '-lead']) {
    const errors = validate('video', doc(bad))
    assert.ok(errors.some(e => /\/format/.test(e)), `${bad}: ${errors}`)
  }
})

test('candidatesRequired is a boolean in video.json and never in the defaults', () => {
  assert.deepEqual(validate('video', { ...GOOD, candidatesRequired: true }), [])
  assert.ok(validate('video', { ...GOOD, candidatesRequired: 'yes' }).some(e => /candidatesRequired/.test(e)))
  assert.equal(loadConfig(null).config.candidatesRequired, undefined)
})

test('the candidates and rank numbers are in the defaults, each with a why', () => {
  const { config } = loadConfig(null)
  const c = config.packaging.candidates
  assert.equal(c.titles, 10)
  assert.equal(c.thumbnails, 3)
  assert.equal(c.sameShare, 0.7)
  assert.equal(c.thumbnailWordsMax, 5)
  assert.ok(Array.isArray(c.genericWords) && c.genericWords.includes('ai'))
  for (const k of Object.keys(c)) if (k !== 'why' && k !== 'genericWords') assert.ok(c.why[k], `packaging.candidates.why.${k}`)
  assert.ok(c.why.genericWords)
  const r = config.measure.rank
  assert.deepEqual({ breakoutX: r.breakoutX, minOwn: r.minOwn, shortMaxSec: r.shortMaxSec, checkpointDays: r.checkpointDays }, { breakoutX: 5, minOwn: 3, shortMaxSec: 180, checkpointDays: 365 })
  for (const k of Object.keys(r)) if (k !== 'why') assert.ok(r.why[k], `measure.rank.why.${k}`)
  assert.deepEqual(validate('video', { ...GOOD, packaging: { candidates: { titles: 0 } } }).length > 0, true)
})

test('the candidates schema refuses a title without text and a pick with index 0', () => {
  const good = { titles: [{ text: 'A', angle: 'result', facts: [] }], thumbnails: [{ idea: 'i', moment: 'planned:x', words: '' }], pick: null }
  assert.deepEqual(validate('packaging-candidates', good), [])
  const noText = { ...good, titles: [{ angle: 'result', facts: [] }] }
  assert.ok(validate('packaging-candidates', noText).some(e => e.startsWith('packaging/candidates.json:') && /text/.test(e)))
  const zero = { ...good, pick: { title: 0, thumbnail: 1, words: 'the first', date: '2026-11-16' } }
  assert.ok(validate('packaging-candidates', zero).some(e => /pick/.test(e)))
  assert.deepEqual(validate('packaging-candidates', { ...good, pick: { title: 1, thumbnail: 1, words: 'the first', date: '2026-11-16' } }), [])
})

test('the story numbers have a why; connectives 15 is a floor under 25 to 35', () => {
  const { config } = loadConfig(null)
  assert.equal(config.story.thresholds.connectivesPer1000, 15)
  assert.match(config.story.why.connectivesPer1000, /floor/)
  assert.match(config.story.why.connectivesPer1000, /25 to 35/)
})

// Channel layer: defaults, then the channel's config.json, then video.json.
function fakeFoundationChannel(id, body) {
  const root = tmp()
  mkdirSync(join(root, 'channels', id), { recursive: true })
  writeFileSync(join(root, 'channels', id, 'config.json'), typeof body === 'string' ? body : JSON.stringify(body))
  return root
}
const CH_BLOCK = { name: 'X', keychain: { youtube: { account: 'a' }, scout: { service: 's', account: 'b' } }, paths: { ideas: '~/i', brand: '~/b', ledger: '~/l', ranks: '~/r' }, quota: 1 }

test('loadConfig with no video is the agent-devlog channel and changes no story number but the shot lengths', () => {
  const { config } = loadConfig(null, { home: '/h' })
  const defaults = JSON.parse(readFileSync(join(FOUNDATION_ROOT, 'config', 'defaults.json'), 'utf8'))
  assert.equal(config.channel.id, 'agent-devlog')
  assert.equal(config.channel.quota, 10000)
  assert.equal(config.channel.paths.ideas, '/h/Movies/yt/channels/agent-devlog/ideas')
  // owner 2026-11-24: a median shot of about 3 s on this channel, with a short-shot share; every other story number is the foundation's
  const { shotMedianMaxSec, shortShotMinPct, ...thresholds } = config.story.thresholds
  assert.equal(shotMedianMaxSec, 3)
  assert.equal(typeof shortShotMinPct, 'number')
  const { shotMedianMaxSec: _m, shortShotMinPct: _p, ...foundation } = defaults.story.thresholds
  assert.deepEqual(thresholds, foundation)
  const { thresholds: _t, why, ...rest } = config.story
  const { thresholds: _d, why: dWhy, ...dRest } = defaults.story
  assert.deepEqual(rest, dRest)
  assert.deepEqual({ ...why, shotMedianMaxSec: undefined, shortShotMinPct: undefined }, { ...dWhy, shotMedianMaxSec: undefined, shortShotMinPct: undefined })
})

test('a video that names a channel gets its layer, and its own values still win', () => {
  const foundationRoot = fakeFoundationChannel('story', { channel: CH_BLOCK, story: { thresholds: { minPeaks: 7, goalBy: 99 } } })
  const root = tmp(); video(root, { ...GOOD, channel: 'story', story: { thresholds: { goalBy: 11 } } })
  const { config, errors } = loadConfig(root, { foundationRoot })
  assert.deepEqual(errors, [])
  assert.equal(config.channel.id, 'story')
  assert.equal(config.channel.quota, 1)
  assert.equal(config.story.thresholds.minPeaks, 7)
  assert.equal(config.story.thresholds.goalBy, 11)
  assert.equal(config.story.thresholds.artifactFirstBy, 20)
})

test('an unknown channel is a ConfigError that names the known ids', () => {
  const root = tmp(); video(root, { ...GOOD, channel: 'nope' })
  assert.throws(() => loadConfig(root), e => e instanceof ConfigError && /agent-devlog, ai-commentary, ai-stories, story/.test(e.message))
})

test('a bad channel config.json refuses, or with lenient comes back as defaults with the error', () => {
  for (const body of [{ channel: CH_BLOCK, paths: { outputBase: '/x' } }, { channel: { ...CH_BLOCK, quota: 'many' } }]) {
    const foundationRoot = fakeFoundationChannel('story', body)
    mkdirSync(join(foundationRoot, 'channels', 'agent-devlog'), { recursive: true })
    writeFileSync(join(foundationRoot, 'channels', 'agent-devlog', 'config.json'), JSON.stringify({ channel: { ...CH_BLOCK, quota: 5000 } }))
    const root = tmp(); video(root, { ...GOOD, channel: 'story' })
    const file = join(foundationRoot, 'channels', 'story', 'config.json')
    assert.throws(() => loadConfig(root, { foundationRoot }), e => e instanceof ConfigError && e.message.includes(file))
    const { config, errors } = loadConfig(root, { foundationRoot, lenient: true })
    assert.ok(errors.some(e => e.includes(file)))
    assert.equal(config.channel.id, 'agent-devlog')
    assert.equal(config.channel.quota, 5000)
    assert.deepEqual(config.paths, loadConfig(null, { foundationRoot }).config.paths)
  }
})

test('lenient with an unknown channel id lists the error and still carries the default channel block', () => {
  const root = tmp(); video(root, { ...GOOD, channel: 'nope' })
  const { config, errors } = loadConfig(root, { lenient: true, home: '/h' })
  assert.ok(errors.some(e => e.includes('nope') && e.includes('video.json')))
  assert.equal(config.channel.id, 'agent-devlog')
  assert.equal(config.channel.paths.ideas, '/h/Movies/yt/channels/agent-devlog/ideas')
})

test('paths.raw adds up across defaults, the channel layer and the video', () => {
  const foundationRoot = fakeFoundationChannel('story', { channel: CH_BLOCK, paths: { raw: ['chan-raw'] } })
  const root = tmp(); video(root, { ...GOOD, channel: 'story', paths: { raw: ['vid-raw', 'raw'] } })
  assert.deepEqual(loadConfig(root, { foundationRoot }).config.paths.raw, ['raw', 'casts', 'voice', 'chan-raw', 'vid-raw'])
  const only = tmp(); video(only, { ...GOOD, channel: 'story' })
  assert.deepEqual(loadConfig(only, { foundationRoot }).config.paths.raw, ['raw', 'casts', 'voice', 'chan-raw'])
})

test('a channel config.json with paths.output is refused', () => {
  const foundationRoot = fakeFoundationChannel('story', { channel: CH_BLOCK, paths: { output: '/x' } })
  const root = tmp(); video(root, { ...GOOD, channel: 'story' })
  assert.throws(() => loadConfig(root, { foundationRoot }), e => e instanceof ConfigError && e.message.includes('story'))
})

test('a channel config may name its own OAuth client, API key and token items; half an item is refused', () => {
  const item = { service: 's', account: 'a' }
  const good = { ...CH_BLOCK, keychain: { ...CH_BLOCK.keychain, youtube: { account: 'a', client: item, key: item, token: item } } }
  const ok = fakeFoundationChannel('story', { channel: good })
  const root = tmp(); video(root, { ...GOOD, channel: 'story' })
  assert.deepEqual(loadConfig(root, { foundationRoot: ok }).errors, [])
  assert.deepEqual(loadConfig(root, { foundationRoot: ok }).config.channel.keychain.youtube.client, item)
  const bad = fakeFoundationChannel('story', { channel: { ...good, keychain: { ...good.keychain, youtube: { account: 'a', key: { service: 's' } } } } })
  assert.throws(() => loadConfig(root, { foundationRoot: bad }), e => e instanceof ConfigError && /key/.test(e.message))
})

// capture: "build" | "final", or the full object; the bare string is short for { mode } in every layer
test('capture defaults to build with a copy freeze and the replay port', () => {
  const { config } = loadConfig(null)
  assert.equal(config.capture.mode, 'build')
  assert.equal(config.capture.freeze.kind, 'copy')
  assert.deepEqual(config.capture.freeze.paths, [])
  assert.equal(config.capture.replay.port, 5299)
})

test('capture as a bare string in video.json is short for { mode }', () => {
  const root = tmp(); video(root, { ...GOOD, capture: 'final' })
  const { config, errors } = loadConfig(root)
  assert.deepEqual(errors, [])
  assert.equal(config.capture.mode, 'final')
  assert.equal(config.capture.freeze.kind, 'copy')
})

test('a channel capture string and a video capture object combine', () => {
  const foundationRoot = fakeFoundationChannel('story', { channel: CH_BLOCK, capture: 'final' })
  const root = tmp(); video(root, { ...GOOD, channel: 'story', capture: { freeze: { kind: 'static', paths: ['game'], build: 'b {src} {out}' } } })
  const { config, errors } = loadConfig(root, { foundationRoot })
  assert.deepEqual(errors, [])
  assert.equal(config.capture.mode, 'final')
  assert.equal(config.capture.freeze.kind, 'static')
  assert.deepEqual(config.capture.freeze.exclude, ['node_modules', '.git'])
  const only = tmp(); video(only, { ...GOOD, channel: 'story', capture: 'build' })
  assert.equal(loadConfig(only, { foundationRoot }).config.capture.mode, 'build')
})

test('a capture mode or freeze kind outside the lists is refused', () => {
  assert.notDeepEqual(validate('video', { ...GOOD, capture: 'maybe' }), [])
  assert.notDeepEqual(validate('video', { ...GOOD, capture: { freeze: { kind: 'zip' } } }), [])
  assert.notDeepEqual(validate('channel', { channel: CH_BLOCK, capture: 'later' }), [])
  assert.deepEqual(validate('video', { ...GOOD, capture: { mode: 'build', freeze: { kind: 'commit', paths: ['/a'], serve: 'npm start' }, replay: { port: 5300 } } }), [])
})

test('failSoft: bad keys are dropped and named, the valid keys merge', () => {
  const root = tmp(); video(root, { ...GOOD, guard: { denyCommands: ['x'], askCommands: 'no' }, paths: { raw: ['rawx'], bad: true }, recording: { futureKnob: 1 } })
  const { config, errors } = loadConfig(root, { lenient: true, failSoft: true })
  assert.deepEqual(config.guard.denyCommands, ['x'])
  assert.deepEqual(config.paths.raw, ['raw', 'casts', 'voice', 'rawx'])
  const all = errors.join('\n')
  assert.match(all, /dropped \/guard\/askCommands/)
  assert.match(all, /dropped \/recording\/futureKnob/)
  assert.equal(errors.length, 2)
})

test('failSoft: a bad pattern drops its whole list, and a missing required key is reported but not dropped', () => {
  const root = tmp(); video(root, { title: 'x', pitch: { id: 'abcdef' }, guard: { denyCommands: ['('], askCommands: ['y'] } })
  const { config, errors } = loadConfig(root, { lenient: true, failSoft: true })
  assert.deepEqual(config.guard.askCommands, ['y'])
  assert.notDeepEqual(config.guard.denyCommands, ['('])
  assert.match(errors.join('\n'), /dropped \/guard\/denyCommands/)
  assert.match(errors.join('\n'), /required property 'slug'/)
})

test('failSoft: JSON that does not parse still falls back to the defaults, and says so', () => {
  const root = tmp(); video(root, '{"slug": "x",')
  const { config, errors } = loadConfig(root, { lenient: true, failSoft: true })
  assert.match(errors[0], /not valid JSON.*defaults used/)
  assert.ok(config.guard.denyCommands.length > 0)
})

test('without failSoft, lenient still drops nothing', () => {
  const root = tmp(); video(root, { ...GOOD, recording: { futureKnob: 1 }, guard: { denyCommands: ['x'] } })
  const { config } = loadConfig(root, { lenient: true })
  assert.notDeepEqual(config.guard.denyCommands, ['x'])
})

test('failSoft: several problems under one key drop that key once, and the rest of video.json stays', () => {
  const cases = [
    { guard: { denyCommands: ['(', '['], askCommands: ['mine'] } },
    { guard: { denyCommands: [1, 2], askCommands: ['mine'] } },
    { audio: { music: { subscriptionUntil: 5 } }, guard: { askCommands: ['mine'] } },
  ]
  for (const extra of cases) {
    const root = tmp(); video(root, { ...GOOD, ...extra })
    const { config, errors } = loadConfig(root, { lenient: true, failSoft: true })
    assert.ok(config.guard.askCommands.includes('mine'), errors.join('\n'))
    assert.doesNotMatch(errors.join('\n'), /defaults used/)
    assert.equal(errors.filter(e => /\(dropped /.test(e)).length, 1)
  }
})

test('failSoft: a video.json that is not an object falls back to the defaults, and says so', () => {
  const root = tmp(); video(root, '[1]')
  const { errors } = loadConfig(root, { lenient: true, failSoft: true })
  assert.match(errors[0], /defaults used/)
})
