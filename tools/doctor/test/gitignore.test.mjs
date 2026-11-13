// Older video folders miss lines added to the template gitignore later (hook/outliers/outliers.json
// and .md, 2026-11-13), so scraped research there fails the outward text check. yt doctor names the
// missing lines and --fix-gitignore appends them, never touching what is already there.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'
import { appendGitignore, checkGitignore, missingGitignoreLines } from '../lib/checks.mjs'

const TEMPLATE = '# raw footage\nraw/\ncasts/\n\nhook/outliers/outliers.json\nhook/outliers/outliers.md\n'

test('missing template lines are found; comments, blanks, spacing and a leading slash do not count', () => {
  assert.deepEqual(missingGitignoreLines(TEMPLATE, 'raw/\ncasts/\n'), ['hook/outliers/outliers.json', 'hook/outliers/outliers.md'])
  assert.deepEqual(missingGitignoreLines(TEMPLATE, '/raw/\n  casts/  \nhook/outliers/outliers.json\nhook/outliers/outliers.md\n'), [])
  assert.deepEqual(missingGitignoreLines(TEMPLATE, null), ['raw/', 'casts/', 'hook/outliers/outliers.json', 'hook/outliers/outliers.md'])
})

test('a line the owner negates (!line) is the owner\'s choice: not missing, never appended', () => {
  const own = 'raw/\ncasts/\n!hook/outliers/outliers.md\n!/hook/outliers/outliers.json\n'
  assert.deepEqual(missingGitignoreLines(TEMPLATE, own), [])
  assert.equal(checkGitignore(TEMPLATE, own).level, 'ok')
  assert.deepEqual(appendGitignore(TEMPLATE, own), { text: own, added: [] })
})

test('the check names each missing line and the fix', () => {
  const c = checkGitignore(TEMPLATE, 'raw/\ncasts/\n')
  assert.equal(c.name, 'video gitignore')
  assert.equal(c.level, 'warn')
  assert.match(c.detail, /missing 2 template lines: hook\/outliers\/outliers\.json, hook\/outliers\/outliers\.md/)
  assert.match(c.fix, /yt doctor --fix-gitignore/)
  assert.equal(checkGitignore(TEMPLATE, TEMPLATE).level, 'ok')
  assert.match(checkGitignore(TEMPLATE, null).detail, /no \.gitignore/)
})

test('appending adds only the missing lines at the end and keeps everything else as it was', () => {
  const own = '# mine\nbuild/\nraw/\n!keep.md'
  const { text, added } = appendGitignore(TEMPLATE, own)
  assert.deepEqual(added, ['casts/', 'hook/outliers/outliers.json', 'hook/outliers/outliers.md'])
  assert.ok(text.startsWith(`${own}\n`), 'the old text is kept as it was, in its order')
  assert.equal(text, `${own}\n# added by yt doctor --fix-gitignore from the template\ncasts/\nhook/outliers/outliers.json\nhook/outliers/outliers.md\n`)
  assert.deepEqual(appendGitignore(TEMPLATE, text), { text, added: [] })
  assert.equal(appendGitignore(TEMPLATE, null).text, '# added by yt doctor --fix-gitignore from the template\nraw/\ncasts/\nhook/outliers/outliers.json\nhook/outliers/outliers.md\n')
})

test('yt doctor --fix-gitignore appends the missing template lines in a video folder and prints them', () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'yt-gitignore-')))
  try {
    writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { output: join(dir, 'out') } }))
    writeFileSync(join(dir, '.gitignore'), 'raw/\ncasts/\nmine/\n')
    const run = () => spawnSync(process.execPath, [join(FOUNDATION_ROOT, 'tools', 'doctor', 'doctor.mjs'), '--fix-gitignore'], { cwd: dir, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' }, timeout: 60000 })
    const r = run()
    assert.equal(r.status, 0, r.stderr)
    assert.match(r.stdout, /^added to .*\.gitignore:\n/)
    assert.match(r.stdout, /\n {2}hook\/outliers\/outliers\.json\n {2}hook\/outliers\/outliers\.md\n/)
    assert.doesNotMatch(r.stdout, /\n {2}(raw|casts)\/\n/, 'lines already there are not added again')
    const text = readFileSync(join(dir, '.gitignore'), 'utf8')
    assert.ok(text.startsWith('raw/\ncasts/\nmine/\n'))
    const template = readFileSync(join(FOUNDATION_ROOT, 'templates', 'project', 'gitignore'), 'utf8')
    assert.deepEqual(missingGitignoreLines(template, text), [])
    const again = run()
    assert.equal(again.status, 0)
    assert.match(again.stdout, /nothing to add/)
    assert.equal(readFileSync(join(dir, '.gitignore'), 'utf8'), text)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('yt doctor --fix-gitignore outside a video folder says so and changes nothing', () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'yt-gitignore-none-')))
  try {
    const r = spawnSync(process.execPath, [join(FOUNDATION_ROOT, 'tools', 'doctor', 'doctor.mjs'), '--fix-gitignore'], { cwd: dir, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' }, timeout: 60000 })
    assert.equal(r.status, 1)
    assert.match(r.stdout + r.stderr, /not inside a video folder/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
