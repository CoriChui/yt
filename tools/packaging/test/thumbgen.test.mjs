// yt packaging thumbgen, compose and feed, in a copy of the sample, with a fake codex and a fake yt-dlp on PATH: no
// network, no image tool.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'

import { sampleCopy } from '../../hook/test/helpers.mjs'
import { codexArgs, defaultPrompt } from '../lib/thumbgen.mjs'
import { feedPage, itemsOf, mergeFeeds } from '../lib/feed.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const yt = join(here, '..', '..', 'yt', 'yt.mjs')

/** A folder of fake binaries put first on PATH. */
function fakeBin(dir, name, script) {
  const bin = join(dir, '.fakebin')
  mkdirSync(bin, { recursive: true })
  writeFileSync(join(bin, name), script)
  chmodSync(join(bin, name), 0o755)
  return bin
}
const run = (dir, args, env = {}) => spawnSync(process.execPath, [yt, 'packaging', ...args], { cwd: dir, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '', ...env } })

/** A plain PNG of w x h in one colour, by ffmpeg. */
function png(file, w, h, colour = 'red') {
  mkdirSync(dirname(file), { recursive: true })
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=c=${colour}:s=${w}x${h}`, '-frames:v', '1', file], { encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  return file
}
const size = (file) => spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0:s=x', file], { encoding: 'utf8' }).stdout.trim()

// the fake codex: records its argv and stdin, then writes the image the brief asks for, like the real one
const FAKE_CODEX = `#!/bin/sh
dir=""
prev=""
for a in "$@"; do
  if [ "$prev" = "-C" ]; then dir="$a"; fi
  prev="$a"
done
printf '%s\\n' "$@" > "$dir/argv.txt"
cat > "$dir/stdin.txt"
if [ -n "$FAKE_CODEX_FAIL" ]; then echo "No prompt provided via stdin" >&2; exit 1; fi
cp "$dir/refs/ref1-frame.png" "$dir/v-a.png"
echo "fake codex wrote v-a.png"
`

test('the codex call: the prompt on stdin with a trailing "-", the model, the effort, the sandbox and every reference', () => {
  const args = codexArgs({ dir: '/v/p', refs: ['/v/p/refs/ref1.png', '/v/p/refs/ref2.png'] })
  assert.deepEqual(args, ['exec', '-m', 'gpt-6.1-sol', '-c', 'model_reasoning_effort=high', '--sandbox', 'workspace-write', '--skip-git-repo-check', '-C', '/v/p', '-i', '/v/p/refs/ref1.png', '-i', '/v/p/refs/ref2.png', '-'])
  const p = defaultPrompt({ brief: '/v/p/brief.md', refs: ['/v/p/refs/ref1.png'], dir: '/v/p' })
  assert.match(p, /Read brief\.md in this folder in full and follow it exactly/)
  assert.match(p, /If it names a guide or another file to read, read that in full too/)
  assert.match(p, /1\. refs\/ref1\.png/)
})

test('thumbgen shrinks a 4K reference to 1280, runs codex with the prompt on stdin and logs it; a fix round keeps the round before', (t) => {
  const dir = sampleCopy()
  const out = join(dir, 'packaging', 'codex')
  writeFileSync(join(dir, 'brief.md'), '# Thumbnail brief\n')
  png(join(dir, 'frame.png'), 3840, 2160)
  const bin = fakeBin(dir, 'codex', FAKE_CODEX)
  const env = { PATH: `${bin}:${process.env.PATH}` }
  const r = run(dir, ['thumbgen', 'brief.md', '--ref', 'frame.png', '--out', out], env)
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.equal(size(join(out, 'refs', 'ref1-frame.png')), '1280x720')
  const argv = readFileSync(join(out, 'argv.txt'), 'utf8').trim().split('\n')
  assert.equal(argv.at(-1), '-', 'the trailing - makes codex read the prompt from stdin')
  assert.deepEqual(argv.slice(0, 5), ['exec', '-m', 'gpt-6.1-sol', '-c', 'model_reasoning_effort=high'])
  assert.ok(argv.includes('--skip-git-repo-check') && argv.includes(join(out, 'refs', 'ref1-frame.png')))
  assert.match(readFileSync(join(out, 'stdin.txt'), 'utf8'), /Read brief\.md in this folder in full/)
  assert.ok(existsSync(join(out, 'brief.md')), 'the brief is copied next to the outputs')
  assert.match(readFileSync(join(out, 'run.log'), 'utf8'), /fake codex wrote v-a\.png/)
  assert.match(r.stdout, /ChatGPT weekly limit/)
  assert.match(r.stdout, /image: .*v-a\.png/)
  // the fix round: the images and the log of round 1 go to rounds/round-1 first
  writeFileSync(join(out, 'notes.md'), 'round 1 notes')
  const again = run(dir, ['thumbgen', 'brief.md', '--ref', 'frame.png', '--out', out], env)
  assert.equal(again.status, 0, again.stdout + again.stderr)
  assert.deepEqual(readdirSync(join(out, 'rounds', 'round-1')).sort(), ['notes.md', 'run.log', 'v-a.png'])
  assert.match(again.stdout, /kept the round before in rounds\/round-1/)
})

test('thumbgen: a codex that fails exits 1 and names the log; --dry-run runs nothing', (t) => {
  const dir = sampleCopy()
  writeFileSync(join(dir, 'brief.md'), '# b\n')
  png(join(dir, 'frame.png'), 640, 360)
  const bin = fakeBin(dir, 'codex', FAKE_CODEX)
  const r = run(dir, ['thumbgen', 'brief.md', '--ref', 'frame.png'], { PATH: `${bin}:${process.env.PATH}`, FAKE_CODEX_FAIL: '1' })
  assert.equal(r.status, 1)
  assert.match(r.stderr, /codex exited 1; see .*run\.log/)
  const dry = run(dir, ['thumbgen', 'brief.md', '--ref', 'frame.png', '--out', join(dir, 'dry'), '--dry-run'], { PATH: '/nonexistent' })
  assert.equal(dry.status, 0, dry.stderr)
  assert.match(dry.stdout, /codex exec -m gpt-6\.1-sol .* -i .*ref1-frame\.png -$/m)
  assert.ok(!existsSync(join(dir, 'dry', 'refs')), 'a dry run writes no references')
  assert.equal(run(dir, ['thumbgen'], {}).status, 1)
  assert.match(run(dir, ['thumbgen', 'nope.md'], {}).stderr, /templates\/thumbnail-brief\.md/)
})

/** The colour of one pixel, by python. */
const pixel = (file, x, y) => JSON.parse(spawnSync('python3', ['-I', '-c', `import json,sys; from PIL import Image; print(json.dumps(Image.open(sys.argv[1]).convert('RGB').getpixel((${x},${y}))))`, file], { encoding: 'utf8' }).stdout)

test('compose: the logo is cut out of its white background and cropped, and mirrored badges get a ring, an edge and the mark', (t) => {
  const dir = sampleCopy()
  const p = join(dir, 'packaging', 'compose')
  png(join(p, 'base.png'), 1280, 720, 'green')
  // a logo: a blue bar on white, with a second line to crop away below it
  spawnSync('python3', ['-I', '-c', `from PIL import Image, ImageDraw
im = Image.new('RGB', (400, 200), 'white'); d = ImageDraw.Draw(im)
d.rectangle((50, 20, 350, 80), fill=(0, 0, 255)); d.rectangle((50, 130, 350, 180), fill=(255, 0, 0))
im.save('${join(p, 'logo.png')}')
m = Image.new('RGBA', (100, 100), (0, 0, 0, 0)); ImageDraw.Draw(m).ellipse((10, 10, 90, 90), fill=(0, 0, 0, 255)); m.save('${join(p, 'mark.png')}')`])
  writeFileSync(join(p, 'spec.json'), JSON.stringify({
    base: 'base.png', out: 'final.png', badge: 170,
    logo: { file: 'logo.png', crop: [0, 0, 400, 100], width: 600, at: 'top', shadow: false },
    marks: [{ file: 'mark.png', colour: '#ffffff', disc: '#0c0c0c', ring: '#22d3ee', at: [260, 420] }, { file: 'mark.png', disc: '#f5f0e6', ring: '#ffc928', mirror: 0 }],
  }))
  const r = run(dir, ['compose', join(p, 'spec.json')])
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /mark 2: centre 1020,420, 170 px/)
  assert.match(r.stdout, /logo: 600x12\d at 340,8/)
  const out = join(p, 'final.png')
  assert.equal(size(out), '1280x720')
  // the logo's own pixels, and no white box around it: cut out, it is trimmed to the bar (600 wide, not 400 x 1.5 with a
  // white frame), and just beside it is the base's green
  assert.deepEqual(pixel(out, 640, 60), [0, 0, 255])
  const beside = pixel(out, 335, 60)
  assert.ok(beside[1] > 100 && beside[0] < 60 && beside[2] < 60, `the white was cut out: ${beside}`)
  // the red second line was cropped away
  assert.ok(pixel(out, 640, 140)[0] < 60, 'no red line under the logo')
  // badge: the white mark on the dark disc at the left centre, the side-colour ring, a black edge, mirrored on the right
  assert.deepEqual(pixel(out, 260, 420), [255, 255, 255])
  const ring = pixel(out, 260 - 85 + 6, 420)
  assert.ok(ring[2] > 180 && ring[1] > 150 && ring[0] < 120, `cyan ring ${ring}`)
  assert.ok(pixel(out, 1020, 420).every((v) => v < 40), 'the black mark on the cream disc, mirrored')
  const cream = pixel(out, 1020 + 40, 420)
  assert.ok(cream.every((v) => v > 200), `the cream disc ${cream}`)
})

test('compose: a spec that places nothing, or names a missing file, exits 1', (t) => {
  const dir = sampleCopy()
  png(join(dir, 'b.png'), 64, 36)
  writeFileSync(join(dir, 's.json'), JSON.stringify({ base: 'b.png' }))
  assert.match(run(dir, ['compose', 's.json']).stderr, /places nothing/)
  writeFileSync(join(dir, 's.json'), JSON.stringify({ base: 'b.png', logo: { file: 'gone.png' } }))
  assert.match(run(dir, ['compose', 's.json']).stderr, /not there: .*gone\.png/)
})

const SEARCH = (prefix, n) => ({ entries: Array.from({ length: n }, (_, k) => ({ id: `${prefix}${String(k).padStart(8, '0')}`, title: `${prefix} video ${k} <b>`, channel: 'c', view_count: 1000 * (k + 1), duration: 60 * k, thumbnails: [{ url: `https://i.ytimg.com/vi/x${k}/hq720.jpg` }] })) })

test('the feed items: one per video, the first query wins, odd entries left out', () => {
  const a = itemsOf(SEARCH('aaaa', 3), 'Red Alert 2')
  const b = itemsOf({ entries: [...SEARCH('aaaa', 1).entries, { id: 'bad id!', title: 'x' }, null, ...SEARCH('bbbb', 2).entries] }, 'ai vs ai')
  assert.deepEqual(a.map((v) => v.query), ['red-alert-2', 'red-alert-2', 'red-alert-2'])
  assert.equal(a[0].thumb, 'https://i.ytimg.com/vi/x0/hq720.jpg')
  assert.deepEqual(mergeFeeds([a, b]).map((v) => v.id), ['aaaa00000000', 'aaaa00000001', 'aaaa00000002', 'bbbb00000000', 'bbbb00000001'])
  const page = feedPage({ feed: a, versions: [{ name: 'v-a', src: '../v-a.png' }], ours: { title: 'Ours', channel: 'me', duration: 900 } })
  assert.ok(!/<b>/.test(page), 'titles never become markup')
  assert.match(page, /const DATA = \{"feed":\[/)
  assert.match(page, /@media \(max-width: 700px\)/, 'the phone feed')
  assert.match(page, /@media \(min-width: 701px\)/, 'the desktop browse grid')
  assert.doesNotMatch(page, /data-l=|Layout:/, 'no layout buttons')
  assert.match(page, /id="ver"/)
  assert.match(page, /id="shuffle"/)
  assert.match(page, /id="reveal"/)
  assert.match(page, /' mine'/, 'our card is inserted')
  assert.match(page, /"ours":\{"title":"Ours"/)
  assert.doesNotMatch(page, /<script src=/, 'everything inline, so it opens from file://')
})

test('yt packaging feed: searches with yt-dlp, saves the thumbnails and writes one page with our versions', (t) => {
  const dir = sampleCopy()
  const fixtures = join(dir, 'fx')
  mkdirSync(fixtures, { recursive: true })
  writeFileSync(join(fixtures, 'one.json'), JSON.stringify(SEARCH('aaaa', 4)))
  for (let k = 0; k < 4; k++) png(join(fixtures, 'thumbs', `aaaa${String(k).padStart(8, '0')}.jpg`), 32, 18, 'blue')
  const bin = fakeBin(dir, 'yt-dlp', `#!/bin/sh\necho "$@" >> "${join(fixtures, 'calls.txt')}"\ncat "${join(fixtures, 'one.json')}"\n`)
  png(join(dir, 'packaging', 'v-a.png'), 64, 36)
  const env = { PATH: `${bin}:${process.env.PATH}`, YT_FEED_THUMBS: join(fixtures, 'thumbs') }
  const r = run(dir, ['feed', '--queries', 'red alert 2, ai vs ai', '--versions', join(dir, 'packaging', 'v-a.png')], env)
  assert.equal(r.status, 0, r.stdout + r.stderr)
  const calls = readFileSync(join(fixtures, 'calls.txt'), 'utf8').trim().split('\n')
  assert.deepEqual(calls, ['--flat-playlist -J --no-warnings ytsearch20:red alert 2', '--flat-playlist -J --no-warnings ytsearch20:ai vs ai'])
  const out = join(dir, 'packaging', 'feed')
  assert.equal(JSON.parse(readFileSync(join(out, 'feed.json'), 'utf8')).length, 4, 'the same videos in both searches count once')
  assert.ok(existsSync(join(out, 'q-red-alert-2.json')) && existsSync(join(out, 'thumbs', 'aaaa00000003.jpg')))
  const page = readFileSync(join(out, 'feed.html'), 'utf8')
  assert.match(page, /"src":"\.\.\/v-a\.png"/)
  assert.match(r.stdout, /4 videos, 1 of ours/)
  // again from the saved feed, with no network and no yt-dlp
  const again = run(dir, ['feed', '--from', join(out, 'feed.json'), '--versions', join(dir, 'packaging', 'v-a.png')], { PATH: '/usr/bin:/bin' })
  assert.equal(again.status, 0, again.stdout + again.stderr)
  assert.match(run(dir, ['feed'], env).stderr, /--queries "a,b" names the searches/)
})
