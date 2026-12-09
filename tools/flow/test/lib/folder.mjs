// A throwaway video folder for the flow tests, from a fixture or from nothing. Its path has a space in it on purpose.
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { deepMerge, loadConfig } from '../../../core/lib/project.mjs'
import { approve } from '../../../storyboard/lib/approval.mjs'
import { cutHash } from '../../../roughcut/lib/cut-hash.mjs'
import { readStages } from '../../lib/stages.mjs'

export const FIXTURES = new URL('../../fixtures/', import.meta.url)

export function folder(t, fx = {}) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'yt flow ')))
  t?.after?.(() => rmSync(base, { recursive: true, force: true }))
  const root = join(base, 'my video')
  const output = join(base, 'out put')
  const config = deepMerge(structuredClone(loadConfig(null).config), { ...fx.config, paths: { output } })
  const f = {
    base, root, output, config,
    /** Writes a file of the video folder; at is its time. */
    put(path, text, at) { return write(join(root, path), text, at) },
    rm(path) { rmSync(join(root, path), { recursive: true, force: true }) },
    out(path, text, at) { return write(join(output, path), text, at) },
    read: (path) => JSON.parse(readFileSync(join(root, path), 'utf8')),
    approve(cut, at = '2026-11-30T12:00:00.000Z') {
      return approve(root, cut, 'yes', { config, record: { hash: cutHash(cut, { motion: null, fps: config.timeline.fps }) }, now: () => new Date(at) })
    },
    hash: (cut) => cutHash(cut, { motion: null, fps: config.timeline.fps }),
    stages(more = {}) { return readStages({ root, config, now: Date.parse('2026-12-01T00:00:00Z'), rulesDir: null, ...more }) },
    stage(id, more) { return f.stages(more).find((s) => s.id === id) },
    recordedAt(iso) { f.out('state/rec.log', `2026-01-01T00:00:00.000Z rec: recording stopped, /x/old.mp4\n${iso} rec: recording stopped, /x/a.mp4\n`) },
  }
  mkdirSync(root, { recursive: true })
  mkdirSync(output, { recursive: true })
  for (const [p, text] of Object.entries(fx.files ?? {})) f.put(p, text, fx.times?.[p] ?? '2026-11-20T00:00:00Z')
  for (const [p, text] of Object.entries(fx.output ?? {})) f.out(p, text, '2026-11-20T00:00:00Z')
  if (fx.approve) f.approve(f.read('cut.json'))
  if (fx.approveOther) f.approve({ beats: f.read('cut.json').beats.map((b) => ({ ...b, placeholder: b.placeholder + 1 })) })
  return f
}

export const fixture = (t, name) => folder(t, JSON.parse(readFileSync(new URL(`${name}.json`, FIXTURES), 'utf8')))

function write(file, text, at) {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, typeof text === 'string' ? text : JSON.stringify(text, null, 2))
  if (at) utimesSync(file, new Date(at), new Date(at))
  return file
}
