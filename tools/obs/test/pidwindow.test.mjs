// yt obs window --pid / --self: the process table, the window list and the tty are all fakes.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { ObsError, repointWindow } from '../lib/obs.mjs'
import { pickByPid, parsePs, selfWindow, terminalOf, windowsOf } from '../lib/pidwindow.mjs'
import { dropTarget, readTargets, saveTarget, targetWindow } from '../lib/target.mjs'

const PS = [
  '    1     0 ??         /sbin/launchd',
  '  500     1 ??         /Applications/Ghostty.app/Contents/MacOS/ghostty',
  '  510   500 ttys001    login -flp me /bin/zsh',
  '  511   510 ttys001    -zsh',
  '  520   511 ttys001    agent-runtime',
  '  530   520 ??         node tools/obs/obs.mjs window x --self',
  '  900     1 ??         zellij --server /tmp/sock',
  '  901   900 ttys007    -zsh',
  '  902   901 ??         node x',
].join('\n')
const row = (id, title, extra = {}) => ({ pid: 500, id, layer: 0, title, w: 2056, h: 1289, ...extra })
const LIST = [row(11, 'gta6 | recording'), row(12, 'gta6 | ✳ fix the thing'), row(13, '', { w: 2056, h: 39 }), row(14, 'popup', { layer: 25 }), row(21, 'other app', { pid: 600 })]

test('the terminal app and tty are found by walking up from the caller', () => {
  const t = parsePs(PS)
  assert.deepEqual(terminalOf(t, 530), { app: 500, tty: 'ttys001' })
  assert.equal(terminalOf(t, 902), null) // a zellij server has no app above it
})

test('only normal terminal-sized windows count', () => {
  assert.deepEqual(windowsOf(LIST, 500).map((w) => w.id), [11, 12])
})

test('a pid with one window gives its id, several are refused and say how to narrow', () => {
  assert.equal(pickByPid(LIST, 600).id, 21)
  const many = pickByPid(LIST, 500)
  assert.match(many.error, /owns 2 windows/)
  assert.match(many.error, /--title/)
  assert.equal(pickByPid(LIST, 500, 'fix the').id, 12)
  assert.match(pickByPid(LIST, 500, 'nope').error, /no window whose title has "nope"/)
  assert.match(pickByPid(LIST, 999).error, /owns no window/)
})

test('blank titles (no Screen Recording grant) are named as the cause', () => {
  const blank = [row(1, ''), row(2, '')]
  assert.match(pickByPid(blank, 500).error, /Screen Recording/)
})

function selfIo({ list = LIST, takes = true } = {}) {
  const writes = []
  let titles = new Map(list.map((w) => [w.id, w.title]))
  const io = {
    ps: () => PS,
    windows: () => list.map((w) => ({ ...w, title: titles.get(w.id) })),
    writeTty: (tty, text) => {
      writes.push([tty, text])
      const m = /\]2;(.*)\u0007/.exec(text)
      if (takes && m) titles = new Map(titles).set(12, m[1]) // the caller's window is 12
    },
    sleep: async () => {},
    marker: () => 'yt-self-1',
  }
  return { io, writes }
}

test('--self marks the caller\'s tty, finds the window that took the title and puts the old title back', async () => {
  const { io, writes } = selfIo()
  const r = await selfWindow({ io, from: 530 })
  assert.equal(r.id, 12)
  assert.equal(r.app, 500)
  assert.deepEqual(writes.map(([tty]) => tty), ['ttys001', 'ttys001'])
  assert.match(writes[0][1], /yt-self-1/)
  assert.match(writes[1][1], /fix the thing/)
})

test('--self with a single window needs no marker, and says why when it cannot tell', async () => {
  const one = selfIo({ list: [row(11, 'a')] })
  assert.equal((await selfWindow({ io: one.io, from: 530 })).id, 11)
  assert.equal(one.writes.length, 0)
  const none = selfIo({ takes: false })
  assert.match((await selfWindow({ io: none.io, from: 530 })).error, /no window of pid 500 took the title/)
  assert.match((await selfWindow({ io: selfIo().io, from: 902 })).error, /no terminal app above/)
})

const obsWith = (ids) => async (reqs) => reqs.map(([type]) => (type === 'GetInputPropertiesListPropertyItems'
  ? { propertyItems: ids.map((i) => ({ itemEnabled: true, itemName: `[Ghostty] t${i}`, itemValue: i })) }
  : type === 'GetInputSettings' ? { inputKind: 'screen_capture', inputSettings: { type: 1, window: 7 } } : {}))

test('repointWindow takes a window id, only when OBS lists it', async () => {
  const calls = []
  const obs = (reqs) => { calls.push(...reqs); return obsWith([11, 12])(reqs) }
  assert.equal(await repointWindow(obs, { input: 'T', kind: 'window' }, null, { sleep: async () => {}, windowId: 12 }), 12)
  assert.deepEqual(calls.at(-1)[1].inputSettings, { type: 1, window: 12, show_cursor: false, show_hidden_windows: true })
  await assert.rejects(repointWindow(obsWith([11]), { input: 'T', kind: 'window' }, null, { sleep: async () => {}, windowId: 12 }), (e) => e instanceof ObsError && /does not list window 12/.test(e.message))
})

test('a window picked by process is listed with hidden windows on, and a frame OBS cannot render is refused', async () => {
  const png = 'x'.repeat(5000)
  const base = obsWith([12])
  const run = (shot) => {
    const seen = []
    const f = async (reqs) => {
      seen.push(reqs[0][0] + (reqs[0][1]?.inputSettings?.show_hidden_windows ? '+hidden' : ''))
      if (reqs[0][0] === 'GetSourceScreenshot') return [shot()]
      return base(reqs)
    }
    return { f, seen }
  }
  const ok = run(() => ({ imageData: png }))
  assert.equal(await repointWindow(ok.f, { input: 'T', kind: 'window' }, null, { sleep: async () => {}, windowId: 12, verifyFrame: true }), 12)
  assert.equal(ok.seen[1], 'SetInputSettings+hidden')
  assert.equal(ok.seen.at(-1), 'GetSourceScreenshot')
  for (const [shot, why] of [[() => ({ imageData: 'tiny' }), /blank frame/], [() => ({}), /empty/], [() => { throw new ObsError('Failed to render screenshot') }, /request failed/]]) {
    await assert.rejects(repointWindow(run(shot).f, { input: 'T', kind: 'window' }, null, { sleep: async () => {}, windowId: 12, verifyFrame: true }), (e) => e instanceof ObsError && why.test(e.message) && /background tab/.test(e.message))
  }
})

test('a remembered target survives a changed title: same window id, or the one window left, else a clear error', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'yt-target-')), 'state', 'window-targets.json')
  saveTarget(file, 'yt Terminal', { pid: 500, id: 12 })
  saveTarget(file, 'App', { pid: 600, id: 21 })
  assert.deepEqual(readTargets(file)['yt Terminal'], { pid: 500, id: 12 })
  assert.equal(targetWindow({ pid: 500, id: 12 }, LIST), 12)
  const reopened = LIST.map((w) => (w.id === 12 ? { ...w, id: 40, title: 'new title' } : w))
  assert.equal(targetWindow({ pid: 500, id: 12, title: 'new' }, reopened), 40)
  assert.throws(() => targetWindow({ pid: 500, id: 12 }, LIST.filter((w) => w.id !== 12 && w.id !== 11)), /is gone/)
  dropTarget(file, 'App')
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(file, 'utf8'))), ['yt Terminal'])
})
