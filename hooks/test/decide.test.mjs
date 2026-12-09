import { test } from 'node:test'
import assert from 'node:assert/strict'
import { decidePreBash, decidePreWrite, sessionStartSummary, addedLines, visibleBrowserDecision, visibleBrowserWriteDecision } from '../lib/decide.mjs'
import { loadConfig } from '../../tools/core/lib/project.mjs'
import { rtPaths, runtimeName } from '../../tools/core/lib/foundation.mjs'

const { config: defaults } = loadConfig(null)
const root = '/v/my-video'
function ctx(over = {}) {
  return { kind: 'video', root, cwd: root, config: { ...defaults, slug: 'my-video', title: 'My video', pitch: { id: 'abcdef12' } }, configErrors: [], recording: false, ...over }
}

test('a publish command on the deny list is denied in a video folder', () => {
  const r = decidePreBash('butler push build user/game:mac', ctx())
  assert.equal(r.decision, 'deny')
  assert.match(r.reason, /owner/)
})

test('a YouTube upload is no longer denied (owner 2026-12-08: the upload block is removed)', () => {
  for (const cmd of ['curl -T v.mp4 https://www.googleapis.com/upload/youtube/v3/videos', 'youtube-upload --title x v.mp4'])
    assert.notEqual(decidePreBash(cmd, ctx()).decision, 'deny', cmd)
})

test('reading a file whose path holds the publishing words is not publishing (bug 20261118-135933-201a)', () => {
  for (const cmd of [
    'cd ~/Desktop/web/youtube/gta6; cat packaging/upload.json',
    'cat /Users/me/Desktop/web/youtube/gta6/packaging/upload.json',
    'jq .title "./packaging/upload.json" ~/web/youtube/x',
  ]) assert.equal(decidePreBash(cmd, ctx()).decision, 'allow', cmd)
  for (const cmd of [
    'butler push build user/game:mac',
    'cd ~/web/youtube/gta6; butler push build user/game:mac',
  ]) assert.equal(decidePreBash(cmd, ctx()).decision, 'deny', cmd)
})

test('git push asks', () => {
  assert.equal(decidePreBash('git push origin main', ctx()).decision, 'ask')
})

test('git push after another command still asks', () => {
  assert.equal(decidePreBash('npm test && git push', ctx()).decision, 'ask')
})

test('ffmpeg is denied only while recording', () => {
  assert.equal(decidePreBash('ffmpeg -i a.mp4 b.mp4', ctx()).decision, 'allow')
  const r = decidePreBash('ffmpeg -i a.mp4 b.mp4', ctx({ recording: true }))
  assert.equal(r.decision, 'deny')
  assert.match(r.reason, /recording/)
})

test('rm inside raw is denied, rm elsewhere is allowed', () => {
  assert.equal(decidePreBash('rm raw/a.mp4', ctx()).decision, 'deny')
  assert.equal(decidePreBash('rm -f casts/x.cast', ctx()).decision, 'deny')
  assert.equal(decidePreBash('rm notes.txt', ctx()).decision, 'allow')
})

test('a path with spaces inside raw is still caught', () => {
  assert.equal(decidePreBash('rm "raw/2026-11-08 18-17-00.mp4"', ctx()).decision, 'deny')
})

test('moving a file out of raw and redirecting into raw are denied', () => {
  assert.equal(decidePreBash('mv raw/a.mp4 /tmp/a.mp4', ctx()).decision, 'deny')
  assert.equal(decidePreBash('echo x > raw/a.mp4', ctx()).decision, 'deny')
  assert.equal(decidePreBash('cd raw && rm a.mp4', ctx({ cwd: root })).decision, 'deny')
})

test('commit with the runtime word in the diff is denied with file:line', () => {
  const diff = `diff --git a/docs/a.md b/docs/a.md\n+++ b/docs/a.md\n@@ -0,0 +1,2 @@\n+fine\n+made by ${runtimeName()}\n`
  const r = decidePreBash('git commit -m "Add docs"', ctx(), { diff })
  assert.equal(r.decision, 'deny')
  assert.match(r.reason, /docs\/a\.md:2/)
})

test('commit message with an em-dash is denied', () => {
  const r = decidePreBash('git commit -m "Add docs \u2014 first pass"', ctx(), { diff: '' })
  assert.equal(r.decision, 'deny')
  assert.match(r.reason, /em-dash/)
})

