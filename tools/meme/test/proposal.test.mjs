import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'
import { loadConfig } from '../../core/lib/project.mjs'
import { validate } from '../../core/lib/validate.mjs'
import { readCut } from '../../roughcut/lib/cut.mjs'
import { cutStampOf } from '../../roughcut/lib/stamp.mjs'
import { memeBeats } from '../lib/beats.mjs'
import { applyEdit, checkProposal, listLines, readProposal, writeProposal } from '../lib/proposal.mjs'

const raw = JSON.parse(readFileSync(join(FOUNDATION_ROOT, 'sample', 'cut.json'), 'utf8'))
const { config } = loadConfig(null)
const noVoice = { ...config, voice: { ...config.voice, file: null } }
const read = readCut(raw, { config })
const beats = memeBeats(raw, read, { config: noVoice })
const cand = (durSec) => ({ title: 't', url: 'https://example.com/x', durSec, source: 'youtube' })
const meme = (over) => ({
  n: 1, kind: 'clip', name: 'galaxy brain', id: 'galaxy-brain', after: 2, at: null, why: 'fits',
  pick: 0, candidates: [cand(3.2), cand(2)], file: null, raw: null, section: null, durSec: null, struck: false, vaultId: null, ...over,
})
const prop = (memes) => ({ cutStamp: 'x', memes })

test('proposal shape passes the schema', () => {
  assert.deepEqual(validate('meme-proposal', prop([meme({}), meme({ n: 2, kind: 'sound', id: 'boom', at: 1.5 })])), [])
  assert.ok(validate('meme-proposal', prop([meme({ kind: 'gif' })])).length)
})

test('checkProposal refuses a clip with at, a sound past the cut end, a pick out of range, a duplicate id', () => {
  const end = beats.at(-1).end
  assert.deepEqual(checkProposal(prop([meme({})]), { beats }), [])
  assert.match(checkProposal(prop([meme({ at: 1 })]), { beats }).join('\n'), /meme 1.*clip.*at/)
  assert.match(checkProposal(prop([meme({ kind: 'sound', at: end + 1 })]), { beats }).join('\n'), /past the end of the cut/)
  assert.match(checkProposal(prop([meme({ pick: 5 })]), { beats }).join('\n'), /pick 5/)
  assert.match(checkProposal(prop([meme({}), meme({ n: 2 })]), { beats }).join('\n'), /duplicate id "galaxy-brain"/)
  assert.match(checkProposal(prop([meme({ after: 99 })]), { beats }).join('\n'), /no beat 99/)
})

test('stale proposal is refused', () => {
  const dir = mkdtempSync(join(tmpdir(), 'meme-prop-'))
  try {
    const file = join(dir, 'memes', 'proposal.json')
    const stamp = cutStampOf({ raw, file: join(dir, 'cut.json'), root: dir })
    writeProposal(file, { cutStamp: stamp, memes: [meme({})] })
    assert.equal(readProposal(file, { raw, cutFile: join(dir, 'cut.json'), root: dir }).stale, false)
    const changed = structuredClone(raw)
    changed.beats[1].dur += 1
    const r = readProposal(file, { raw: changed, cutFile: join(dir, 'cut.json'), root: dir })
    assert.equal(r.stale, true)
    assert.equal(r.proposal.memes.length, 1)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('listLines: one line per non-struck meme and the length line', () => {
  const lines = listLines(prop([meme({ n: 1 }), meme({ n: 2, id: 'b', struck: true }), meme({ n: 3, id: 'c', kind: 'sound', name: 'boom', at: 1.5, candidates: [cand(1)] }), meme({ n: 4, id: 'd', name: 'rock', after: 1, candidates: [cand(3.2)] })]), beats)
  assert.equal(lines.length, 4)
  assert.equal(lines[0], `0:${(beats[1].end).toFixed(1).padStart(4, '0')} beat 2 "The timer counts down": galaxy brain (clip), fits`)
  assert.match(lines[1], /^0:01\.5 beat 2 .*: boom \(sound\), fits$/)
  assert.equal(lines.at(-1), 'With the clip memes in, the cut gets 6.4 s longer.')
  assert.equal(listLines(prop([meme({ kind: 'sound', at: 1, candidates: [cand(1)] })]), beats).at(-1), 'No clip memes: the cut keeps its length.')
})

test('applyEdit parses "strike 2, 5; swap 3 to 1"', () => {
  const p = prop([1, 2, 3, 4, 5].map((n) => meme({ n, id: `m${n}` })))
  const r = applyEdit(p, 'strike 2, 5; swap 3 to runner-up 1')
  assert.deepEqual(r.problems, [])
  assert.deepEqual(r.proposal.memes.map((m) => m.struck), [false, true, false, false, true])
  assert.equal(r.proposal.memes[2].pick, 1)
  assert.equal(p.memes[1].struck, false)
  assert.equal(applyEdit(p, 'swap 3 to 1').proposal.memes[2].pick, 1)
})

test('applyEdit names unknown numbers and bad text as problems', () => {
  const p = prop([meme({})])
  const r = applyEdit(p, 'strike 9; swap 1 to 7; dance')
  assert.equal(r.problems.length, 3)
  assert.equal(r.proposal.memes[0].struck, false)
  assert.equal(r.proposal.memes[0].pick, 0)
})

test('listLines: a dropped meme gets its own line before the length line and adds no length', () => {
  const lines = listLines(prop([meme({ n: 1 }), meme({ n: 2, id: 'g', name: 'galaxy brain', file: null, dropped: { why: 'download failed' }, candidates: [cand(9)] })]), beats)
  assert.equal(lines.length, 3)
  assert.equal(lines[1], 'dropped: galaxy brain (clip), download failed')
  assert.match(lines[2], /^With the clip memes in/)
  assert.doesNotMatch(lines[2], /9\.\d/)
})

test('checkProposal flags a sound that would be cut off at the end of the cut', () => {
  const end = beats.at(-1).end
  const late = checkProposal(prop([meme({ kind: 'sound', name: 'boom', at: end - 0.1, candidates: [cand(1.5)] })]), { beats })
  assert.match(late.join('\n'), /meme 1 "boom".*cut off/)
  // a short sound needs at least 0.3 s
  assert.match(checkProposal(prop([meme({ kind: 'sound', at: end - 0.2, candidates: [cand(0.1)] })]), { beats }).join('\n'), /cut off/)
  assert.deepEqual(checkProposal(prop([meme({ kind: 'sound', at: end - 2, candidates: [cand(1.5)] })]), { beats }), [])
  // no "at": it sits where its beat's line ends, held to the beat's end
  const last = beats.length
  assert.match(checkProposal(prop([meme({ kind: 'sound', after: last, candidates: [cand(5)] })]), { beats }).join('\n'), /cut off/)
})

test('listLines: the length uses the measured durSec over the candidate', () => {
  const lines = listLines(prop([meme({ durSec: 1.5, candidates: [cand(9)] })]), beats)
  assert.equal(lines.at(-1), 'With the clip memes in, the cut gets 1.5 s longer.')
})
