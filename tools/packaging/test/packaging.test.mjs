// yt packaging in a video folder: check reads packaging/upload.json, its description and thumbnail, writes a
// 320x180 preview of the thumbnail for the phone check and exits 1 on any problem; chapters prints the lines
// and writes them into upload.json only with --write. Nothing is uploaded.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { loadConfig } from '../../core/lib/project.mjs'
import { cutStampOf } from '../../roughcut/lib/stamp.mjs'
import { exportCheckFile, writeRecord } from '../../export/lib/records.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const yt = join(here, '..', '..', 'yt', 'yt.mjs')
const ffmpegOk = spawnSync('ffmpeg', ['-version']).status === 0
const fakeOcr = join(here, '..', '..', 'roughcut', 'test', 'fixtures', 'fake-ocr.mjs')

function folder({ size = '1280x720', ocrText = 'ONE PAGE', synthetic, exportCheck = 'fresh' } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'yt-pack-'))
  const root = join(dir, 'video')
  mkdirSync(join(root, 'packaging'), { recursive: true })
  const words = join(dir, 'private-words.txt')
  writeFileSync(words, 'wonderland\n')
  // an old disclosure block in video.json still loads under the strict config check; nothing uses it
  writeFileSync(join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { outputBase: join(dir, 'Movies') }, disclosure: { spoken: 'AI agents did the building.', description: 'Made with AI agents.' }, packaging: { privacyWordsFile: words } }))
  const beats = [
    { scene: 'S01 Hook', label: 'Open', placeholder: 12, voice: 'It counts down.' },
    { scene: 'S02 Build', label: 'Spec', placeholder: 18, voice: 'The spec was one page.', ...(synthetic ? { synthetic } : {}) },
    { scene: 'S03 End', label: 'Runs', placeholder: 30, voice: 'Now it rings.' },
  ]
  writeFileSync(join(root, 'cut.json'), JSON.stringify({ name: 'P', fps: 30, media: {}, beats }))
  writeFileSync(join(root, 'packaging', 'description.md'), `A timer from a one-page spec.\n\n0:00 Hook\n0:12 Build\n0:30 End\n`)
  writeFileSync(join(root, 'packaging', 'upload.json'), JSON.stringify({ title: 'A timer from a one-page spec', description: 'description.md', thumbnail: 'thumbnail.png', thumbnailText: 'ONE PAGE', chapters: [], pinned: 'Which key would you add?', synthetic: { answer: 'no', why: 'All real footage.' } }, null, 2))
  if (ffmpegOk) assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=c=0x101020:s=${size}:d=1`, '-frames:v', '1', join(root, 'packaging', 'thumbnail.png')]).status, 0)
  const run = (...a) => spawnSync(process.execPath, [yt, 'packaging', ...a], { cwd: root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '', YT_OCR_BIN: fakeOcr, FAKE_OCR_TEXT: ocrText } })
  // the export check's record: a passing check of an export in <output>/export/ for this cut (exportCheck 'fresh')
  const config = loadConfig(root).config
  const exportFile = join(dir, 'Movies', 'v', 'export', 'ep.mov')
  const recordCheck = ({ pass = true, cutHash = cutStampOf({ raw: JSON.parse(readFileSync(join(root, 'cut.json'), 'utf8')), file: join(root, 'cut.json'), root }) } = {}) => {
    mkdirSync(dirname(exportFile), { recursive: true })
    if (!existsSync(exportFile)) writeFileSync(exportFile, 'export')
    const st = statSync(exportFile)
    writeRecord(exportCheckFile(config), { file: exportFile, size: st.size, mtimeMs: st.mtimeMs, cutHash, timelineName: 'P 2026-11-15 10:00', pass, warnings: 0, checkedAt: '2026-11-15T10:00:00.000Z', checks: [] })
  }
  if (exportCheck === 'fresh') recordCheck()
  return { dir, root, run, out: join(dir, 'Movies', 'v'), recordCheck, exportFile }
}

test('yt packaging chapters prints the lines and writes them only with --write', () => {
  const f = folder()
  let r = f.run('chapters')
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /0:00 Hook\n0:12 Build\n0:30 End/)
  assert.deepEqual(JSON.parse(readFileSync(join(f.root, 'packaging', 'upload.json'), 'utf8')).chapters, [])
  r = f.run('chapters', '--write')
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(JSON.parse(readFileSync(join(f.root, 'packaging', 'upload.json'), 'utf8')).chapters, ['0:00 Hook', '0:12 Build', '0:30 End'])
  assert.match(r.stdout, /undo: git checkout packaging\/upload\.json/)
})

test('yt packaging check passes a clean set and writes the phone-size thumbnail', { skip: !ffmpegOk && 'no ffmpeg' }, () => {
  const f = folder()
  assert.equal(f.run('chapters', '--write').status, 0)
  const r = f.run('check')
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /passed/)
  const small = join(f.out, 'packaging', 'thumbnail-320x180.png')
  assert.ok(existsSync(small))
  const p = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0:s=x', small], { encoding: 'utf8' })
  assert.equal(p.stdout.trim(), '320x180')
})

test('yt packaging check fails and names each problem', { skip: !ffmpegOk && 'no ffmpeg' }, () => {
  const f = folder({ size: '1920x1080' })
  const u = JSON.parse(readFileSync(join(f.root, 'packaging', 'upload.json'), 'utf8'))
  writeFileSync(join(f.root, 'packaging', 'upload.json'), JSON.stringify({ ...u, pinned: 'Ever been to Wonderland?' }))
  const r = f.run('check')
  assert.equal(r.status, 1)
  assert.match(r.stdout, /thumbnail: 1920x1080; the platform wants 1280x720/)
  assert.match(r.stdout, /pinned: a private word/)
  assert.match(r.stdout, /chapters: 0 chapters/)
})

test('yt packaging check without upload.json says where the template is', () => {
  const f = folder()
  spawnSync('rm', [join(f.root, 'packaging', 'upload.json')])
  const r = f.run('check')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /no packaging\/upload\.json/)
  assert.match(r.stderr, /templates\/project\/packaging\/upload\.json/)
})

test('yt packaging check reads the text off the thumbnail: a vendor word only in the image fails', { skip: !ffmpegOk && 'no ffmpeg' }, () => {
  const f = folder({ ocrText: 'ONE PAGE GEMINI' })
  assert.equal(f.run('chapters', '--write').status, 0)
  const r = f.run('check')
  assert.equal(r.status, 1, r.stdout + r.stderr)
  assert.match(r.stdout, /thumbnail image: names an AI model or vendor \(Gemini\)/)
  assert.match(r.stdout, /thumbnail image: words on the image that thumbnailText does not list \(gemini\)/)
})

test('yt packaging check prints a warning for a beat marked synthetic, fails on the answer "no" and passes on "yes"', { skip: !ffmpegOk && 'no ffmpeg' }, () => {
  const f = folder({ synthetic: 'cloned voice on this line' })
  assert.equal(f.run('chapters', '--write').status, 0)
  // the upload answer "no" with a marked beat fails
  const no = f.run('check')
  assert.equal(no.status, 1, no.stdout + no.stderr)
  assert.match(no.stdout, /upload\.json: synthetic\.answer is "no", but the cut marks realistic AI media: beat 2 "Spec"/)
  const file = join(f.root, 'packaging', 'upload.json')
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), synthetic: { answer: 'yes', why: 'One line in the cloned voice.' } }))
  const r = f.run('check')
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /warning: tick 'Altered or synthetic content' in YouTube Studio at upload: beat 2 "Spec" at 0:12\.0 \(cloned voice on this line\)/)
  assert.match(r.stdout, /passed/)
  // no beat marked: no warning
  const clean = folder()
  assert.equal(clean.run('chapters', '--write').status, 0)
  assert.doesNotMatch(clean.run('check').stdout, /warning:/)
})

test('yt packaging check needs a fresh passing export check: none, a failing one and one for an older cut are errors', { skip: !ffmpegOk && 'no ffmpeg' }, () => {
  const none = folder({ exportCheck: 'none' })
  assert.equal(none.run('chapters', '--write').status, 0)
  let r = none.run('check')
  assert.equal(r.status, 1, r.stdout + r.stderr)
  assert.match(r.stdout, /export: no export check on record; .*run yt export check/)
  none.recordCheck({ pass: false })
  r = none.run('check')
  assert.equal(r.status, 1)
  assert.match(r.stdout, /export: the last export check failed .*ep\.mov.*yt export check/)
  none.recordCheck({ cutHash: 'an-older-cut' })
  r = none.run('check')
  assert.equal(r.status, 1)
  assert.match(r.stdout, /export: the export was checked for an older cut/)
  none.recordCheck()
  r = none.run('check')
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.doesNotMatch(r.stdout, /export:/)
})
