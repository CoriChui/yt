import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const yt = fileURLToPath(new URL('../../yt/yt.mjs', import.meta.url))
const guard = fileURLToPath(new URL('../../../hooks/guard.mjs', import.meta.url))

function video(capture = { freeze: { paths: ['world'] } }) {
  const dir = mkdtempSync(join(tmpdir(), 'yt-capture-cli-'))
  const out = join(dir, 'out')
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, paths: { output: out }, capture }))
  mkdirSync(join(dir, 'world'))
  writeFileSync(join(dir, 'world', 'index.html'), 'v1')
  const env = { ...process.env, YT_PROJECT: dir }
  return {
    dir, out,
    yt: (...args) => spawnSync(process.execPath, [yt, ...args], { cwd: dir, encoding: 'utf8', env }),
    hook: (event, input) => spawnSync(process.execPath, [guard, event], { input: JSON.stringify({ cwd: dir, ...input }), encoding: 'utf8', env }),
    cards: () => readFileSync(join(dir, 'capture', 'cards.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)),
  }
}

test('capture status in a fresh build video names the kind, the paths and no open card', () => {
  const v = video()
  const r = v.yt('capture', 'status')
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /^capture: build, freeze kind copy/)
  assert.match(r.stdout, /tracked paths: world\n/)
  assert.match(r.stdout, /cards: 0 \(0 closed\), prompts logged: 0, waiting for an edit: 0/)
  assert.match(r.stdout, /open card: none/)
  assert.match(video({}).yt('capture', 'status').stdout, /tracked paths: none/)
})

