import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { buildLine, indexHtml, resolveRequest } from '../lib/replay.mjs'

const yt = fileURLToPath(new URL('../../yt/yt.mjs', import.meta.url))
const replay = fileURLToPath(new URL('../replay.mjs', import.meta.url))
const guard = fileURLToPath(new URL('../../../hooks/guard.mjs', import.meta.url))

function video(freeze) {
  const dir = mkdtempSync(join(tmpdir(), 'yt-replay-'))
  const out = join(dir, 'out')
  const log = join(dir, 'builds.log')
  const capture = { freeze: { paths: ['world'], ...freeze } }
  if (capture.freeze.build) capture.freeze.build = capture.freeze.build.replace('LOG', log)
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'Road', pitch: { id: 'abcdef12' }, paths: { output: out, outputBase: join(dir, 'base') }, capture }))
  mkdirSync(join(dir, 'world'))
  writeFileSync(join(dir, 'world', 'index.html'), 'v1')
  const env = { ...process.env, YT_PROJECT: dir, YT_HEAVY_LOCK: join(dir, 'heavy') }
  const v = {
    dir, out, log,
    yt: (...args) => spawnSync(process.execPath, [yt, ...args], { cwd: dir, encoding: 'utf8', env }),
    hook: (event, input) => spawnSync(process.execPath, [guard, event], { input: JSON.stringify({ cwd: dir, ...input }), encoding: 'utf8', env }),
    builds: () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').length : 0),
    env,
  }
  // two owner requests: R1 v1 to v2, R2 v2 to v3 (R1's after and R2's before are the same state)
  const step = (words, next) => {
    v.hook('prompt', { prompt: words })
    v.hook('pre-write', { tool_name: 'Edit', tool_input: { file_path: join(dir, 'world', 'index.html') } })
    writeFileSync(join(dir, 'world', 'index.html'), next)
  }
  v.twoCards = () => {
    step('make the road <wider>', 'v2')
    step('now add a bridge', 'v3')
    v.hook('prompt', { prompt: 'that is it' })
    v.yt('card', 'note', 'R1', '--changed', 'the road is wider', '--show', 'drive to the end of the road')
  }
  return v
}

const BUILD = 'mkdir -p {out} && cp {src}/world/index.html {out}/index.html && echo x >> LOG'

test('buildLine quotes the paths, quotes inside them too', () => {
  assert.equal(buildLine('vite build {src} --outDir {out}', '/a b/src', "/o'k"), "vite build '/a b/src' --outDir '/o'\\''k'")
})

test('replay build builds each frozen state once, skips built ones, copies a state it already built, and --again rebuilds', () => {
  const v = video({ kind: 'static', build: BUILD })
  v.twoCards()
  const r = v.yt('replay', 'build')
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /built R1-before, R1-after, R2-before, R2-after \(3 builds, 1 copied from the same state\)/)
  assert.equal(v.builds(), 3)
  const page = (name) => readFileSync(join(v.out, 'capture', 'replays', name, 'index.html'), 'utf8')
  assert.deepEqual(['R1-before', 'R1-after', 'R2-before', 'R2-after'].map(page), ['v1', 'v2', 'v2', 'v3'])
  assert.match(v.yt('replay', 'build').stdout, /every frozen version is built \(4\)/)
  assert.equal(v.builds(), 3)
  // a redone freeze is built again
  writeFileSync(join(v.dir, 'world', 'index.html'), 'v3b')
  v.yt('freeze', 'after', '--card', 'R2')
  assert.match(v.yt('replay', 'build').stdout, /built R2-after \(1 builds/)
  assert.equal(page('R2-after'), 'v3b')
  assert.match(v.yt('replay', 'build', '--card', 'R1', '--again').stdout, /built R1-before, R1-after \(2 builds/)
  assert.equal(v.yt('replay', 'build', '--card', 'R9').status, 1)
})

test('replay build refuses while recording and when the build fails leaves no half build', () => {
  const v = video({ kind: 'static', build: BUILD })
  v.twoCards()
  mkdirSync(join(v.out, 'state'), { recursive: true })
  writeFileSync(join(v.out, 'state', 'recording.json'), '{}')
  const r = v.yt('replay', 'build')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /OBS is recording.*heavy job.*after yt rec stop/)
  assert.equal(v.builds(), 0)

  const bad = video({ kind: 'static', build: 'mkdir -p {out} && false' })
  bad.twoCards()
  const b = bad.yt('replay', 'build')
  assert.equal(b.status, 1)
  assert.match(b.stderr, /R1-before: the build exited 1/)
  assert.equal(existsSync(join(bad.out, 'capture', 'replays', 'R1-before')), false)
})

