import assert from 'node:assert/strict'
import { test } from 'node:test'

import { applySetup, planSetup } from '../lib/setup.mjs'

const config = {
  recording: {
    scenes: {
      Terminal: { input: 'Terminal window', kind: 'window' },
      App: { input: 'App window', kind: 'window' },
      Screen: { input: 'Display', kind: 'display' },
    },
  },
}

test('nothing in OBS yet: every scene and input is planned', () => {
  const plan = planSetup({ scenes: [], inputs: [], items: {} }, config)
  assert.deepEqual(plan.map(a => [a.action, a.sceneName, a.inputName ?? null]), [
    ['create-scene', 'Terminal', null], ['create-input', 'Terminal', 'Terminal window'],
    ['create-scene', 'App', null], ['create-input', 'App', 'App window'],
    ['create-scene', 'Screen', null], ['create-input', 'Screen', 'Display'],
  ])
  assert.deepEqual(plan[1].inputKind, 'screen_capture')
  assert.deepEqual(plan[1].inputSettings, { type: 1, show_cursor: false })
  assert.deepEqual(plan[5].inputSettings, { type: 0 })
})

test('a scene that exists without its input gets only the input', () => {
  const plan = planSetup({ scenes: ['Terminal', 'App', 'Screen'], inputs: [{ inputName: 'Terminal window', inputKind: 'screen_capture' }, { inputName: 'Display', inputKind: 'screen_capture' }], items: { Terminal: ['Terminal window'], Screen: ['Display'], App: [] } }, config)
  assert.deepEqual(plan.map(a => a.action), ['create-input'])
  assert.equal(plan[0].inputName, 'App window')
})

test('an input that exists elsewhere is added to the scene, and an existing one with other settings is left alone', () => {
  const plan = planSetup({ scenes: ['Terminal', 'App', 'Screen'], inputs: [{ inputName: 'Terminal window', inputKind: 'screen_capture' }, { inputName: 'App window', inputKind: 'browser_source' }, { inputName: 'Display', inputKind: 'screen_capture' }], items: { Terminal: ['Terminal window'], App: [], Screen: ['Display'] } }, config)
  assert.deepEqual(plan.map(a => [a.action, a.sceneName, a.inputName]), [['add-item', 'App', 'App window']])
  assert.match(plan[0].note, /is a browser_source, not a window capture: left as it is/)
})

test('the plan only ever creates: no remove and no settings change, and apply sends only create requests', async () => {
  const plan = planSetup({ scenes: [], inputs: [], items: {} }, config)
  assert.ok(plan.every(a => ['create-scene', 'create-input', 'add-item'].includes(a.action)))
  const sent = []
  await applySetup(async reqs => { sent.push(...reqs.map(r => r[0])); return reqs.map(() => ({})) }, [...plan, { action: 'add-item', sceneName: 'App', inputName: 'App window' }])
  assert.deepEqual([...new Set(sent)].sort(), ['CreateInput', 'CreateScene', 'CreateSceneItem'])
})