test('em-dash in an added markdown line is denied, in code it is allowed', () => {
  const md = `+++ b/a.md\n@@ -0,0 +1 @@\n+one \u2014 two\n`
  const js = `+++ b/a.mjs\n@@ -0,0 +1 @@\n+// one \u2014 two\n`
  assert.equal(decidePreBash('git commit -m "x"', ctx(), { diff: md }).decision, 'deny')
  assert.equal(decidePreBash('git commit -m "x"', ctx(), { diff: js }).decision, 'allow')
})

test('commit rule also runs in the foundation repo, other rules do not', () => {
  const f = ctx({ kind: 'foundation' })
  const diff = `+++ b/x.md\n@@ -0,0 +1 @@\n+${runtimeName()}\n`
  assert.equal(decidePreBash('git commit -m "x"', f, { diff }).decision, 'deny')
  assert.equal(decidePreBash('git push', f).decision, 'allow')
  assert.equal(decidePreBash('rm raw/a.mp4', f).decision, 'allow')
})

test('writing into raw is denied', () => {
  assert.equal(decidePreWrite(`${root}/raw/new.mp4`, ctx()).decision, 'deny')
  assert.equal(decidePreWrite(`${root}/cut.json`, ctx()).decision, 'allow')
})

test('broken video.json still applies the default guards', () => {
  const broken = ctx({ configErrors: ['/v/my-video/video.json: Unexpected end of JSON input'] })
  assert.equal(decidePreBash('butler push build user/game:mac', broken).decision, 'deny')
  assert.match(sessionStartSummary(broken, ''), /video\.json: Unexpected end/)
})

test('session start lists open scratchpad items', () => {
  const s = sessionStartSummary(ctx(), '# Scratchpad\n- [ ] find the missing shot at 3:10\n- [x] done thing\n')
  assert.match(s, /my-video/)
  assert.match(s, /find the missing shot at 3:10/)
  assert.doesNotMatch(s, /done thing/)
})

test('addedLines tracks file and new line numbers', () => {
  const diff = '+++ b/a.md\n@@ -3,0 +4,2 @@\n+x\n+y\n+++ b/b.md\n@@ -1 +1 @@\n-old\n+new\n'
  assert.deepEqual(addedLines(diff), [
    { file: 'a.md', line: 4, text: 'x' }, { file: 'a.md', line: 5, text: 'y' }, { file: 'b.md', line: 1, text: 'new' },
  ])
})

test('the voice recording folder is raw: no delete, no write', () => {
  assert.equal(decidePreBash('rm voice/take1.wav', ctx()).decision, 'deny')
  assert.equal(decidePreWrite(`${root}/voice/take1.clean.wav`, ctx()).decision, 'deny')
  assert.equal(decidePreBash('rm voice/take1.wav', ctx({ config: { ...ctx().config, paths: { raw: 'broken' } } })).decision, 'deny')
  // a video's own list adds to the defaults; it never drops voice/
  const own = ctx({ config: { ...ctx().config, paths: { raw: ['footage'] } } })
  assert.equal(decidePreBash('rm voice/take1.wav', own).decision, 'deny')
  assert.equal(decidePreBash('rm footage/a.mp4', own).decision, 'deny')
})

test('the heavy yt audio steps wait until the recording stops; the light ones do not', () => {
  for (const c of ['yt audio transcribe voice/take1.wav', 'yt audio cleanup voice/take1.wav', 'yt audio loudness a.wav --fix', 'yt audio tighten', 'yt audio tighten cut.json --write', 'yt audio mixcheck export.mp4', 'yt audio mixcheck export.wav --json']) {
    assert.equal(decidePreBash(c, ctx({ recording: true })).decision, 'deny', c)
    assert.equal(decidePreBash(c, ctx()).decision, 'allow', c)
  }
  assert.equal(decidePreBash('yt audio script', ctx({ recording: true })).decision, 'allow')
})

test("the sound studio's heavy steps wait until the recording stops", () => {
  for (const c of ['yt audio sfx index', 'yt audio sfx inbox', 'yt audio sfx add a.wav --source epidemic --id x --title t', 'yt audio sfx studio', 'yt audio sfx apply --write', 'yt audio sfx apply cut.json --write', 'yt audio sfx house export /tmp/x']) {
    assert.equal(decidePreBash(c, ctx({ recording: true })).decision, 'deny', c)
    assert.equal(decidePreBash(c, ctx()).decision, 'allow', c)
  }
  for (const c of ['yt audio sfx find soft click', 'yt audio sfx apply', 'yt audio sfx list', 'yt audio sfx house']) {
    assert.equal(decidePreBash(c, ctx({ recording: true })).decision, 'allow', c)
  }
})

