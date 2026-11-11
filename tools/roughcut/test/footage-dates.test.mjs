import assert from 'node:assert/strict'
import test from 'node:test'
import { loadConfig } from '../../core/lib/project.mjs'
import { validate } from '../../core/lib/validate.mjs'
import { dateFromName, dateMentioned, footageProblems, localDate, readFootageDate } from '../lib/footage-dates.mjs'

const { config } = loadConfig(null)
const beat = (o = {}) => ({ scene: 'S01', label: 'Beat', src: 'A', in: 0, dur: 2, evidence: 'footage', ...o })
const cut = (beats, extra = {}) => ({ name: 't', fps: 30, width: 1920, height: 1080, media: { A: '/x/2026-11-09 22-17-51.mp4', B: '/x/other.mp4' }, beats, ...extra })
const withStory = (dates) => ({ ...config, story: { ...config.story, dates } })

test('dateFromName: OBS names and compact stamps', () => {
  const p = config.footage.namePatterns
  assert.equal(dateFromName('/a/b/2026-11-09 22-17-51.mp4', p), '2026-11-09')
  assert.equal(dateFromName('/a/20261109_221751.mov', p), '2026-11-09')
  assert.equal(dateFromName('/a/clip-a.mp4', p), null)
  assert.equal(dateFromName('/a/2026-13-40 10-00-00.mp4', p), null)
  assert.equal(dateFromName('/2026-11-09/clip.mp4', p), null, 'only the file name counts, not the folders')
})

test('localDate: the machine\'s own day', () => {
  const d = new Date(2026, 10, 9, 23, 30)
  assert.equal(localDate(d), '2026-11-09')
})

test('readFootageDate: declared, then name, then container time, then mtime, and says which', () => {
  const probe = () => '2026-11-07T10:00:00.000000Z'
  const stat = () => new Date(2026, 10, 6, 12)
  const opt = { patterns: config.footage.namePatterns, probe, stat, exists: () => true }
  assert.deepEqual(readFootageDate('/x/clip.mp4', { ...opt, declared: '2026-01-02' }), { date: '2026-01-02', via: 'declared in mediaDates' })
  assert.deepEqual(readFootageDate('/x/2026-11-09 22-17-51.mp4', opt), { date: '2026-11-09', via: 'file name' })
  assert.equal(readFootageDate('/x/clip.mp4', opt).via, 'container creation time')
  assert.deepEqual(readFootageDate('/x/clip.mp4', { ...opt, probe: () => null }), { date: '2026-11-06', via: 'file modified time' })
  assert.equal(readFootageDate('/x/clip.mp4', { ...opt, exists: () => false }), null)
})

test('dateMentioned: ISO and month names', () => {
  assert.ok(dateMentioned('Recorded on 2026-11-09.', '2026-11-09'))
  assert.ok(dateMentioned('Filmed 9 November, re-ran later', '2026-11-09'))
  assert.ok(dateMentioned('On Nov 9 it failed', '2026-11-09'))
  assert.ok(dateMentioned('November 9th, 2026', '2026-11-09'))
  assert.ok(!dateMentioned('On November 19 it failed', '2026-11-09'))
  assert.ok(!dateMentioned('nothing here', '2026-11-09'))
})

const dates = { A: { date: '2026-11-08', via: 'file name' }, B: { date: '2026-11-09', via: 'file modified time' } }

test('footageProblems: a beat from another day is listed with beat, recording date and story date', () => {
  const r = footageProblems(cut([beat({ label: 'Ring' }), beat({ src: 'B', label: 'Same day' })]), { config: withStory(['2026-11-09']), dates })
  assert.equal(r.length, 1)
  assert.match(r[0], /^beat 1 "Ring" at 0:00\.0 \(source A 0:00\): recorded 2026-11-08 \(file name\), story 2026-11-09/)
})

test('footageProblems: demo-later is covered (honesty holds its voice words)', () => {
  const r = footageProblems(cut([beat({ evidence: 'demo-later', voice: 'I re-ran it later.' })]), { config: withStory(['2026-11-09']), dates })
  assert.deepEqual(r, [])
})

test('footageProblems: the description naming the date covers the beat', () => {
  const c = cut([beat()])
  assert.equal(footageProblems(c, { config: withStory(['2026-11-09']), dates, description: 'No date here.' }).length, 1)
  assert.deepEqual(footageProblems(c, { config: withStory(['2026-11-09']), dates, description: 'The first run was on 8 November.' }), [])
})

test('footageProblems: a story over several days accepts each of them', () => {
  assert.deepEqual(footageProblems(cut([beat()]), { config: withStory(['2026-11-08', '2026-11-09']), dates }), [])
})

test('footageProblems: placeholders and beats without a recording are skipped', () => {
  const c = cut([{ label: 'Slate', placeholder: 3 }, beat({ src: 'T', label: 'Card' })])
  assert.deepEqual(footageProblems(c, { config: withStory(['2026-11-09']), dates }), [])
})

test('footageProblems: no story date says how to set it, once, without a crash', () => {
  const r = footageProblems(cut([beat(), beat()]), { config, dates })
  assert.equal(r.length, 1)
  assert.match(r[0], /story\.dates/)
  assert.match(r[0], /video\.json/)
})

test('footageProblems: a cut with no recordings needs no story date', () => {
  assert.deepEqual(footageProblems(cut([{ label: 'Slate', placeholder: 3 }]), { config, dates: {} }), [])
})

test('footageProblems: a recording with no readable date is named once', () => {
  const r = footageProblems(cut([beat(), beat()]), { config: withStory(['2026-11-09']), dates: { A: null } })
  assert.equal(r.length, 1)
  assert.match(r[0], /media "A"/)
})

test('schema: story.dates in video.json and mediaDates in the cut list', () => {
  const v = { slug: 's', title: 't', pitch: { id: 'x' }, story: { dates: ['2026-11-09'] } }
  assert.deepEqual(validate('video', v), [])
  assert.notDeepEqual(validate('video', { ...v, story: { dates: ['9 Nov'] } }), [])
  assert.deepEqual(validate('cut', cut([beat()], { mediaDates: { A: '2026-11-08' } })), [])
  assert.notDeepEqual(validate('cut', cut([beat()], { mediaDates: { A: 'yesterday' } })), [])
})

test('footage dates skip meme beats', () => {
  const raw = cut([beat({ src: 'B', meme: 'wow', evidence: 'illustration' })])
  assert.deepEqual(footageProblems(raw, { config: withStory(['2026-11-09']), dates: { B: { date: '2019-03-03', via: 'file name' } } }), [])
})
