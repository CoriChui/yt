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

/** The report's key=value lines. The first value of each key wins. */
export function parseKv(text) {
  const kv = {}
  for (const line of String(text).split('\n')) {
    const i = line.indexOf('=')
    if (i > 0 && !(line.slice(0, i) in kv)) kv[line.slice(0, i)] = line.slice(i + 1)
  }
  return kv
}

/**
 * This run's timeline names, with the date and time to the second: Resolve will not import a timeline
 * under a name the project already has, so fixed names made a second run in yt-smoke fail.
 */
export function smokeNames(now = new Date()) {
  const p2 = (n) => String(n).padStart(2, '0')
  const stamp = `${now.getFullYear()}-${p2(now.getMonth() + 1)}-${p2(now.getDate())} ${p2(now.getHours())}:${p2(now.getMinutes())}:${p2(now.getSeconds())}`
  return { landscape: `yt smoke ${stamp}`, vertical: `yt smoke vertical ${stamp}` }
}

const vFixes = {
  blocks: 'a vertical Short timeline cannot be made or rendered this way; this blocks Shorts, so stop and tell the lead',
  import: 'the vertical import failed before any size or rate was checked; look at the timelines in yt-smoke, then run the check again (this alone does not show Shorts are blocked)',
  error: 'the vertical check stopped on a Resolve error after the import; read the error, then run the check again',
  render: 'Resolve did not render the vertical timeline; look at the Deliver page render queue in yt-smoke, then run the check again',
}
const vFail = (detail, why) => ({ name: 'resolve smoke vertical', level: 'fail', detail, fix: vFixes[why] })

/**
 * Judge the vertical case: the timeline Resolve made from a 1080x1920 30 fps FCPXML over a 60 fps clip,
 * and the file it rendered. Resolve renders at the timeline's own rate (it ignores a render frame rate),
 * so the file must come out at the timeline's fps. render: what ffprobe saw, or null when there is none.
 */
export function judgeVertical(kv, render, { width = 1080, height = 1920, fps = 30, timelineName = null } = {}) {
  // the project guard refused, or the script stopped before the vertical case: nothing was judged, so nothing blocks
  if (!Object.keys(kv).some((k) => k.startsWith('v_'))) {
    return { name: 'resolve smoke vertical', level: 'warn', detail: `the vertical check did not run${kv.error ? `: ${kv.error}` : ' (the report has no vertical section)'}`, fix: 'open the project yt-smoke in Resolve (File > Project Manager), stop playback, and run the check again' }
  }
  if (kv.v_error) return vFail(`Resolve said: ${kv.v_error}`, kv.v_timeline ? 'error' : 'import')
  if (timelineName && kv.v_timeline !== timelineName) return vFail(`Resolve named the vertical timeline "${kv.v_timeline ?? ''}", not "${timelineName}"`, 'import')
  const fw = Number(kv.v_width_final)
  const fh = Number(kv.v_height_final)
  if (fw !== width || fh !== height) return vFail(`Resolve made the vertical timeline ${kv.v_width_final ?? '?'}x${kv.v_height_final ?? '?'}, not ${width}x${height}`, 'blocks')
  if (Number(kv.v_fps) !== fps) return vFail(`the vertical timeline is ${kv.v_fps ?? '?'} fps, not ${fps}`, 'blocks')
  if (!render) return vFail(`no render file came out of Resolve (v_render=${kv.v_render ?? 'none'})`, 'render')
  if (Math.abs(render.fps - fps) > 0.01) return vFail(`the vertical timeline rendered at ${render.fps} fps, not ${fps}`, 'blocks')
  if (render.width !== width || render.height !== height) return vFail(`the vertical timeline rendered at ${render.width}x${render.height}, not ${width}x${height}`, 'blocks')
  const how = kv.v_size_set === 'yes' ? 'needed custom timeline settings' : "kept the XML's size"
  return { name: 'resolve smoke vertical', level: 'ok', detail: `vertical ${width}x${height} at ${fps} fps imported (${how}) and rendered at ${fps} fps` }
}

/** Width, height and frame rate of a file's first video stream, or null when there is no file or ffprobe cannot read it. */
export function probeRender(file, run = spawnSync) {
  if (!file) return null
  const r = run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,r_frame_rate', '-of', 'json', file], { encoding: 'utf8' })
  if (r.status !== 0) return null
  try {
    const s = JSON.parse(String(r.stdout)).streams?.[0]
    if (!s) return null
    const [n, d] = String(s.r_frame_rate).split('/').map(Number)
    return { width: s.width, height: s.height, fps: d ? n / d : n }
  } catch { return null }
}

/**
 * Judge the smoke report text. pinned: config resolve.pinnedVersion, or null. timelineName: the name
 * this run asked for, or null; a timeline Resolve named differently is not the one this run imported.
 */