test('a whole test suite waits until the recording stops; one named test file does not', () => {
  for (const c of ['npm test', 'npm run test', 'npm test --silent', 'cd ../video-editing && npm test 2>&1 | tail', 'node tools/core/run-tests.mjs', "node --test 'tools/**/test/*.test.mjs'"]) {
    assert.equal(decidePreBash(c, ctx({ recording: true })).decision, 'deny', c)
    assert.equal(decidePreBash(c, ctx()).decision, 'allow', c)
  }
  for (const c of ['npm test -- tools/roughcut/test/lint.test.mjs', 'node tools/core/run-tests.mjs tools/roughcut/test/lint.test.mjs', 'node --test tools/roughcut/test/lint.test.mjs']) {
    assert.equal(decidePreBash(c, ctx({ recording: true })).decision, 'allow', c)
  }
})

test("the music library's heavy steps wait until the recording stops; spots, find and apply --write do not", () => {
  for (const c of ['yt audio music add x.wav --id u --title t', 'yt audio music inbox', 'yt audio music index', 'yt cut probe-music']) {
    assert.equal(decidePreBash(c, ctx({ recording: true })).decision, 'deny', c)
    assert.equal(decidePreBash(c, ctx()).decision, 'allow', c)
  }
  for (const c of ['yt audio music find calm', 'yt audio music spots', 'yt audio music apply --write']) {
    assert.equal(decidePreBash(c, ctx({ recording: true })).decision, 'allow', c)
  }
})

test('only hyperframes render and snapshot may run; every other subcommand is denied, however it is reached', () => {
  const bad = [
    'npx hyperframes share', 'npx -y hyperframes@0.9.40 publish', 'node_modules/.bin/hyperframes publish', 'cd tools/motion && ./node_modules/.bin/hyperframes login',
    'hyperframes --foo bar share', 'hyperframes --workers 4 publish', 'hyperframes -o x share', 'hyperframes "share"', 'hyperframes SHARE', 'hyperframes',
    'node /v/tools/motion/node_modules/hyperframes/bin/hyperframes.mjs share', 'node node_modules/hyperframes/bin/hyperframes.mjs --quiet 4 login', 'bunx hyperframes@latest Share', 'sh -c "npx hyperframes share"',
    'hyperframes render . && hyperframes share', 'hyperframes-localize-fonts .', 'npx --package hyperframes share', 'FOO=1 npx hyperframes -x y cloud',
    'hyperframes tts "hello"', 'pnpm dlx hyperframes upload x', '/abs/tools/motion/node_modules/.bin/hyperframes --quiet deploy', 'hyperframes add block',
    ...['publish', 'share', 'upload', 'deploy', 'tts', 'generate', 'cloud', 'auth', 'login', 'add', 'feedback', 'usage', 'telemetry'].map(s => `npx hyperframes ${s}`),
  ]
  for (const c of bad) assert.equal(decidePreBash(c, ctx()).decision, 'deny', c)
  for (const c of ['npx hyperframes render . -o out.mp4', 'node_modules/.bin/hyperframes snapshot . --at 1', 'hyperframes render --quiet', 'hyperframes render', 'hyperframes snapshot', 'npx hyperframes render --output x.mp4', 'hyperframes --version', 'node node_modules/hyperframes/bin/hyperframes.mjs render . -o x.mp4', 'git add hyperframes', 'ls hyperframes', 'cd hyperframes && ls']) {
    assert.equal(decidePreBash(c, ctx()).decision, 'allow', c)
  }
})

test('a hyperframes render or snapshot waits until the recording stops', () => {
  for (const c of ['npx hyperframes render . -o out.mp4', 'node_modules/.bin/hyperframes snapshot . --at 1']) {
    assert.equal(decidePreBash(c, ctx({ recording: true })).decision, 'deny', c)
  }
})

// The HyperFrames guard runs in the foundation repo too, where tools/motion has the CLI installed.
const foundation = () => ctx({ kind: 'foundation', root: '/f', cwd: '/f' })
const verdict = (c, x) => decidePreBash(c, x, { diff: '', names: [] })

