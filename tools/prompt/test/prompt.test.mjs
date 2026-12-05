import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { actions, clauses, moments, surfaceOf } from '../lib/moments.mjs'
import { shotBlock } from '../lib/scenario.mjs'
import { characterText, layout, section, sheetPrompt, viewOf } from '../lib/sheet.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '../../..')
// the real S14-06, S14-08 and S14-09 text of the ep2 scenario (100-days-smart-home, 2026-12-05)
const S14 = fs.readFileSync(path.join(HERE, 'fixtures/s14-scenario.md'), 'utf8')
const posesOf = (id) => { const b = shotBlock(S14, id); return moments(b.fields.dot, { house: b.fields.house, name: 'Dot' }) }
/** asserts each pattern matches a pose, in this order */
function inOrder(poses, patterns) {
  let i = 0
  for (const re of patterns) {
    const j = poses.findIndex((p, k) => k >= i && re.test(p.text))
    assert.ok(j >= 0, `no pose matching ${re} after pose ${i + 1}:\n${poses.map((p, n) => `${n + 1}. ${p.text}`).join('\n')}`)
    i = j + 1
  }
}

test('shotBlock reads the header time and the bullets up to the next shot', () => {
  const b = shotBlock(S14, 'S14-08')
  assert.equal(b.seconds, 4)
  assert.match(b.fields.camera, /^insert on the sill/)
  assert.match(b.fields.dot, /egg cup/)
  assert.equal(shotBlock(S14, 'S99-01'), null)
})

test('clauses cut at the times; quoted murmurs stay whole; ranges start at their first time', () => {
  const c = clauses('lies down. 0.9 MURMUR 2: "Hm." 1.2 reaches in. 1.0-2.2 lowers himself')
  assert.deepEqual(c.map((x) => x.at), [0, 0.9, 1.2, 1])
  assert.deepEqual(actions('a glint in the gap and his eyes widen'), ['a glint in the gap', 'his eyes widen'])
  assert.deepEqual(actions('his eyes follow the spout in (EXISTING lookAt), then go back to the cup'), ['his eyes follow the spout in', 'go back to the cup'])
  assert.equal(surfaceOf('sets a cup on the sill'), 'the sill')
})

test('S14-08: the scoop is spelled out, the spoon is laid down before the press, every contact its own pose', () => {
  const p = posesOf('S14-08')
  inOrder(p, [/hold an egg cup just above the sill/, /egg cup stands on the sill/, /takes the spoon/, /spoon digs into the soil in the potted plant/, /lifts out/, /tips the soil into the egg cup/, /lays it down flat on the sill/, /presses the bean into the soil in the egg cup/, /bean sits in the soil/, /pats the soil.*twice/, /rests flat beside the cup/])
  assert.ok(p.every((x) => !/G21|day-31|EXISTING|\(/.test(x.text)), 'no scenario ids or notes in a pose')
  assert.deepEqual([...new Set(p.map((x) => x.kind))].sort(), ['contact', 'grip', 'move', 'release', 'state'])
})

test('S14-06: the glint, the reach, the pull with the bean, the flick and the dust in the air; the murmur is not a pose', () => {
  const p = posesOf('S14-06')
  inOrder(p, [/face pressed to the floor/, /glint in the gap/, /eyes widen/, /reaches his arm into the gap up to the elbow/, /feels around/, /pinches the bean/, /flicks the dust bunny off/, /dust bunny is in the air/, /dust puff/])
  assert.ok(!p.some((x) => /murmur|hm\./i.test(x.text)))
})

test('S14-09: the house spout and its drops are poses between the looks', () => {
  const p = posesOf('S14-09')
  inOrder(p, [/looks at the cup/, /spout swings in/, /drips water onto the egg cup/, /drops land in the egg cup/, /eyes follow the spout/, /eyes go back to the cup/])
  assert.ok(!p.some((x) => /chime|Plant care/.test(x.text)), 'sound and screen text are not poses')
})

test('the character text comes from the Sheet prompt section, else from The look', () => {
  const md = '# X\n\n## The look\n\n- Body: round.\n- Eyes: two.\n\n## Sheet prompt\n\n`yt prompt sheet` uses this.\n\nThe character is X.\n\nStyle: flat.\n\n## Why\n\nno'
  assert.equal(characterText(md, 'X'), 'The character is X.\n\nStyle: flat.')
  assert.match(characterText('## The look\n\n- Body: round.\n- Eyes: two.\n', 'X'), /^The character is X, exactly as in the attached art: Body: round; Eyes: two\./)
  assert.throws(() => characterText('# nothing', 'X'), /Sheet prompt/)
  assert.equal(section('## A\nx\n## B\ny', 'b'), 'y')
})

test('sheetPrompt: white background, numbered poses, the canonical art first, no save location', () => {
  const shot = shotBlock(S14, 'S14-08')
  const out = sheetPrompt({ shot, poses: posesOf('S14-08'), character: { name: 'Dot', text: 'The character is Dot.', art: '/c/dot.png' }, attach: ['/v/hands.png', '/c/dot.png'] })
  assert.match(out.prompt, /Plain flat white background, one prop surface only: a plain flat sill/)
  assert.match(out.prompt, /small number under each pose \(1 to 11\)/)
  assert.match(out.prompt, /\n1\. .*\n2\. /)
  assert.match(out.prompt, /View: insert on the sill, eye level\. /)
  assert.doesNotMatch(out.prompt, /\bsave\b|download|folder|locked off/i)
  assert.deepEqual(out.attachments, ['/c/dot.png', '/v/hands.png'])
  assert.equal(layout(3), 'side by side in one row')
  assert.equal(layout(6), 'in two rows of three')
  assert.equal(viewOf('floor-level close, front on. Locked off. Hard cut.'), 'floor-level close, front on')
})

test('yt prompt sheet on a video folder prints the prompt and the attachments by absolute path', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-prompt-'))
  fs.writeFileSync(path.join(dir, 'video.json'), JSON.stringify({ slug: 't', title: 't', pitch: { id: 'x' }, channel: 'story', trace: { prompt: { attach: ['refs/hands.png'] } } }))
  fs.writeFileSync(path.join(dir, 'scenario.md'), S14)
  const r = spawnSync(path.join(ROOT, 'bin/yt'), ['prompt', 'sheet', dir, 'S14-06'], { encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /^S14-06: \d+ poses/)
  assert.match(r.stdout, /The character is Dot, exactly as in the attached sheets/)
  assert.match(r.stdout, new RegExp(`- ${path.join(ROOT, 'channels/story/dot/dot-canonical.png').replace(/[.]/g, '\\.')}`))
  assert.match(r.stdout, new RegExp(`- ${path.join(dir, 'refs/hands.png').replace(/[.]/g, '\\.')}`))
  assert.match(r.stderr, /refs\/hands\.png does not exist/)
  const miss = spawnSync(path.join(ROOT, 'bin/yt'), ['prompt', 'sheet', dir, 'S99-01'], { encoding: 'utf8' })
  assert.equal(miss.status, 1)
  assert.match(miss.stderr, /no shot \*\*S99-01\*\*/)
})
