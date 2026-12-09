// yt voice judge pack and score, yt voice bank --passages and yt voice style check, end to end in a temp video folder.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const VOICE = fileURLToPath(new URL('../voice.mjs', import.meta.url))
// letters only: the normalizer turns digits into words
const w = (n, tag) => Array.from({ length: n }, (_, i) => `${tag}${'abcdefghij'[i % 10]}${'klmnopqrst'[Math.floor(i / 10) % 10]}`).join(' ')

function folder({ passages = true, beats = 16 } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-judge-')))
  const root = path.join(dir, 'video')
  fs.mkdirSync(root)
  const put = (f, x) => fs.writeFileSync(path.join(root, f), JSON.stringify(x))
  const labels = Array.from({ length: beats }, (_, i) => `b${i + 1}`)
  put('video.json', { slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { outputBase: path.join(dir, 'Movies') }, voice: { mode: 'lines', style: 'building-games' } })
  put('cut.json', { name: 'T', fps: 60, width: 1920, height: 1080, beats: labels.map((label) => ({ scene: 'S01', label, placeholder: 20 })) })
  put('voice-facts.json', Object.fromEntries(labels.map((l) => [l, [{ id: 'f1', text: 'it broke', source: 'log' }]])))
  put('voice-draft.json', { version: 1, bankRead: [], beats: labels.map((label, i) => ({ label, suggest: `${i + 1}a`, versions: ['a', 'b'].map((x) => ({ id: `${i + 1}${x}`, text: `Line ${i + 1}${x}, ${w(18, `oo${'abcdefghijklmnop'[i]}${x}`)}.`, template: 't', bank: 'b001', facts: ['f1'] })) })) })
  if (passages) {
    const list = [
      ...Array.from({ length: 10 }, (_, i) => ({ id: `p${String(i + 1).padStart(3, '0')}`, situation: ['setup', 'failure', 'turn', 'build'][i % 4], channel: 'A', t: '1:00', sec: 30, words: 80, text: `Real talk, ${w(80, `ff${'abcdefghij'[i]}`)}.`, ...(i % 2 ? { holdout: true } : {}) })),
      { id: 'p011', situation: 'setup', channel: 'owner', sec: 20, words: 30, text: `Honestly I tried it ${w(28, 'ownn')}`, owner: true },
    ]
    const d = path.join(dir, 'Movies', 'voice-styles', 'building-games')
    fs.mkdirSync(d, { recursive: true })
    fs.writeFileSync(path.join(d, 'passages.json'), JSON.stringify({ version: 1, passages: list }))
  }
  const run = (...args) => {
    const r = spawnSync(process.execPath, [VOICE, ...args], { cwd: root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
    return { code: r.status, out: r.stdout, err: r.stderr }
  }
  return { dir, root, put, run }
}
const judgeDir = (f) => path.join(f.root, 'voice', 'judge')
const packets = (f) => fs.readdirSync(judgeDir(f)).filter((x) => /^packet-P\d+\.md$/.test(x)).sort()
const keyOf = (f) => JSON.parse(fs.readFileSync(path.join(f.dir, 'Movies', 'v', 'audio', 'voice-judge-key.json'), 'utf8'))
/** Writes an answer for every packet: pick(group, id) gives the verdict; name is the answer file's suffix. */
const answerAll = (f, pick, { model, suffix = '' } = {}) => {
  const key = keyOf(f)
  for (const k of key.packets) {
    const group = new Map(k.items.map((i) => [i.id, i.group]))
    fs.writeFileSync(path.join(judgeDir(f), `answer-${k.id}${suffix}.json`), JSON.stringify({ ...(model ? { model } : {}), items: k.items.map((i) => ({ id: i.id, verdict: pick(group.get(i.id)), reason: `reason for ${i.id}` })) }))
  }
}

test('bank --passages prints the writer\'s set, one situation if asked, never the held-out ones', () => {
  const f = folder()
  const all = f.run('bank', '--passages')
  assert.equal(all.code, 0, all.err)
  assert.match(all.out, /p001 \[setup\] A 1:00/)
  assert.match(all.out, /the owner's own take/)
  assert.doesNotMatch(all.out, /ffb/, 'p002 is held out')
  assert.doesNotMatch(f.run('bank', '--passages', '--situation', 'failure').out, /\[setup\]/)
  assert.match(f.run('bank', '--passages', '--situation', 'nope').err, /no situation "nope"/)
  assert.match(folder({ passages: false }).run('bank', '--passages').err, /no passage bank at/)
})

test('judge pack writes one packet per two of ours, with no key beside them and nothing in them that says which is which', () => {
  const f = folder()
  const r = f.run('judge', 'pack', '--n', '4')
  assert.equal(r.code, 0, r.err)
  assert.match(r.out, /wrote 2 packets .*4 stretches of ours from 1 source \(draft\), 60 words each, at most 2 of ours in a packet/)
  assert.match(r.out, /no calibration set/)
  assert.deepEqual(packets(f), ['packet-P01.md', 'packet-P02.md'])
  const text = fs.readFileSync(path.join(judgeDir(f), 'packet-P01.md'), 'utf8')
  assert.equal((text.match(/^## J\d+$/gm) ?? []).length, 7, '5 held-out real passages and 2 of ours')
  assert.doesNotMatch(text, /ours|field|holdout|owner|passage|draft/i)
  for (const body of text.split(/^## J\d+$/m).slice(1)) assert.equal(body.trim().split(' ').length, 60)
  assert.ok(!fs.existsSync(path.join(judgeDir(f), 'key.json')))
  const key = keyOf(f)
  assert.equal(key.round, 1)
  assert.equal(key.packets[0].items.filter((i) => i.group === 'ours').length, 2)
})

test('judge pack takes sources and a calibration set: --versions, --ours files, a style calibration.json', () => {
  const f = folder()
  const dir = path.join(f.dir, 'Movies', 'voice-styles', 'building-games')
  fs.writeFileSync(path.join(dir, 'calibration.json'), JSON.stringify({ version: 1, passages: Array.from({ length: 4 }, (_, i) => ({ id: `p${String(i + 1).padStart(3, '0')}`, situation: 'setup', channel: 'D', video: `vid${i}`, sec: 30, words: 80, text: `Scripted ${w(80, `cc${'abcd'[i]}`)}.` })) }))
  fs.writeFileSync(path.join(f.root, 'other.md'), `[open] ${w(130, 'xx')}\n[mid] ${w(130, 'yy')}\n\nword count: 260\n`)
  const r = f.run('judge', 'pack', '--n', '2', '--versions', '--ours', 'other.md')
  assert.equal(r.code, 0, r.err)
  assert.match(r.out, /6 stretches of ours from 3 source/)
  assert.match(r.out, /\(version a, version b, other\)/)
  assert.match(r.out, /calibration: 4 scripted passages/)
  assert.deepEqual(keyOf(f).packets.map((k) => k.source), ['version a', 'version b', 'other'])
  assert.equal(keyOf(f).packets[0].items.filter((i) => i.group === 'calibration').length, 4)
})

test('score prints the share judged real per group and per model, always exits 0, and names what the judge found model-written', () => {
  const f = folder()
  f.run('judge', 'pack', '--n', '4')
  answerAll(f, () => 'real', { model: 'sonnet' })
  answerAll(f, (g) => (g === 'ours' ? 'model' : 'real'), { suffix: '-opus' })
  const r = f.run('judge', 'score')
  assert.equal(r.code, 0, r.err)
  assert.match(r.out, /sonnet: share judged real\n {2}ours: draft +4 of 4 +100%\n {2}real +10 of 10 +100%/)
  assert.match(r.out, /opus: share judged real\n {2}ours: draft +0 of 4 +0%/)
  assert.match(r.out, /stretches of ours judged model-written \(4\)/)
  assert.match(r.out, /draft \(b\d+.*\): reason for J\d\d/)
  assert.match(r.out, /a score, not a gate/)
  const res = JSON.parse(fs.readFileSync(path.join(judgeDir(f), 'result.json'), 'utf8'))
  assert.equal(res.models.opus['ours: draft'].share, 0)
})

test('another pack after a score is another round with another mix, and clears the old answers', () => {
  const f = folder()
  f.run('judge', 'pack', '--n', '4')
  const first = fs.readFileSync(path.join(judgeDir(f), 'packet-P01.md'), 'utf8')
  answerAll(f, () => 'real')
  f.run('judge', 'score')
  f.run('judge', 'pack', '--n', '4')
  assert.equal(keyOf(f).round, 2)
  assert.notEqual(fs.readFileSync(path.join(judgeDir(f), 'packet-P01.md'), 'utf8'), first)
  assert.ok(!fs.readdirSync(judgeDir(f)).some((x) => x.startsWith('answer')))
})

test('score with no packets, no answers, a half answer or a bad verdict is one clear line', () => {
  const f = folder()
  assert.match(f.run('judge', 'score').err, /no packets yet: yt voice judge pack/)
  f.run('judge', 'pack', '--n', '2')
  assert.match(f.run('judge', 'score').err, /no answers in/)
  fs.writeFileSync(path.join(judgeDir(f), 'answer-P01.json'), JSON.stringify({ items: [] }))
  assert.match(f.run('judge', 'score').err, /for P01 has problems: J01 has no verdict/)
  answerAll(f, () => 'said')
  assert.match(f.run('judge', 'score').err, /verdict is "real" or "model"/)
  assert.match(f.run('judge', 'nope').err, /usage: yt voice judge pack/)
  assert.match(f.run('judge', 'pack', '--bad').err, /usage: yt voice judge pack/)
})

test('style check knows the passage bank and the calibration set: ok, thin, broken, missing', () => {
  const f = folder()
  const r = f.run('style', 'check', 'building-games')
  assert.match(r.out, /passages 11/)
  assert.match(r.out, /warning: only \d+ passages for the writer/)
  assert.match(r.out, /warning: no calibration set yet at .*calibration\.json/)
  const dir = path.join(f.dir, 'Movies', 'voice-styles', 'building-games')
  const cal = path.join(dir, 'calibration.json')
  fs.writeFileSync(cal, JSON.stringify({ version: 1, passages: [{ id: 'p001', situation: 'setup', channel: 'D', video: 'v1', sec: 30, words: 80, text: 'x '.repeat(80) }] }))
  assert.match(f.run('style', 'check', 'building-games').out, /warning: the calibration set has 1 videos; 3 to 5 is better/)
  fs.writeFileSync(cal, '{"version":1,"passages":[{"id":"x"}]}')
  assert.equal(f.run('style', 'check', 'building-games').code, 1)
  const file = path.join(dir, 'passages.json')
  fs.writeFileSync(file, '{"version":1,"passages":[{"id":"x"}]}')
  const bad = f.run('style', 'check', 'building-games')
  assert.equal(bad.code, 1)
  assert.match(bad.out, /passages\.json/)
  fs.unlinkSync(file)
  assert.match(f.run('style', 'check', 'building-games').out, /warning: no passage bank yet/)
})