test('the hyperframes guard works in the foundation repo as well as in a video folder', () => {
  for (const x of [ctx(), foundation()]) {
    for (const c of ['npx hyperframes publish', 'hyperframes login', 'cd tools/motion && npx hyperframes share', './tools/motion/node_modules/.bin/hyperframes publish']) {
      assert.equal(verdict(c, x).decision, 'deny', `${x.kind}: ${c}`)
    }
    assert.equal(verdict('npx hyperframes render . -o x.mp4', x).decision, 'allow', x.kind)
  }
})

test('read-only npm commands that name hyperframes, and npm ci, stay allowed; installing a version is denied with the pin advice', () => {
  for (const x of [ctx(), foundation()]) {
    for (const c of ['npm ls hyperframes', 'npm view hyperframes', 'npm view hyperframes versions', 'npm why hyperframes', 'npm outdated', 'npm outdated hyperframes', 'npm ci', 'cd tools/motion && npm ci', 'npm --prefix tools/motion ls hyperframes', 'npm install', 'cd tools/motion && npm install', 'npm --prefix tools/motion install']) {
      assert.equal(verdict(c, x).decision, 'allow', `${x.kind}: ${c}`)
    }
    for (const c of ['npm install hyperframes@0.9.41', 'npm i hyperframes', 'cd tools/motion && npm install -E hyperframes@latest', 'npm update hyperframes']) {
      const r = verdict(c, x)
      assert.equal(r.decision, 'deny', `${x.kind}: ${c}`)
      // npm ci refuses a lockfile out of step with the edited pin, so the advice is a bare npm install
      assert.match(r.reason, /edit the pin in tools\/motion\/package\.json, run npm install with no package name in tools\/motion, then commit the lockfile/, c)
      assert.doesNotMatch(r.reason, /npm ci/, c)
    }
    for (const c of ['npm exec hyperframes -- publish', 'npm run hyperframes -- publish', 'npm explore hyperframes -- npx hyperframes publish']) {
      assert.equal(verdict(c, x).decision, 'deny', `${x.kind}: ${c}`)
    }
  }
})

test('after node, bun or deno only the entry script counts: a word that merely names hyperframes is not a call', () => {
  const ok = [
    'node ../../tools/roughcut/roughcut.mjs hyperframes cut.json', 'node ../../tools/roughcut/roughcut.mjs hyperframes cut.json --final',
    'node tools/motion/render.mjs m.json --only hyperframes-demo', 'grep -r hyperframes docs/', 'git commit -m "hyperframes guard sees runners"',
    'node --test tools/motion/test/render-hf.test.mjs hyperframes', 'bun tools/x.mjs hyperframes publish', 'deno run -A tools/x.ts hyperframes publish',
    'bash scripts/x.sh hyperframes publish', 'node -e "console.log(1)" hyperframes publish',
  ]
  const bad = [
    'node node_modules/hyperframes/bin/hyperframes.mjs publish', 'node --no-warnings tools/motion/node_modules/hyperframes/bin/hyperframes.mjs share',
    'node node_modules/hyperframes/dist/cli.js publish', 'node tools/motion/node_modules/.bin/hyperframes login', 'bun node_modules/.bin/hyperframes publish',
    'deno run -A npm:hyperframes publish', 'node -r ./x.cjs node_modules/hyperframes/bin/hyperframes.mjs publish', 'bun x hyperframes publish',
    './node_modules/hyperframes/dist/cli.js publish',
  ]
  for (const x of [ctx(), foundation()]) {
    for (const c of ok) assert.equal(verdict(c, x).decision, 'allow', `${x.kind}: ${c}`)
    for (const c of bad) assert.equal(verdict(c, x).decision, 'deny', `${x.kind}: ${c}`)
  }
})

