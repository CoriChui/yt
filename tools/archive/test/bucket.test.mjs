import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { credentials, openBucket, rcloneEnv, scrub, settings } from '../lib/bucket.mjs'
import { md5 } from './lib/fake.mjs'

const ID = 'fakeid123', SECRET = 'fakesecret456', HOST = 'acct789.example.com'

// rclone that copies to a folder and can be told to fail; security that answers with the fake key
function fake(t, body = '') {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt bucket ')))
  t.after(() => fs.rmSync(home, { recursive: true, force: true }))
  const bin = path.join(home, 'bin'), far = path.join(home, 'far')
  fs.mkdirSync(bin); fs.mkdirSync(far)
  fs.mkdirSync(path.join(home, '.config/yt'), { recursive: true })
  fs.writeFileSync(path.join(home, '.config/yt/archive.json'), JSON.stringify({ endpoint: `https://${HOST}`, bucket: 'my-bucket' }))
  const script = (name, text) => fs.writeFileSync(path.join(bin, name), text, { mode: 0o755 })
  script('taskpolicy', '#!/bin/sh\nshift 2\nexec "$@"\n')
  script('rclone', `#!${process.execPath}
const fs = require('fs'), path = require('path'), crypto = require('crypto')
const a = process.argv.slice(2), home = ${JSON.stringify(home)}, far = ${JSON.stringify(far)}
fs.appendFileSync(home + '/calls.jsonl', JSON.stringify({ a, env: process.env }) + '\\n')
const n = fs.readFileSync(home + '/calls.jsonl', 'utf8').trim().split('\\n').length
${body}
const list = a.includes('--files-from-raw') ? fs.readFileSync(a[a.indexOf('--files-from-raw') + 1], 'utf8').split('\\n').filter(Boolean) : []
const at = (p) => p.startsWith('ytarchive:my-bucket') ? far + p.slice(19) : p
if (a[0] === 'copy') for (const f of list) { const s = path.join(at(a[1]), f), d = path.join(at(a[2]), f); if (!fs.existsSync(s)) continue; if (a.includes('--ignore-existing') && fs.existsSync(d)) continue; fs.mkdirSync(path.dirname(d), { recursive: true }); fs.copyFileSync(s, d) }
if (a[0] === 'copyto') { fs.mkdirSync(path.dirname(at(a[2])), { recursive: true }); fs.copyFileSync(at(a[1]), at(a[2])) }
if (a[0] === 'lsjson') console.log(JSON.stringify(list.filter((f) => fs.existsSync(path.join(far, f))).map((f) => { const b = fs.readFileSync(path.join(far, f)); return { Path: f, Size: b.length, Hashes: f.includes('nohash') ? undefined : { md5: crypto.createHash('md5').update(b).digest('hex') } } })))
if (a[0] === 'cat') process.stdout.write(fs.readFileSync(at(a[1])))
`)
  const said = []
  const exec = (cmd, args) => { assert.equal(cmd, 'security'); return args.includes('-w') ? `${SECRET}\n` : `    "acct"<blob>="${ID}"\n` }
  const env = { PATH: `${bin}:/usr/bin:/bin`, RCLONE_VERBOSE: '2' }
  const calls = () => fs.readFileSync(path.join(home, 'calls.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
  return { home, far, said, calls, bucket: (o) => openBucket({ home, env, exec, waitMs: 1, log: (m) => said.push(m), ...o }), write: (rel, text) => { const f = path.join(home, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text) } }
}

test('push, list, read and pull by home-relative names', async (t) => {
  const f = fake(t)
  const names = ['Movies/yt/a b/Съёмка #1 & 50%.mp4', 'Movies/yt/a b/nohash.mp4']
  for (const n of names) f.write(n, `x ${n}`)
  const b = f.bucket()
  await b.push(names)
  const l = await b.list([...names, 'Movies/none.mp4'])
  assert.deepEqual([...l], [[names[0], { size: Buffer.byteLength(`x ${names[0]}`), md5: md5(`x ${names[0]}`) }], [names[1], { size: Buffer.byteLength(`x ${names[1]}`), md5: null }]])
  assert.equal(await b.read(names[0]), `x ${names[0]}`)
  assert.equal(await b.read('Movies/none.mp4'), null)
  await b.copy(names[0], 'Movies/yt/a b/archive/replaced/x/y.mp4')
  assert.equal(await b.read('Movies/yt/a b/archive/replaced/x/y.mp4'), `x ${names[0]}`)
  await assert.rejects(b.copy('a', '../b'), /not an object path/)
  fs.rmSync(path.join(f.home, names[0]))
  f.write(names[1], 'mine')
  await b.pull(names)
  assert.equal(fs.readFileSync(path.join(f.home, names[0]), 'utf8'), `x ${names[0]}`)
  assert.equal(fs.readFileSync(path.join(f.home, names[1]), 'utf8'), 'mine')
})

test('the key is only in the child\'s environment', async (t) => {
  const f = fake(t)
  await f.bucket().list(['a.mp4'])
  const { a, env } = f.calls()[0]
  assert.ok(![SECRET, ID, HOST].some((s) => a.join(' ').includes(s)))
  assert.equal(env.RCLONE_CONFIG_YTARCHIVE_SECRET_ACCESS_KEY, SECRET)
  assert.equal(env.RCLONE_CONFIG, '/dev/null')
  assert.equal(env.RCLONE_VERBOSE, undefined)
  assert.equal(process.env.RCLONE_CONFIG_YTARCHIVE_SECRET_ACCESS_KEY, undefined)
})

test('a failure is tried again, and what rclone says is scrubbed', async (t) => {
  const f = fake(t, `if (n < 3) { console.error('NOTICE: https://${HOST}/x ${ID} ${SECRET} my-bucket reset'); process.exit(1) }`)
  f.write('a.mp4', 'a')
  await f.bucket().push(['a.mp4'])
  assert.equal(f.calls().length, 3)
  assert.match(f.said.join('\n'), /reset/)
  for (const s of [SECRET, ID, HOST, 'acct789', 'my-bucket']) assert.ok(!f.said.join('\n').includes(s), s)
  const g = fake(t, `console.error('no ${SECRET}'); process.exit(3)`)
  await assert.rejects(g.bucket().read('a.mp4'), (e) => /lsjson failed/.test(e.message) && !e.message.includes(SECRET))
  assert.equal(g.calls().length, 3)
})

test('a recording that starts stops the transfer, with no more tries', async (t) => {
  const f = fake(t, 'setTimeout(() => {}, 20000); return')
  f.write('a.mp4', 'a')
  await assert.rejects(f.bucket({ pollMs: 300, stopWhen: () => 'a recording started' }).push(['a.mp4']), /a recording started/)
})

test('a path that climbs out or holds a line break is refused', async (t) => {
  const b = fake(t).bucket()
  for (const p of ['../x', '/etc/x', 'a\nb']) await assert.rejects(b.push([p]), /not an object path/)
})

test('settings and credentials say what is missing and print nothing', (t) => {
  const f = fake(t)
  assert.deepEqual(settings(f.home), { endpoint: `https://${HOST}`, bucket: 'my-bucket', service: 'r2-video-archive' })
  fs.writeFileSync(path.join(f.home, '.config/yt/archive.json'), JSON.stringify({ endpoint: 'http://x', bucket: 'b-1' }))
  assert.throws(() => settings(f.home), /https address/)
  fs.rmSync(path.join(f.home, '.config/yt/archive.json'))
  assert.throws(() => settings(f.home), /no bucket settings/)
  assert.throws(() => credentials('x', () => { throw new Error('44') }), /no bucket key in the Keychain/)
  assert.equal(scrub(`${SECRET} ${ID} ${HOST}`, { endpoint: `https://${HOST}`, id: ID, secret: SECRET }), '*** *** ***')
  assert.equal(rcloneEnv({ endpoint: 'e', id: 'i', secret: 's' }, { A: '1', RCLONE_X: '2' }).RCLONE_X, undefined)
})
