// yt voice measure and yt voice style through the yt voice entry, end to end.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const VOICE = fileURLToPath(new URL('../voice.mjs', import.meta.url))
const VTT = (words) => `WEBVTT\n\n00:00:00.000 --> 00:00:06.000\n${words}\n`

function setup() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-measure-cli-')))
  const caps = path.join(dir, 'caps')
  fs.mkdirSync(caps)
  fs.writeFileSync(path.join(caps, 'Alpha.aaaaaaaaaaa.en-orig.vtt'), VTT('I made a game. It was kind of bad. So I fixed it, and then it worked.'))
  fs.writeFileSync(path.join(caps, 'Beta.bbbbbbbbbbb.en.vtt'), VTT('This is the game. It was kind of fine, I think.'))
  fs.writeFileSync(path.join(dir, 'talk.md'), '# Talk\n\nThis is the base. It was kind of fine.\n')
  const run = (...args) => {
    const r = spawnSync(process.execPath, [VOICE, ...args], { cwd: dir, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
    return { code: r.status, out: r.stdout, err: r.stderr }
  }
  return { dir, caps, run }
}

test('measure text, pace and lexicon run from yt voice', () => {
  const s = setup()
  assert.equal(s.run('measure', 'text', 'caps/Alpha.aaaaaaaaaaa.en-orig.vtt').out.trim(), 'I made a game. It was kind of bad. So I fixed it, and then it worked.')
  const p = s.run('measure', 'pace', 'caps', '--range', '150-170')
  assert.equal(p.code, 0, p.err)
  assert.match(p.out, /Alpha +1 videos +170 wpm/)
  assert.match(p.out, /inside 150-170: Alpha/)
  const l = s.run('measure', 'lexicon', 'caps', '--talk', 'talk.md', '--json', '--out', 'out/lex.json')
  assert.equal(l.code, 0, l.err)
  const j = JSON.parse(fs.readFileSync(path.join(s.dir, 'out', 'lex.json'), 'utf8'))
  assert.equal(j.field.channels, 2)
  assert.equal(j.talk.words, 9)
  assert.ok(j.ngrams['2'].some((g) => g.gram === 'kind of'))
})

test('measure refuses no captions and a wrong word, with usage', () => {
  const s = setup()
  fs.mkdirSync(path.join(s.dir, 'empty'))
  assert.match(s.run('measure', 'pace', 'empty').err, /no caption files/)
  const r = s.run('measure', 'nope')
  assert.equal(r.code, 2)
  assert.match(r.err, /usage: yt voice measure text/)
})

test('style list runs from yt voice and shows the repo styles', () => {
  const r = setup().run('style', 'list')
  assert.equal(r.code, 0, r.err)
  assert.match(r.out, /agent-devlog {2}Agent Devlog {2}up to 138 wpm/)
  assert.match(r.out, /building-games {2}.*150-170 wpm/)
})

test('measure phrases counts a candidate list over the captions', () => {
  const s = setup()
  fs.writeFileSync(path.join(s.dir, 'cands.txt'), 'kind of\n\n# a comment\nI fixed it\n')
  const r = s.run('measure', 'phrases', 'caps', '--list', 'cands.txt', '--json')
  assert.equal(r.code, 0, r.err)
  assert.deepEqual(JSON.parse(r.out).map((p) => [p.phrase, p.channels]), [['kind of', 2], ['I fixed it', 1]])
  assert.match(s.run('measure', 'phrases', 'caps').err, /--list/)
})

test('measure passages writes the passage bank with the owner sample, and refuses no --out', () => {
  const s = setup()
  const long = Array.from({ length: 12 }, (_, i) => `00:00:${String(i * 5).padStart(2, '0')}.000 --> 00:00:${String(i * 5 + 5).padStart(2, '0')}.000\nso i made the thing number ${i} and it was kind of fine you know and then i looked at it again`).join('\n\n')
  fs.writeFileSync(path.join(s.caps, 'Alpha.aaaaaaaaaaa.en-orig.vtt'), `WEBVTT\n\n${long}\n`)
  fs.writeFileSync(path.join(s.dir, 'voice.md'), '# V\n\n## The model\n\n"Honestly, I built a city."\n')
  assert.match(s.run('measure', 'passages', 'caps').err, /needs --out/)
  const r = s.run('measure', 'passages', 'caps', '--n', '3', '--owner', 'voice.md', '--out', 'out/passages.json')
  assert.equal(r.code, 0, r.err)
  assert.match(r.out, /wrote .*passages\.json: \d passages/)
  const j = JSON.parse(fs.readFileSync(path.join(s.dir, 'out', 'passages.json'), 'utf8'))
  assert.equal(j.version, 1)
  assert.ok(j.passages.some((p) => p.owner && /built a city/.test(p.text)))
  assert.match(s.run('measure', 'passages', 'caps', '--out', 'x.json', '--owner', 'talk.md').err, /no "## The model" sample/)
})