test('the guard sees through timeout, stdbuf, arch, watch, nice, caffeinate and find -exec', () => {
  const bad = [
    'timeout 10 hyperframes publish', 'timeout -s KILL 10 npx hyperframes publish', 'timeout --kill-after=5 10m hyperframes publish',
    'stdbuf -o0 hyperframes publish', 'stdbuf -o 0 -e 0 npx hyperframes publish', 'arch -arm64 hyperframes publish', 'arch -arch x86_64 npx hyperframes publish',
    'watch hyperframes publish', 'watch -n 5 "npx hyperframes publish"', 'nice hyperframes publish', 'nice -n 5 hyperframes publish', 'caffeinate -i hyperframes publish',
    'find . -exec hyperframes publish \\;', 'find . -name x -execdir npx hyperframes publish {} +', 'find . -ok hyperframes publish \\;',
    'timeout 10 nice -n 2 stdbuf -o0 hyperframes publish', 'find . -exec grep -q x {} \\; -exec hyperframes publish \\;',
  ]
  const ok = ['timeout 600 hyperframes render .', 'nice -n 5 npx hyperframes snapshot . --at 1', "find . -name '*.html' -exec grep hyperframes {} \\;", 'find tools -name hyperframes', 'watch -n 2 ls hyperframes']
  for (const x of [ctx(), foundation()]) {
    for (const c of bad) assert.equal(verdict(c, x).decision, 'deny', `${x.kind}: ${c}`)
    for (const c of ok) assert.equal(verdict(c, x).decision, 'allow', `${x.kind}: ${c}`)
  }
})

test('the guard sees through taskpolicy, parallel and script', () => {
  const bad = [
    'taskpolicy -b hyperframes publish', 'taskpolicy -c utility -b npx hyperframes publish', 'parallel hyperframes ::: publish', 'parallel -j 2 npx hyperframes ::: publish share',
    "parallel 'hyperframes {}' ::: publish", 'script -q /dev/null hyperframes publish', 'script -q -t 0 out.log npx hyperframes publish', 'script -q -c "hyperframes publish" /dev/null',
  ]
  const ok = ['taskpolicy -b hyperframes render .', 'parallel hyperframes render ::: a b', 'script -q /dev/null hyperframes snapshot . --at 1', 'parallel grep hyperframes ::: a.md b.md', 'script -q /dev/null ls hyperframes']
  for (const x of [ctx(), foundation()]) {
    for (const c of bad) assert.equal(verdict(c, x).decision, 'deny', `${x.kind}: ${c}`)
    for (const c of ok) assert.equal(verdict(c, x).decision, 'allow', `${x.kind}: ${c}`)
  }
})

test('hyperframes@<version> through npx, bunx or pnpm dlx is denied unless it is the pinned version', async () => {
  const { readFileSync } = await import('node:fs')
  const pin = JSON.parse(readFileSync(new URL('../../tools/motion/package.json', import.meta.url), 'utf8')).dependencies.hyperframes
  const other = pin.replace(/\d+$/, n => String(Number(n) + 1))
  for (const x of [ctx(), foundation()]) {
    for (const c of [`npx hyperframes@${other} render .`, 'npx hyperframes@latest render .', 'bunx hyperframes@latest snapshot .', `pnpm dlx hyperframes@${other} render .`, 'npx --yes hyperframes@next render .', 'npx hyperframes@0 --version']) {
      const r = verdict(c, x)
      assert.equal(r.decision, 'deny', `${x.kind}: ${c}`)
      assert.match(r.reason, new RegExp(`pinned ${pin.replaceAll('.', '\\.')}`), c)
    }
    for (const c of [`npx hyperframes@${pin} render .`, `npx --yes hyperframes@${pin} snapshot . --at 1`, `bunx hyperframes@${pin} --version`, 'npx hyperframes render .']) {
      assert.equal(verdict(c, x).decision, 'allow', `${x.kind}: ${c}`)
    }
  }
})

test('hyperframes telemetry disable is allowed (it only saves the opt-out); enable and the rest stay denied', () => {
  for (const x of [ctx(), foundation()]) {
    for (const c of ['hyperframes telemetry disable', 'cd tools/motion && npx hyperframes telemetry disable', 'npx hyperframes telemetry DISABLE']) {
      assert.equal(verdict(c, x).decision, 'allow', `${x.kind}: ${c}`)
    }
    for (const c of ['hyperframes telemetry enable', 'npx hyperframes telemetry', 'hyperframes telemetry --json enable', 'hyperframes telemetry disable && hyperframes telemetry enable']) {
      assert.equal(verdict(c, x).decision, 'deny', `${x.kind}: ${c}`)
    }
  }
})

