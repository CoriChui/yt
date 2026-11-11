// The Resolve smoke test behind `yt doctor --resolve-smoke`. It imports a one-clip fixture into a
// throwaway Resolve project and judges the report the Lua script wrote. It runs only when the owner
// asks with the flag; npm test never touches Resolve (the judge and the fixture are tested alone).
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { readCut } from '../../roughcut/lib/cut.mjs'
import { buildFcpxml } from '../../roughcut/lib/fcpxml.mjs'
import { machine } from '../../roughcut/lib/resolve-click.mjs'
import { realDeps, runTask } from '../../roughcut/lib/resolve-task.mjs'

const ok = (detail) => ({ name: 'resolve smoke', level: 'ok', detail })
const fail = (detail, fix) => ({ name: 'resolve smoke', level: 'fail', detail, fix })

/** Judge the smoke report text. pinned: config resolve.pinnedVersion, or null. */
export function judgeSmoke(text, pinned = null) {
  const kv = {}
  for (const line of String(text).split('\n')) {
    const i = line.indexOf('=')
    if (i > 0 && !(line.slice(0, i) in kv)) kv[line.slice(0, i)] = line.slice(i + 1)
  }
  if (kv.smoke !== 'ran') return fail('the Lua script did not run', 'run yt cut install-resolve, restart Resolve once, and try again')
  if (kv.error) return fail(`Resolve said: ${kv.error}`)
  if (kv.items !== '1') return fail(`the fixture imported ${kv.items ?? 'no'} clips, not 1`)
  const v = kv.version ?? 'unknown'
  if (pinned && v !== pinned && !v.startsWith(pinned + '.')) return fail(`Resolve ${v} imported the fixture, but resolve.pinnedVersion is ${pinned}`, 'set resolve.pinnedVersion to this version once you trust it, or go back to the pinned one')
  return ok(`Lua script ran on Resolve ${v}: one clip imported into the project ${kv.project}${pinned ? `, matches the pin ${pinned}` : ' (no resolve.pinnedVersion set)'}`)
}

/** A one-second black clip and the FCPXML that places it once. Returns { fcpxml, media }. */
export function makeFixture(dir, run = (cmd, args) => spawnSync(cmd, args)) {
  fs.mkdirSync(dir, { recursive: true })
  const media = path.join(dir, 'smoke-clip.mp4')
  if (!fs.existsSync(media)) {
    const r = run('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=320x180:r=25:d=1', '-pix_fmt', 'yuv420p', '-an', media])
    if (r.status !== 0) throw new Error(`ffmpeg could not make the fixture clip: ${String(r.stderr ?? r.error ?? '')}`)
  }
  const cut = readCut({ name: 'smoke', media: { A: media }, beats: [{ label: 'smoke', src: 'A', in: 0, dur: 1 }] }, { config: { timeline: { fps: 25, width: 320, height: 180 } } })
  const { xml } = buildFcpxml(cut, { A: { width: 320, height: 180, fps: 25, durationSec: 1, audioChannels: 0 } })
  const fcpxml = path.join(dir, 'smoke.fcpxml')
  fs.writeFileSync(fcpxml, xml)
  return { fcpxml, media }
}

/** Run the smoke test on the real Resolve. Returns one doctor check. */
export async function runSmoke(config, { cacheDir, install, deps = null }) {
  const dir = path.join(cacheDir, 'resolve-smoke')
  let fixture
  try { fixture = makeFixture(dir) } catch (e) { return fail(e.message) }
  const report = path.join(config.paths.outputBase, 'smoke-report.txt')
  const d = deps ?? realDeps(machine, report)
  if (!deps) install(config)
  const r = await runTask({ task: 'smoke', luaFile: 'smoke.lua', spec: { fcpxml: fixture.fcpxml, timelineName: 'yt smoke', project: 'yt-smoke', report }, config, waitSec: config.resolve.waitSec }, d)
  if (!r.ok) return fail(r.why)
  return judgeSmoke(r.text, config.resolve.pinnedVersion ?? null)
}
