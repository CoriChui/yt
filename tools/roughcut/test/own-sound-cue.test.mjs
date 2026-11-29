// own-sound-missing: a muted beat marked ownSound is heard only through a music cue that plays its own file.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { loadConfig } from '../../core/lib/project.mjs'
import { lint } from '../lib/lint.mjs'
import { ownSoundCueProblems } from '../lib/own-sound-cue.mjs'

const { config } = loadConfig(null)
const raw = (music, beat7 = {}) => ({
  media: { CITY: '/m/city.mov', OTHER: '/m/o.mp4', TUNE: '/m/t.mp3' },
  beats: [
    { label: 'a', src: 'OTHER', in: 0, dur: 2, mute: true },
    { label: 'causeway', src: 'CITY', in: 0.2, dur: 2.3, mute: true, ownSound: true, ...beat7 },
  ],
  ...(music ? { music } : {}),
})
const where = (i) => `beat ${i + 1}`

test('a muted ownSound beat with no cue of its own file is a problem', () => {
  const p = ownSoundCueProblems(raw(null), where)
  assert.equal(p.length, 1)
  assert.match(p[0], /beat 2: own-sound-missing/)
  // a cue that is another file (the Short's music bed) does not give the beat its sound
  assert.equal(ownSoundCueProblems(raw([{ src: 'TUNE', from: 1, to: 2 }]), where).length, 1)
  // a cue of its file for other beats does not either
  assert.equal(ownSoundCueProblems(raw([{ src: 'CITY', from: 1, to: 1 }]), where).length, 1)
})

test('a cue of the beat\'s own file over the beat gives it its sound', () => {
  assert.deepEqual(ownSoundCueProblems(raw([{ src: 'CITY', from: 2, to: 2 }]), where), [])
  assert.deepEqual(ownSoundCueProblems(raw([{ src: 'CITY', from: 1, to: 3 }]), where), [])
  assert.deepEqual(ownSoundCueProblems(raw([{ src: 'CITY', from: 2 }]), where), [])
})

test('an unmuted ownSound beat plays its own sound already; a muted beat without ownSound wants none', () => {
  assert.deepEqual(ownSoundCueProblems(raw(null, { mute: undefined }), where), [])
  assert.deepEqual(ownSoundCueProblems(raw(null, { ownSound: undefined }), where), [])
  assert.deepEqual(ownSoundCueProblems(raw(null, { ownSound: false }), where), [])
})

test('lint reports it as a problem', () => {
  const l = lint(raw(null), { config })
  assert.ok(l.problems.some((p) => /own-sound-missing/.test(p)), l.problems.join('\n'))
  assert.ok(!lint(raw([{ src: 'CITY', from: 2, to: 2 }]), { config }).problems.some((p) => /own-sound-missing/.test(p)))
})