test('replay build on copy, and static with no build command', () => {
  const v = video({ kind: 'copy' })
  const r = v.yt('replay', 'build')
  assert.equal(r.status, 0)
  assert.match(r.stdout, /is for the static kind\. This video's freeze kind is copy/)
  const s = video({ kind: 'static' }).yt('replay', 'build')
  assert.equal(s.status, 1)
  assert.match(s.stderr, /capture\.freeze\.build is not set/)
  assert.equal(video({}).yt('replay', 'nope').status, 2)
})

test('the index lists cards in real time order with the words as typed, escaped, before and after, and how to see the difference', () => {
  const v = video({ kind: 'copy' })
  v.twoCards()
  const cx = { settings: { freeze: { kind: 'copy', serve: null } }, paths: { out: join(v.out, 'capture'), freezes: join(v.out, 'capture', 'freezes'), replays: join(v.out, 'capture', 'replays') } }
  const cards = readFileSync(join(v.dir, 'capture', 'cards.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
  cards[1].promptAt = '2000-01-01T00:00:00+05:00'
  const html = indexHtml(cards, cx, { title: 'Road replays' })
  assert.ok(html.indexOf('now add a bridge') < html.indexOf('make the road'), 'time order, not id order')
  assert.match(html, /make the road &lt;wider&gt;/)
  assert.match(html, /Before: <a href="\/R1-before\/">R1-before<\/a>/)
  assert.match(html, /After: <a href="\/R1-after\/">R1-after<\/a>/)
  assert.match(html, /To see the difference: drive to the end of the road/)
  assert.match(html, /To see the difference: no note yet/)
  assert.doesNotMatch(html, /class="(chip|tag|badge)/)
  assert.equal(resolveRequest('/R1-before/world/index.html', cx).file, join(cx.paths.freezes, 'R1-before', 'files', 'world', 'index.html'))
  assert.equal(resolveRequest('/R1-before/../../state.json', cx), null)
  assert.equal(resolveRequest('/R1-before/%2e%2e/freeze.json', cx), null)
  assert.equal(resolveRequest('/etc/passwd', cx), null)
})

test('replay serve answers on 127.0.0.1 with the index and the frozen files', async () => {
  const v = video({ kind: 'copy' })
  v.twoCards()
  // the entry itself, not through yt: killing yt would leave its child serving
  const child = spawn(process.execPath, [replay, 'serve', '--port', '0'], { cwd: v.dir, env: v.env })
  try {
    const at = await new Promise((ok, no) => {
      let buf = ''
      child.stdout.on('data', (d) => {
        buf += d
        const m = buf.match(/serving the replays at (http:\/\/127\.0\.0\.1:\d+\/)/)
        if (m) ok(m[1])
      })
      child.on('exit', (code) => no(new Error(`serve exited ${code}`)))
      setTimeout(() => no(new Error('serve did not start')), 10000)
    })
    const index = await (await fetch(at)).text()
    assert.match(index, /<title>Road replays<\/title>/)
    assert.match(index, /make the road &lt;wider&gt;/)
    const file = await fetch(`${at}R1-after/world/index.html`)
    assert.equal(file.status, 200)
    assert.equal(await file.text(), 'v2')
    const dir = await fetch(`${at}R1-after/world`, { redirect: 'manual' })
    assert.equal(dir.status, 301)
    const list = await (await fetch(`${at}R1-after/`)).text()
    assert.match(list, /href="\/R1-after\/world\/"/)
    assert.equal((await fetch(`${at}R1-after/..%2f..%2fstate.json`)).status, 404)
    // a new card shows up without a restart
    v.hook('prompt', { prompt: 'a third ask' })
    v.hook('pre-write', { tool_name: 'Edit', tool_input: { file_path: join(v.dir, 'world', 'index.html') } })
    assert.match(await (await fetch(at)).text(), /a third ask/)
  } finally {
    const gone = new Promise((ok) => child.once('exit', ok))
    child.kill()
    await gone
  }
})

test('replay serve and build print the off line in a final video', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-replay-final-'))
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, paths: { output: join(dir, 'out') }, capture: 'final' }))
  for (const args of [['replay', 'serve'], ['replay', 'build'], ['replay']]) {
    const r = spawnSync(process.execPath, [yt, ...args], { cwd: dir, encoding: 'utf8', env: { ...process.env, YT_PROJECT: dir } })
    assert.equal(r.stdout, 'capture is off for this video (capture: final)\n')
    assert.equal(r.status, 0)
  }
})
