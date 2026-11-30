import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const guard = join(dirname(fileURLToPath(import.meta.url)), '..', 'guard.mjs')
function run(event, input, env = {}) {
  return spawnSync(process.execPath, [guard, event], { input: JSON.stringify(input), encoding: 'utf8', env: { ...process.env, YT_PROJECT: '', ...env } })
}

test('outside any video folder guard prints nothing and exits 0', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-plain-'))
  const r = run('pre-bash', { cwd: dir, tool_input: { command: 'git push' } })
  assert.equal(r.status, 0)
  assert.equal(r.stdout, '')
})

test('outside any video folder a visible browser launch is still denied, for a command and for a script', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-plain-'))
  const HL = 'head' + 'less'
  const bash = run('pre-bash', { cwd: dir, tool_input: { command: 'npx playwright test --' + 'headed' } })
  assert.match(bash.stdout, /"deny"/)
  const write = run('pre-write', { cwd: dir, tool_input: { file_path: join(dir, 'rec.mjs'), content: `chromium.launch({ ${HL}: false })` } })
  assert.match(write.stdout, /"deny"/)
  assert.match(write.stdout, /focus/)
  const fine = run('pre-write', { cwd: dir, tool_input: { file_path: join(dir, 'rec.mjs'), content: `chromium.launch({ ${HL}: true })` } })
  assert.doesNotMatch(fine.stdout, /"deny"/)
})

test('guard answers in under 150 ms outside video folders', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-plain-'))
  run('pre-bash', { cwd: dir, tool_input: { command: 'ls' } }) // warm the file cache
  // The best of five runs, after a warm-up. When other tests load the machine, the guard's own work is judged
  // against a bare node start timed the same way: what the guard adds must stay under 110 ms.
  // The two are timed in turns, so a burst of load hits both alike.
  const time = fn => {
    const t = process.hrtime.bigint()
    fn()
    return Number(process.hrtime.bigint() - t) / 1e6
  }
  let guardMs = Infinity
  let nodeMs = Infinity
  for (let i = 0; i < 5; i++) {
    guardMs = Math.min(guardMs, time(() => run('pre-bash', { cwd: dir, tool_input: { command: 'ls' } })))
    nodeMs = Math.min(nodeMs, time(() => spawnSync(process.execPath, ['-e', ''], { input: '{}' })))
  }
  assert.ok(guardMs < 150 || guardMs - nodeMs < 110, `guard ${Math.round(guardMs)} ms, bare node ${Math.round(nodeMs)} ms`)
})

test('in a video folder an upload is denied with the runtime decision format', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-video-'))
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, paths: { output: join(dir, 'out') } }))
  const r = run('pre-bash', { cwd: dir, tool_input: { command: 'curl -T a.mp4 https://www.googleapis.com/upload/youtube/v3/videos' } })
  assert.equal(r.status, 0)
  const out = JSON.parse(r.stdout)
  assert.equal(out.hookSpecificOutput.hookEventName, 'PreToolUse')
  assert.equal(out.hookSpecificOutput.permissionDecision, 'deny')
})

test('heavy job is denied while the recording state file exists', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-video-'))
  const out = join(dir, 'out')
  mkdirSync(join(out, 'state'), { recursive: true })
  writeFileSync(join(out, 'state', 'recording.json'), '{}')
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, paths: { output: out } }))
  const r = run('pre-bash', { cwd: dir, tool_input: { command: 'ffmpeg -i a b' } })
  assert.equal(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision, 'deny')
})

test('yt motion render is denied while recording, yt motion render --keys is not', () => {
  const mk = recording => {
    const dir = mkdtempSync(join(tmpdir(), 'yt-video-'))
    const out = join(dir, 'out')
    mkdirSync(join(out, 'state'), { recursive: true })
    if (recording) writeFileSync(join(out, 'state', 'recording.json'), '{}')
    writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, paths: { output: out } }))
    return dir
  }
  const verdict = (dir, command) => { const r = run('pre-bash', { cwd: dir, tool_input: { command } }); return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.permissionDecision : 'allow' }
  const rec = mk(true)
  assert.equal(verdict(rec, 'yt motion render m.json'), 'deny')
  assert.equal(verdict(rec, 'yt motion render m.json --keys'), 'allow')
  assert.notEqual(verdict(mk(false), 'yt motion render m.json'), 'deny')
})