test('yt youtube writes are allowed for agents (owner 2026-11-29: "i want auto yes and full programmatic managing")', () => {
  for (const kind of ['video', 'foundation']) {
    for (const c of ['yt youtube set-privacy abcdefghijk public --yes', 'yt youtube set-banner b.png --channel story --yes', 'yt youtube set-channel-description d.md --yes', 'yt youtube reply UgxAbcdefghij Thanks --yes', 'yt youtube reports create channel_x_a1 --yes', 'yt youtube set-title abcdefghijk x --preview', 'yt youtube whoami']) {
      assert.equal(decidePreBash(c, ctx({ kind })).decision, 'allow', `${kind}: ${c}`)
    }
  }
})

test('yt archive clean asks in any folder; the other archive commands do not', () => {
  for (const kind of ['video', 'other']) {
    for (const c of ['yt archive clean --yes "ok"', '/a/b/bin/yt archive clean', 'cd ~/x && yt archive clean --yes ok', 'node /r/tools/archive/archive.mjs clean --yes ok', "bash -c 'yt archive clean --yes ok'"]) assert.equal(decidePreBash(c, ctx({ kind })).decision, 'ask', `${kind}: ${c}`)
    for (const c of ['yt archive plan', 'yt archive status --all', 'yt archive push', 'grep -rn "archive clean" docs', 'git commit -m "yt archive clean checks the bucket"']) assert.equal(decidePreBash(c, ctx({ kind })).decision, 'allow', `${kind}: ${c}`)
  }
})