test('freeze before opens a card from the waiting prompt, after closes it, and card list, show, note and beat work', () => {
  const v = video()
  assert.equal(v.yt('freeze', 'before').status, 1, 'nothing waiting')
  v.hook('prompt', { prompt: 'make the road\nwider' })
  const b = v.yt('freeze', 'before')
  assert.equal(b.status, 0, b.stderr)
  assert.match(b.stdout, /card R1 opened/)
  assert.match(v.yt('capture', 'status').stdout, /open card: R1 .*nothing changed yet/)
  writeFileSync(join(v.dir, 'world', 'index.html'), 'v2')
  assert.match(v.yt('capture', 'status').stdout, /open card: R1 .*tracked files changed since/)
  const a = v.yt('freeze', 'after')
  assert.equal(a.status, 0, a.stderr)
  assert.match(a.stdout, /R1 after frozen: 1 files/)
  assert.match(a.stdout, /no note yet/)
  assert.equal(readFileSync(join(v.out, 'capture', 'freezes', 'R1-after', 'files', 'world', 'index.html'), 'utf8'), 'v2')
  assert.equal(v.cards()[0].state, 'closed')
  assert.equal(v.yt('freeze', 'after').status, 1, 'no open card')

  assert.match(v.yt('card', 'list').stdout, /^R1 {2}\d{4}-\d\d-\d\d \d\d:\d\d {2}closed {2}make the road\.\.\. {2}\(no note\)/)
  const n = v.yt('card', 'note', 'R1', '--changed', 'the road is wider', '--show', 'drive to the bridge')
  assert.equal(n.status, 0, n.stderr)
  assert.equal(v.cards()[0].changed, 'the road is wider')
  const s = v.yt('card', 'show', 'R1')
  assert.match(s.stdout, /The owner's words, as typed:\n {2}make the road\n {2}wider/)
  assert.match(s.stdout, /Show: drive to the bridge/)
  assert.match(s.stdout, /After: .*R1-after \(.*1 files/)
  writeFileSync(join(v.dir, 'cut.json'), JSON.stringify({ beats: [{ label: 'road' }] }))
  assert.match(v.yt('card', 'beat', 'R1', 'bridge').stdout, /warning: cut.json has no beat labelled "bridge"/)
  const beat = v.yt('card', 'beat', 'R1', 'road')
  assert.doesNotMatch(beat.stdout, /warning/)
  assert.equal(v.cards()[0].beat, 'road')
  assert.equal(v.yt('card', 'show', 'R9').status, 1)
  assert.equal(v.yt('card', 'note', 'R1').status, 2)
  assert.equal(existsSync(join(v.out, 'capture', '.lock')), false, 'every command lets the lock go')
})

test('capture status warns when tracked files changed with no card open', () => {
  const v = video()
  v.hook('prompt', { prompt: 'one' })
  v.hook('pre-write', { tool_name: 'Edit', tool_input: { file_path: join(v.dir, 'world', 'index.html') } })
  writeFileSync(join(v.dir, 'world', 'index.html'), 'v2')
  v.hook('prompt', { prompt: 'two, a shell edit follows' })
  assert.doesNotMatch(v.yt('capture', 'status').stdout, /warning/)
  writeFileSync(join(v.dir, 'world', 'index.html'), 'v3 by sed')
  assert.match(v.yt('capture', 'status').stdout, /warning: the tracked paths changed since R1's after-freeze with no card open/)
})

test('freeze before --card redoes a card\'s before', () => {
  const v = video()
  v.hook('prompt', { prompt: 'one' })
  v.yt('freeze', 'before')
  writeFileSync(join(v.dir, 'world', 'index.html'), 'redo')
  assert.equal(v.yt('freeze', 'before').status, 1, 'R1 is open')
  const r = v.yt('freeze', 'before', '--card', 'R1')
  assert.equal(r.status, 0, r.stderr)
  assert.equal(readFileSync(join(v.out, 'capture', 'freezes', 'R1-before', 'files', 'world', 'index.html'), 'utf8'), 'redo')
})

test('in a final video capture, freeze, card and moment print the off line, exit 0 and write nothing', () => {
  const v = video('final')
  for (const args of [['capture', 'status'], ['freeze', 'before'], ['freeze', 'after', '--card', 'R1'], ['card', 'list'], ['card', 'note', 'R1', '--changed', 'x'], ['moment', 'flag', 'x'], ['moment', 'yes', 'F1'], ['moment', 'list'], ['moment']]) {
    const r = v.yt(...args)
    assert.equal(r.status, 0, args.join(' '))
    assert.equal(r.stdout, 'capture is off for this video (capture: final)\n', args.join(' '))
  }
  assert.equal(existsSync(join(v.dir, 'capture')), false)
  assert.equal(existsSync(join(v.out, 'capture')), false)
})

test('moment flag, yes and list: a storyboard flag needs no yes, another waits for it, --card ties the card', () => {
  const v = video()
  const flags = () => readFileSync(join(v.dir, 'capture', 'flags.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
  assert.match(v.yt('moment', 'list').stdout, /no flags yet/)
  assert.equal(v.yt('moment', 'flag').status, 2, 'no words')
  assert.equal(v.yt('moment', 'flag', 'x', '--card', 'nope').status, 2)
  assert.equal(v.yt('moment', 'flag', 'x', '--card', 'R1').status, 1, 'no such card')
  v.hook('prompt', { prompt: 'make the road wider' })
  v.yt('freeze', 'before')
  const a = v.yt('moment', 'flag', 'the first drive on the wide road', '--card', 'R1')
  assert.equal(a.status, 0, a.stderr)
  assert.match(a.stdout, /^F1 flagged: the first drive on the wide road\. Tied to card R1\./)
  assert.match(a.stdout, /waits for the owner's yes.*yt moment yes F1/)
  assert.equal(v.cards()[0].flag, 'F1')
  const b = v.yt('moment', 'flag', 'the bridge test run', '--storyboard')
  assert.match(b.stdout, /F2 flagged.*\n.*on the storyboard/)
  assert.deepEqual(flags().map((f) => [f.id, f.card, f.storyboard, f.yesAt]), [['F1', 'R1', false, null], ['F2', null, true, null]])
  const list = v.yt('moment', 'list').stdout.split('\n')
  assert.match(list[0], /^F1 {2}\d{4}-\d\d-\d\d \d\d:\d\d {2}waits for the owner's yes +R1 {2}the first drive/)
  assert.match(list[1], /^F2 .*on the storyboard +the bridge test run/)
  assert.match(v.yt('moment', 'yes', 'F1').stdout, /F1: the owner's yes is recorded/)
  assert.match(flags()[0].yesAt, /^\d{4}-/)
  assert.match(v.yt('moment', 'yes', 'F1').stdout, /already has the owner's yes/)
  assert.match(v.yt('moment', 'yes', 'F2').stdout, /needs no yes/)
  assert.equal(v.yt('moment', 'yes', 'F9').status, 1)
  assert.match(v.yt('moment', 'list').stdout, /F1 .*owner said yes/)
  assert.equal(existsSync(join(v.out, 'capture', '.lock')), false)
})