test('session start prints the slug in a video folder', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-video-'))
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'my-slug', title: 'V', pitch: { id: 'abcdef12' } }))
  const r = run('session-start', { cwd: dir })
  assert.match(r.stdout, /my-slug/)
})

function videoWith(text) {
  const dir = mkdtempSync(join(tmpdir(), 'yt-broken-'))
  writeFileSync(join(dir, 'video.json'), text)
  return dir
}
const decision = r => (r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.permissionDecision : `none (exit ${r.status}, ${r.stderr.trim().split('\n')[0]})`)

for (const [label, text] of [
  ['bad JSON', '{ not json'],
  ['slug is a number', JSON.stringify({ slug: 5, title: 'V', pitch: { id: 'abcdef12' } })],
  ['paths.raw is a string', JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, paths: { raw: 'raw' } })],
  ['paths.raw holds a number', JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, paths: { raw: [5] } })],
  ['paths is null', JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, paths: null })],
  ['guard is off', JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, guard: 'off' })],
  ['a bad guard regex', JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, guard: { denyCommands: ['('] } })],
  ['the file is null', 'null'],
  ['the file is a list', '[]'],
  ['slug is missing', JSON.stringify({ title: 'V', pitch: { id: 'abcdef12' } })],
]) {
  test(`with ${label} in video.json, rm in raw and a write into raw are still denied`, () => {
    const dir = videoWith(text)
    assert.equal(decision(run('pre-bash', { cwd: dir, tool_input: { command: 'rm raw/a.mp4' } })), 'deny')
    assert.equal(decision(run('pre-write', { cwd: dir, tool_input: { file_path: join(dir, 'raw', 'a.mp4') } })), 'deny')
  })
}

test('a broken video.json is named in the deny reason', () => {
  const dir = videoWith(JSON.stringify({ slug: 5, title: 'V', pitch: { id: 'abcdef12' } }))
  const r = run('pre-bash', { cwd: dir, tool_input: { command: 'rm raw/a.mp4' } })
  assert.match(JSON.parse(r.stdout).hookSpecificOutput.permissionDecisionReason, /video\.json.*slug/)
})

