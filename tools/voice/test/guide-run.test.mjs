import assert from 'node:assert/strict'
import test from 'node:test'

import { guideCommand, GUIDE_SCRIPT, guideInstalled, guidePythonOf, runGuide } from '../lib/guide-run.mjs'

test('the guide command runs guide.py isolated, with the voice and the guide Python on the path', () => {
  const c = guideCommand({ guidePython: '/x/venv/bin/python', list: '/t/lines.json', outDir: '/t/out', pronFile: '/t/pron.json', voice: 'am_liam' })
  assert.equal(c.cmd, '/x/venv/bin/python')
  assert.deepEqual(c.args, ['-I', GUIDE_SCRIPT, '/t/lines.json', '/t/out', '--pronounce', '/t/pron.json', '--voice', 'am_liam'])
  assert.equal(c.env.VIRTUAL_ENV, '/x/venv')
  assert.ok(c.env.PATH.startsWith('/x/venv/bin:'))
})

test('no pronounce file means no --pronounce argument', () => {
  const c = guideCommand({ guidePython: '/x/venv/bin/python', list: 'l', outDir: 'o' })
  assert.equal(c.args.includes('--pronounce'), false)
  assert.equal(c.args.at(-1), 'am_liam')
})

test('the guide Python comes from voice.booth.guidePython, with ~ expanded, or the default', () => {
  assert.equal(guidePythonOf({ voice: { booth: { guidePython: '/a/python' } } }), '/a/python')
  assert.match(guidePythonOf({}), /Library\/Caches\/yt\/voice\/tts\/bin\/python$/)
  assert.equal(guideInstalled('/nope/python'), false)
  assert.equal(guideInstalled(null), false)
  assert.equal(guideInstalled(process.execPath), true)
})

test('runGuide reads the JSON lines a run prints and rejects on a bad exit', async () => {
  const ok = await runGuide({ cmd: process.execPath, args: ['-e', 'console.log(JSON.stringify({n:1,dur:2}));console.log("noise");console.log(JSON.stringify({done:true}))'], env: process.env })
  assert.deepEqual(ok, [{ n: 1, dur: 2 }, { done: true }])
  await assert.rejects(runGuide({ cmd: process.execPath, args: ['-e', 'console.error("no model");process.exit(3)'], env: process.env }), /the guide voice failed: no model/)
  await assert.rejects(runGuide({ cmd: '/nope/python', args: [], env: process.env }), /could not run/)
})
