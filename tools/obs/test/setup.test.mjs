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
  assert.deepEqual(plan[5].inputSettings, { type: 0, show_cursor: false })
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

test('the default scene and input names start with yt, so setup never adds into a scene the owner already has', async () => {
  const { loadConfig } = await import('../../core/lib/project.mjs')
  const { config } = loadConfig(null)
  for (const [name, scene] of Object.entries(config.recording.scenes)) {
    assert.match(name, /^yt /, name)
    assert.match(scene.input, /^yt /, scene.input)
  }
  assert.match(config.recording.liveScene, /^yt /)
  // the owner's own "Terminal" scene with its own capture: setup plans only the yt scene and its input
  const plan = planSetup({ scenes: ['Terminal'], inputs: [{ inputName: 'Recording window', inputKind: 'screen_capture' }], items: { Terminal: ['Recording window'] } }, config)
  assert.ok(plan.every(a => a.sceneName.startsWith('yt ')), JSON.stringify(plan))
})

test('scene names match without case, as resolveScene does, so setup never makes a second scene', async () => {
  const plan = planSetup({ scenes: ['terminal', 'APP', 'Screen'], inputs: [{ inputName: 'Terminal window', inputKind: 'screen_capture' }, { inputName: 'App window', inputKind: 'screen_capture' }, { inputName: 'Display', inputKind: 'screen_capture' }], items: { terminal: ['Terminal window'], APP: [], Screen: ['Display'] } }, config)
  assert.deepEqual(plan.map(a => [a.action, a.sceneName, a.inputName]), [['add-item', 'APP', 'App window']])
  const { readObsState } = await import('../lib/setup.mjs')
  const asked = []
  const obs = async reqs => reqs.map(([type, data]) => {
    if (type === 'GetSceneList') return { scenes: [{ sceneName: 'terminal' }] }
    if (type === 'GetInputList') return { inputs: [] }
    asked.push(data.sceneName)
    return { sceneItems: [{ sourceName: 'Terminal window' }] }
  })
  const state = await readObsState(obs, config)
  assert.deepEqual(asked, ['terminal'])
  assert.deepEqual(state.items, { terminal: ['Terminal window'] })
})

test('a display input gets the main display uuid and no cursor', () => {
  const uuid = '11111111-2222-3333-4444-555555555555'
  const plan = planSetup({ scenes: [], inputs: [], items: {} }, config, { displayUuid: uuid })
  const input = plan.find(a => a.action === 'create-input' && a.inputName === 'Display')
  assert.deepEqual(input.inputSettings, { type: 0, show_cursor: false, display_uuid: uuid })
  assert.equal(input.note, undefined)
  const win = plan.find(a => a.inputName === 'Terminal window')
  assert.equal(win.inputSettings.display_uuid, undefined)
})

test('without a display uuid the plan says the capture would record black', () => {
  const plan = planSetup({ scenes: [], inputs: [], items: {} }, config)
  const input = plan.find(a => a.inputName === 'Display')
  assert.match(input.note, /record black/)
  assert.equal(input.inputSettings.display_uuid, undefined)
})

test('displayUuid reads the swift script output, and is null when it fails', async () => {
  const { displayUuid, needsDisplayUuid } = await import('../lib/setup.mjs')
  const uuid = '11111111-2222-3333-4444-555555555555'
  assert.equal(displayUuid(() => ({ status: 0, stdout: `${uuid}\n` })), uuid)
  assert.equal(displayUuid(() => ({ status: 1, stdout: '' })), null)
  assert.equal(displayUuid(() => ({ status: 0, stdout: 'garbage' })), null)
  const plan = planSetup({ scenes: [], inputs: [], items: {} }, config)
  assert.equal(needsDisplayUuid(plan, config), true)
  assert.equal(needsDisplayUuid(plan.filter(a => a.inputName !== 'Display'), config), false)
})
