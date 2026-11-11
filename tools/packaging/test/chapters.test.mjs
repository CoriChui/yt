// yt packaging chapters: one chapter per scene at its timeline time, by the platform's rules (the first
// at 0:00, at least 3, each at least 10 s), or the scene that breaks a rule is named.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { chapterProblems, chaptersFromCut, fmtChapter, parseChapter } from '../lib/chapters.mjs'

const beat = (scene, label, dur, extra = {}) => ({ scene, label, placeholder: dur, ...extra })
const CUT = {
  name: 'Ch', fps: 30, media: {},
  beats: [
    beat('S01 Hook', 'Cold open', 6), beat('S01 Hook', 'Ring', 6),
    beat('S02 The build', 'Spec', 20),
    beat('S03', 'It rings', 15), beat('S03', 'End', 5),
  ],
}

test('a chapter per scene, at the scene start on the timeline, named without its scene code', () => {
  const r = chaptersFromCut(CUT)
  assert.deepEqual(r.lines, ['0:00 Hook', '0:12 The build', '0:32 It rings'])
  assert.deepEqual(r.problems, [])
})

test('a scene under 10 s is named with its timeline time', () => {
  const cut = { ...CUT, beats: [beat('A', 'a', 12), beat('B', 'b', 4), beat('C', 'c', 12), beat('D', 'd', 12)] }
  const r = chaptersFromCut(cut)
  assert.equal(r.problems.length, 1)
  assert.match(r.problems[0], /chapter 2 "B" at 0:12 is 4 s long; the platform needs at least 10 s: merge the scene or give it more time/)
})

test('fewer than 3 scenes is a problem', () => {
  const r = chaptersFromCut({ ...CUT, beats: [beat('A', 'a', 12), beat('B', 'b', 12)] })
  assert.match(r.problems.join('\n'), /2 chapters; the platform needs at least 3/)
})

test('chapter lines are checked against the platform rules', () => {
  assert.deepEqual(chapterProblems(['0:00 Hook', '0:12 Build', '1:05 End'], 90), [])
  assert.match(chapterProblems(['0:05 Hook', '0:20 Build', '0:40 End'], 90).join('\n'), /the first chapter must start at 0:00/)
  assert.match(chapterProblems(['0:00 Hook', '0:40 Build', '0:20 End'], 90).join('\n'), /chapter 3 "End" at 0:20 starts before the one above it/)
  assert.match(chapterProblems(['0:00 Hook', '0:05 Build', '0:40 End'], 90).join('\n'), /chapter 2 "Build" at 0:05 is 35 s|chapter 1 "Hook" at 0:00 is 5 s long/)
  assert.match(chapterProblems(['0:00 Hook', '0:30 Build', '1:25 End'], 90).join('\n'), /chapter 3 "End" at 1:25 is 5 s long/)
  assert.match(chapterProblems(['0:00 Hook', 'Build', '1:00 End'], 90).join('\n'), /chapter line 2 "Build" does not start with a time/)
})

test('chapter times read and print the way the platform writes them', () => {
  assert.deepEqual(parseChapter('1:02:03 Long one'), { sec: 3723, title: 'Long one' })
  assert.deepEqual(parseChapter('0:00 Hook'), { sec: 0, title: 'Hook' })
  assert.equal(parseChapter('Hook'), null)
  assert.equal(fmtChapter(72.4), '1:12')
  assert.equal(fmtChapter(3723), '1:02:03')
})
