import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'
import { loadConfig } from '../../core/lib/project.mjs'
import { validate } from '../../core/lib/validate.mjs'
import { memeSettings, pyArgs } from '../lib/py.mjs'

const defaults = JSON.parse(readFileSync(join(FOUNDATION_ROOT, 'config', 'defaults.json'), 'utf8'))
const { config } = loadConfig(null)
const entry = join(FOUNDATION_ROOT, 'tools', 'meme', 'meme.mjs')

test('pyArgs maps vault find to vault.py with -I', () => {
  const r = pyArgs('vault', ['find', 'x'], { config, env: {} })
  assert.equal(r.cmd, 'python3')
  assert.deepEqual(r.argv, ['-I', '-B', join(FOUNDATION_ROOT, 'tools', 'meme', 'py', 'vault.py'), 'find', 'x'])
  assert.throws(() => pyArgs('beats', [], { config, env: {} }))
})

test('MEME_VAULT from config unless set', () => {
  assert.equal(pyArgs('vault', [], { config, env: {} }).env.MEME_VAULT, join(homedir(), 'MemeVault'))
  const custom = { ...config, memes: { ...config.memes, vault: '~/elsewhere' } }
  assert.equal(pyArgs('vault', [], { config: custom, env: {} }).env.MEME_VAULT, join(homedir(), 'elsewhere'))
  assert.equal(pyArgs('vault', [], { config, env: { MEME_VAULT: '/set/by/env' } }).env.MEME_VAULT, '/set/by/env')
})

test('memeSettings reads the memes block', () => {
  assert.deepEqual(memeSettings(config, { env: {} }), { density: 'medium', media: 'both', bans: [], maxBelowVoiceDb: 6, soundMaxSec: 2, vault: join(homedir(), 'MemeVault') })
})

test('memeSettings falls back to the spec defaults with no memes block', () => {
  assert.deepEqual(memeSettings({}, { env: {} }), { density: 'medium', media: 'both', bans: [], maxBelowVoiceDb: 6, soundMaxSec: 2, vault: join(homedir(), 'MemeVault') })
})

test('unknown subcommand exits 2 with usage', () => {
  const r = spawnSync('node', [entry, 'nope'], { encoding: 'utf8' })
  assert.equal(r.status, 2)
  assert.match(r.stderr, /usage: yt meme/)
  assert.equal(spawnSync('node', [entry], { encoding: 'utf8' }).status, 2)
})

test('python output and exit codes reach the caller', () => {
  const dir = mkdtempSync(join(tmpdir(), 'meme-cli-'))
  try {
    const env = { ...process.env, MEME_VAULT: join(dir, 'vault') }
    const found = spawnSync('node', [entry, 'vault', 'find', 'zzz-no-such-meme'], { encoding: 'utf8', cwd: dir, env })
    assert.equal(found.status, 0, found.stderr)
    assert.equal(found.stdout.trim(), '[]')
    const bad = spawnSync('node', [entry, 'vault'], { encoding: 'utf8', cwd: dir, env })
    assert.equal(bad.status, 2)
    assert.match(bad.stderr, /vault\.py: error/)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('a relative path resolves against the caller folder, not the foundation', () => {
  const dir = mkdtempSync(join(tmpdir(), 'meme-cli-'))
  try {
    writeFileSync(join(dir, 'cut.mp4'), 'x')
    const env = { ...process.env, MEME_VAULT: join(dir, 'vault') }
    const body = JSON.stringify({ name: 'Rel Path', kind: 'clip', source_url: 'https://example.com/v' })
    const r = spawnSync('node', [entry, 'vault', 'add', '--entry', body, '--file', 'cut.mp4'], { encoding: 'utf8', cwd: dir, env })
    assert.equal(r.status, 0, r.stderr)
    assert.equal(JSON.parse(r.stdout).file, 'assets/rel-path/cut.mp4')
    assert.ok(existsSync(join(dir, 'vault', 'assets', 'rel-path', 'cut.mp4')))
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('config memes block validates and has the spec defaults', () => {
  assert.deepEqual(defaults.memes, { density: 'medium', media: 'both', bans: [], maxBelowVoiceDb: 6, soundMaxSec: 2, vault: '~/MemeVault' })
  assert.deepEqual(validate('video', { slug: 's', title: 'T', pitch: { id: 'p00001' }, memes: { density: 'heavy', bans: ['x'] } }), [])
  assert.ok(validate('video', { slug: 's', title: 'T', pitch: { id: 'p00001' }, memes: { nope: 1 } }).length > 0)
  assert.ok(validate('video', { slug: 's', title: 'T', pitch: { id: 'p00001' }, memes: { density: 'loud' } }).length > 0)
})

test('heavyCommands match yt meme get, page and apply but not beats or list', () => {
  const heavy = command => defaults.guard.heavyCommands.some(p => new RegExp(p).test(command))
  for (const c of ['yt meme get 3', 'yt meme page', 'yt   meme apply --dry-run', 'yt meme fetch clip u', 'yt meme process sound a b']) assert.ok(heavy(c), c)
  for (const c of ['yt meme beats', 'yt meme list', 'yt meme check', 'yt meme vault find x']) assert.ok(!heavy(c), c)
})

test('memeSettings: MEME_VAULT beats memes.vault (with ~ expanded), and config is the fallback', () => {
  const cfg = { memes: { vault: '~/FromConfig' } }
  assert.equal(memeSettings(cfg, { env: { MEME_VAULT: '~/FromEnv' } }).vault, join(homedir(), 'FromEnv'))
  assert.equal(memeSettings(cfg, { env: { MEME_VAULT: '' } }).vault, join(homedir(), 'FromConfig'))
  assert.equal(memeSettings(cfg, { env: {} }).vault, join(homedir(), 'FromConfig'))
  assert.equal(pyArgs('vault', [], { config: cfg, env: { MEME_VAULT: '/already/set' } }).env.MEME_VAULT, '/already/set')
})

test('a bad video.json value stops yt meme with the problem named; the defaults never apply', () => {
  const dir = mkdtempSync(join(tmpdir(), 'meme-cli-'))
  try {
    writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 's', title: 'T', pitch: { id: 'p00001' }, memes: { density: 'loud' } }))
    const env = { ...process.env, MEME_VAULT: join(dir, 'vault') }
    const r = spawnSync('node', [entry, 'vault', 'find', 'zzz'], { encoding: 'utf8', cwd: dir, env })
    assert.equal(r.status, 1)
    assert.match(r.stderr, /yt meme: video\.json has a problem, so nothing was run:\n.*density/)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