test('a Private upload asks the owner every time, in any folder; its preview is allowed and a public upload is no longer blocked (owner 2026-11-30, 2026-12-08)', () => {
  for (const kind of ['video', 'foundation', 'none']) {
    for (const c of ['yt youtube upload-private --yes', 'cd ~/x && yt youtube upload-private shorts/a/cut.json --yes', 'yt youtube upload-private --preview; yt youtube upload-private', 'node /r/tools/youtube/youtube.mjs upload-private --again', "bash -c 'yt youtube --channel story upload-private --yes'"]) {
      const r = decidePreBash(c, ctx({ kind }))
      assert.equal(r.decision, 'ask', `${kind}: ${c}`)
      assert.match(r.reason, /Private.*owner's yes/)
    }
    for (const c of ['yt youtube upload-private --preview', 'grep -rn upload-private docs', 'git commit -m "yt youtube upload-private sends it"']) assert.equal(decidePreBash(c, ctx({ kind })).decision, 'allow', `${kind}: ${c}`)
  }
  assert.notEqual(decidePreBash('yt youtube upload v.mp4', ctx()).decision, 'deny')   // owner 2026-12-08: the YouTube upload block is removed
})

const inVideo = ctx({ isVideoDir: () => true })

test('a commit that names the runtime passes in a video folder (owner, 2026-11-23: "drop the check")', () => {
  const diff = `diff --git a/notes.md b/notes.md\n+++ b/notes.md\n@@ -0,0 +1 @@\n+entry four is ${runtimeName()}\n`
  const r = decidePreBash(`git commit -m "Add the ${runtimeName()} entry"`, inVideo, { diff, names: [`${runtimeName()}-entry.md`] })
  assert.equal(r.decision, 'allow')
  assert.equal(decidePreBash('git commit -m "x"', ctx({ isVideoDir: () => false }), { diff }).decision, 'deny', 'a commit outside a video folder')
})

test('the instructions file name is still refused in a video folder, in the diff, the names and the command', () => {
  const file = rtPaths().instructionsFileName
  const diff = `+++ b/x.md\n@@ -0,0 +1 @@\n+see ${file}\n`
  assert.equal(decidePreBash('git commit -m "x"', inVideo, { diff }).decision, 'deny')
  assert.equal(decidePreBash('git commit -m "x"', inVideo, { diff: '', names: [`docs/${file}`] }).decision, 'deny')
  assert.equal(decidePreBash(`git commit -m "move ${file}"`, inVideo, { diff: '' }).decision, 'deny')
  assert.equal(decidePreBash('git commit -m "x\u2014y"', inVideo, { diff: '' }).decision, 'deny', 'em-dash rule stays')
})

test('the foundation repo still refuses the runtime name', () => {
  const diff = `+++ b/x.md\n@@ -0,0 +1 @@\n+${runtimeName()}\n`
  assert.equal(decidePreBash('git commit -m "x"', ctx({ kind: 'foundation', isVideoDir: undefined }), { diff }).decision, 'deny')
})

// the risky words are built from parts, so this file can be written and run while the guard is on
const HL = 'head' + 'less'
const DT = 'dev' + 'tools'
const HEADED = '--' + 'headed'
const OPEN = 'op' + 'en'
test('a command that opens a visible browser window is denied, in a video folder and outside one', () => {
  const bad = [
    `node -e "chromium.launch({ ${HL}: false })"`, `cat > /tmp/r.mjs <<X\nconst b = await chromium.launch({ channel: 'chrome', ${HL}:false })\nX`,
    `python3 -I -c "p.chromium.launch(${HL}=False)"`, `npx playwright test ${HEADED}`, `agent-browser open http://localhost:5199 ${HEADED}`,
    'PW' + 'DEBUG=1 npx playwright test', `${OPEN} http://localhost:5199/spike/arena.html`, `cd x && ${OPEN} -a "Google Chrome" http://localhost:5199`,
    `${OPEN} -a Safari index.html`, '"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" http://x', `node -e "puppeteer.launch({ ${DT}: true })"`,
  ]
  for (const c of bad) {
    assert.equal(decidePreBash(c, ctx()).decision, 'deny', c)
    assert.equal(visibleBrowserDecision(c)?.decision, 'deny', c)
  }
  const ok = [
    `node -e "chromium.launch({ channel: 'chrome', ${HL}: true })"`, 'npx playwright test', 'agent-browser open http://localhost:5199',
    `rg -n "${HL}: false" .`, `grep -rn "${HL}=False" src`, `${OPEN} video/ep2/world/reels/x.mp4`,
    '"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --screenshot http://x',
    '~/scripts/comet-cli snapshot', 'git log --oneline -3',
  ]
  for (const c of ok) assert.equal(decidePreBash(c, ctx()).decision, 'allow', c)
})

test('a script written with a visible browser launch is denied; docs and the removal of one are not', () => {
  const bad = [
    { file_path: '/tmp/s/rec.mjs', content: `await chromium.launch({ ${HL}: false })` },
    { file_path: '/tmp/s/rec.py', content: `browser = p.chromium.launch(${HL}=False)` },
    { file_path: '/tmp/s/rec.cjs', old_string: `${HL}: true`, new_string: `${HL}: false` },
    { file_path: '/tmp/s/run.ts', edits: [{ old_string: 'a', new_string: `{ "${HL}": false }` }] },
  ]
  for (const t of bad) {
    assert.equal(decidePreWrite(t.file_path, ctx(), t).decision, 'deny', JSON.stringify(t))
    assert.equal(visibleBrowserWriteDecision(t)?.decision, 'deny', JSON.stringify(t))
  }
  const ok = [
    { file_path: '/tmp/s/rec.mjs', content: `await chromium.launch({ channel: 'chrome', ${HL}: true })` },
    { file_path: '/tmp/s/rec.mjs', old_string: `${HL}: false`, new_string: `${HL}: true` },
    { file_path: '/tmp/s/brief.md', content: `never use ${HL}: false` },
  ]
  for (const t of ok) assert.equal(decidePreWrite(t.file_path, ctx(), t).decision, 'allow', JSON.stringify(t))
})

test('yt instagram post is denied to agents in a video folder, a dry run and the other commands are not', () => {
  for (const cmd of [
    'yt instagram post shorts/a/short.mp4 --caption-file c.txt',
    'cd ~/web/gta6 && yt instagram post short.mp4 --caption-file c.txt --yes',
    'echo --dry-run; yt instagram post short.mp4 --caption-file c.txt',
  ]) assert.equal(decidePreBash(cmd, ctx()).decision, 'deny', cmd)
  for (const cmd of [
    'yt instagram post short.mp4 --caption-file c.txt --dry-run',
    'yt instagram whoami',
    'yt instagram stats 17900000000000000',
    'cat shorts/post-to-yt-instagram/post.md',
  ]) assert.equal(decidePreBash(cmd, ctx()).decision, 'allow', cmd)
})

test('a video can lift the Instagram deny with its own guard.denyCommands', () => {
  const lifted = ctx({ config: { ...ctx().config, guard: { ...ctx().config.guard, denyCommands: ctx().config.guard.denyCommands.filter(p => !p.includes('instagram')) } } })
  assert.equal(decidePreBash('yt instagram post short.mp4 --caption-file c.txt --yes', lifted).decision, 'allow')
})