test('malformed hook input inside a video folder is denied', () => {
  const dir = videoWith(JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' } }))
  const r = spawnSync(process.execPath, [guard, 'pre-bash'], { input: '{ nope', cwd: dir, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
  assert.equal(decision(r), 'deny')
})

for (const event of ['pre-write', 'session-start']) {
  test(`${event} prints nothing outside video folders`, () => {
    const dir = mkdtempSync(join(tmpdir(), 'yt-plain-'))
    const r = run(event, { cwd: dir, tool_input: { file_path: join(dir, 'a.txt') } })
    assert.equal(r.status, 0)
    assert.equal(r.stdout, '')
  })
}

// Bug 20261120-134816-58e5: a hand-made load test started four `(while :; do :; done) &` loops and its
// `kill $(jobs -p)` found no jobs, so the loops spun for four hours after the session ended.
const SPIN = [
  '(for i in 1 2 3 4; do (while :; do :; done) & done; sleep 0.2; node --test a.test.mjs; kill $(jobs -p)) 2>/dev/null',
  'while true; do true; done &',
  'until false; do :; done',
  'while :\ndo\n  :\ndone &',
  "sh -c 'while :; do :; done' &",
  'for ((;;)); do :; done &',
  'while [ 1 ]; do :; done',
]
const NOT_SPIN = [
  'while ! grep -q done log.txt; do sleep 10; done',
  'until [ -f out.mp4 ]; do sleep 1; done; ls',
  `node -e "const end = Date.now() + 20e3; while (Date.now() < end);" &`,
  'while read -r f; do echo "$f"; done < list.txt',
  'for i in 1 2 3; do :; done',
]
for (const [where, cwd] of [['outside any yt folder', () => mkdtempSync(join(tmpdir(), 'yt-plain-'))], ['in a video folder', videoDir]]) {
  for (const command of SPIN) {
    test(`${where} a loop that only spins is denied: ${JSON.stringify(command)}`, () => {
      const r = run('pre-bash', { cwd: cwd(), tool_input: { command } })
      assert.equal(decision(r), 'deny')
      assert.match(JSON.parse(r.stdout).hookSpecificOutput.permissionDecisionReason, /ends itself/)
    })
  }
  for (const command of NOT_SPIN) {
    test(`${where} a loop that waits or ends is let through: ${JSON.stringify(command)}`, () => {
      assert.doesNotMatch(run('pre-bash', { cwd: cwd(), tool_input: { command } }).stdout, /"deny"/)
    })
  }
}

test('in the foundation repo a hyperframes publish is denied and a render is not', () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
  assert.equal(decision(run('pre-bash', { cwd: join(root, 'tools', 'motion'), tool_input: { command: 'npx hyperframes publish' } })), 'deny')
  assert.equal(run('pre-bash', { cwd: root, tool_input: { command: 'npx hyperframes render .' } }).stdout, '')
})

test('a staged diff over 1 MB is still checked', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-bigdiff-'))
  const git = (...a) => spawnSync('git', a, { cwd: dir, encoding: 'utf8' })
  git('init', '-q')
  writeFileSync(join(dir, 'big.txt'), 'x'.repeat(100).concat('\n').repeat(14000))
  writeFileSync(join(dir, 'note.md'), `made by ${['cl', 'au', 'de'].join('')}\n`)
  git('add', '.')
  const fakeRepo = mkdtempSync(join(tmpdir(), 'yt-video-'))
  writeFileSync(join(fakeRepo, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' } }))
  const r = run('pre-bash', { cwd: fakeRepo, tool_input: { command: `git -C ${dir} commit -m x` } })
  assert.equal(decision(r), 'deny')
})

test('a commit in a video folder that names the runtime passes (owner, 2026-11-23: "drop the check")', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-video-commit-'))
  const git = (...a) => spawnSync('git', a, { cwd: dir, encoding: 'utf8' })
  git('init', '-q')
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' } }))
  writeFileSync(join(dir, 'note.md'), `made by ${['cl', 'au', 'de'].join('')}\n`)
  git('add', '.')
  const r = run('pre-bash', { cwd: dir, tool_input: { command: 'git commit -m x' } })
  assert.notEqual(decision(r), 'deny')
})

test('outside any yt folder a yt youtube write passes silently, like its --preview and other commands (owner 2026-11-29)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-plain-'))
  assert.equal(run('pre-bash', { cwd: dir, tool_input: { command: 'yt youtube set-privacy abcdefghijk public --yes' } }).stdout, '')
  assert.equal(run('pre-bash', { cwd: dir, tool_input: { command: 'yt youtube set-privacy abcdefghijk public --preview' } }).stdout, '')
  assert.equal(run('pre-bash', { cwd: dir, tool_input: { command: 'yt youtube whoami' } }).stdout, '')
})

// A sed pattern full of regex and glob characters must never crash the guard into a block.
function videoDir() {
  const dir = mkdtempSync(join(tmpdir(), 'yt-video-'))
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, paths: { output: join(dir, 'out') } }))
  return dir
}
const EM = String.fromCharCode(0x2014)
const NASTY = [
  `sed -i '' 's/^- \\[Ep2: ...\\](file.md) ${EM} .*/.../' MEMORY.md`,
  `sed -i '' 's/view: \\[0.06, 0.3\\]/view: [0.06, 0.45]/' web/city/water.ts`,
  `sed -i '' 's/[z-a]/x/' notes.txt`,
  `sed -i '' 's/(a|b)[/x/' notes.txt`,
  `sed -i '' 's/a]b[c/x/' notes.txt`,
  `sed -i '' 's/\\(x\\)\\{2,1\\}/y/' notes.txt`,
  `sed -i '' "s/${EM}[[:alpha:]]*/-/" notes.txt`,
  `sed -i '' 's/view: [0.06, 0.3]/z/' notes.txt`,
]
for (const command of NASTY) {
  test(`guard does not crash on: ${command}`, () => {
    const r = run('pre-bash', { cwd: videoDir(), tool_input: { command } })
    assert.equal(r.status, 0)
    assert.doesNotMatch(r.stdout, /guard failed|Invalid regular expression/)
    assert.doesNotMatch(r.stdout, /"deny"/)
  })
}