export function judgeSmoke(text, pinned = null, timelineName = null) {
  const kv = parseKv(text)
  if (kv.smoke !== 'ran') return fail('the Lua script did not run', 'run yt cut install-resolve, restart Resolve once, and try again')
  if (kv.error) return fail(`Resolve said: ${kv.error}`)
  if (timelineName && kv.timeline !== timelineName) return fail(`Resolve named the imported timeline "${kv.timeline ?? ''}", not "${timelineName}"`, 'look at the timelines in yt-smoke, then run the check again')
  if (kv.items !== '1') return fail(`the fixture imported ${kv.items ?? 'no'} clips, not 1`)
  const v = kv.version ?? 'unknown'
  if (pinned && v !== pinned && !v.startsWith(pinned + '.')) return fail(`Resolve ${v} imported the fixture, but resolve.pinnedVersion is ${pinned}`, 'set resolve.pinnedVersion to this version once you trust it, or go back to the pinned one')
  return ok(`Lua script ran on Resolve ${v}: one clip imported into the project ${kv.project}${pinned ? `, matches the pin ${pinned}` : ' (no resolve.pinnedVersion set)'}`)
}

/**
 * A one-second black clip at clipFps and the FCPXML that places it once in a sequence of the given size
 * and fps. The default call makes the landscape fixture (smoke-clip.mp4, smoke.fcpxml). Returns { fcpxml, media }.
 */
export function makeFixture(dir, run = (cmd, args) => spawnSync(cmd, args), { width = 320, height = 180, fps = 25, clipFps = fps, name = 'smoke' } = {}) {
  fs.mkdirSync(dir, { recursive: true })
  const media = path.join(dir, `${name}-clip.mp4`)
  if (!fs.existsSync(media)) {
    const r = run('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', `color=c=black:s=${width}x${height}:r=${clipFps}:d=1`, '-pix_fmt', 'yuv420p', '-an', media])
    if (r.status !== 0) throw new Error(`ffmpeg could not make the fixture clip: ${String(r.stderr ?? r.error ?? '')}`)
  }
  const cut = readCut({ name, media: { A: media }, beats: [{ label: 'smoke', src: 'A', in: 0, dur: 1 }] }, { config: { timeline: { fps, width, height } } })
  const { xml } = buildFcpxml(cut, { A: { width, height, fps: clipFps, durationSec: 1, audioChannels: 0 } })
  const fcpxml = path.join(dir, `${name}.fcpxml`)
  fs.writeFileSync(fcpxml, xml)
  return { fcpxml, media }
}

/**
 * Run the smoke test on the real Resolve: the landscape fixture, then in the same task a vertical
 * Short timeline at the Shorts rate (30 fps) over a 60 fps clip, rendered. Returns [landscape check, vertical check].
 */
export async function runSmoke(config, { install, deps = null, probe = probeRender, now = new Date() }) {
  const names = smokeNames(now)
  const sh = config.shorts ?? {}
  const size = { width: sh.size?.width ?? 1080, height: sh.size?.height ?? 1920, fps: sh.fps ?? 30 }
  // the project's footage rate: a Short's timeline is its own 30 fps over 60 fps recordings (owner, 2026-11-16)
  const clipFps = 60
  const both = (c) => [c, { ...c, name: 'resolve smoke vertical' }]
  let fixture
  let vFixture
  // the App Store Resolve reads and writes only inside ~/Movies, so both fixtures and the render go there
  // (from the cache folder Resolve could not read the landscape fixture and handed back the current timeline)
  const renderDir = path.join(config.paths.outputBase, 'resolve-smoke')
  const renderName = 'yt-smoke-vertical'
  try {
    fixture = makeFixture(renderDir)
    vFixture = makeFixture(renderDir, undefined, { width: size.width, height: size.height, fps: size.fps, clipFps, name: 'smoke-vertical' })
  } catch (e) { return both(fail(e.message)) }
  const renders = () => fs.readdirSync(renderDir).filter((f) => f.startsWith(renderName)).map((f) => path.join(renderDir, f))
  for (const f of renders()) fs.rmSync(f, { force: true })
  const report = path.join(config.paths.outputBase, 'smoke-report.txt')
  const d = deps ?? realDeps(machine, report)
  if (!deps) install(config)
  const vertical = { fcpxml: vFixture.fcpxml, timelineName: names.vertical, width: size.width, height: size.height, fps: size.fps, clipFps, renderDir, renderName }
  const r = await runTask({ task: 'smoke', luaFile: 'smoke.lua', spec: { fcpxml: fixture.fcpxml, timelineName: names.landscape, project: 'yt-smoke', report, vertical }, config, waitSec: config.resolve.waitSec }, d)
  if (!r.ok) return both(fail(r.why))
  const newest = renders().sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0]
  const render = probe(newest ?? null)
  return [judgeSmoke(r.text, config.resolve.pinnedVersion ?? null, names.landscape), judgeVertical(parseKv(r.text), render, { ...size, timelineName: names.vertical })]
}