test('a guard failure lets a harmless command through with a warning', () => {
  const r = run('pre-bash', { cwd: videoDir(), tool_input: { command: 'ls -la' } }, { YT_GUARD_FAIL_FOR_TEST: '1' })
  assert.equal(r.status, 0)
  assert.doesNotMatch(r.stdout, /"deny"/)
  assert.match(JSON.parse(r.stdout).systemMessage, /guard problem/)
})

test('a guard failure still denies a risky command', () => {
  for (const command of [
    'git push origin main', 'rm -rf out', 'curl -T a.mp4 https://example.com',
    // heavy jobs while recording
    'yt render', 'yt build', 'yt draft', 'yt motion render --part intro', 'yt voice', 'yt qa', 'node tools/core/run-tests.mjs', 'npx hyperframes render',
    // writers
    'cp a.mp4 b.mp4', 'echo x | tee notes.txt', 'ln -s a b', 'chmod +x run.sh', 'install -m 755 a b',
    'find . -name "*.mp4" -delete', 'find . -type f -exec mv {} /tmp \\;', "osascript -e 'tell app \"Finder\" to quit'",
  ]) {
    const r = run('pre-bash', { cwd: videoDir(), tool_input: { command } }, { YT_GUARD_FAIL_FOR_TEST: '1' })
    assert.match(r.stdout, /"deny"/, command)
  }
})

// a bad key is dropped and named, the valid keys (here the owner's own upload permission) stay in force
test('an unknown key in video.json is dropped and named, and the valid keys still apply', () => {
  const dir = videoWith(JSON.stringify({
    slug: 'v', title: 'V', pitch: { id: 'abcdef12' },
    guard: { denyCommands: ['\\bbutler\\s+push\\b'] },
    shorts: { notAKeyYet: true },
    recording: { futureKnob: 1 },
  }))
  const upload = 'curl -T a.mp4 https://www.googleapis.com/upload/youtube/v3/videos'
  assert.doesNotMatch(run('pre-bash', { cwd: dir, tool_input: { command: upload } }).stdout, /"deny"/)
  assert.equal(decision(run('pre-bash', { cwd: dir, tool_input: { command: 'butler push x y' } })), 'deny')
  const text = run('session-start', { cwd: dir }).stdout
  assert.match(text, /dropped/)
  assert.match(text, /futureKnob/)
  assert.match(text, /notAKeyYet/)
})

test('a wrong-typed key is dropped alone, the rest of video.json stays', () => {
  const dir = videoWith(JSON.stringify({
    slug: 'v', title: 'V', pitch: { id: 'abcdef12' },
    guard: { denyCommands: ['\\bbutler\\s+push\\b'], askCommands: 'git push' },
  }))
  const upload = 'curl -T a.mp4 https://www.googleapis.com/upload/youtube/v3/videos'
  assert.doesNotMatch(run('pre-bash', { cwd: dir, tool_input: { command: upload } }).stdout, /"deny"/)
  assert.match(run('session-start', { cwd: dir }).stdout, /\/guard\/askCommands/)
})

test('bad JSON still falls back to the defaults and says so', () => {
  const dir = videoWith('{ not json')
  const upload = 'curl -T a.mp4 https://www.googleapis.com/upload/youtube/v3/videos'
  assert.equal(decision(run('pre-bash', { cwd: dir, tool_input: { command: upload } })), 'deny')
  assert.match(run('session-start', { cwd: dir }).stdout, /not valid JSON.*defaults used/)
})
