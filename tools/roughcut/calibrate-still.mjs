// yt cut calibrate-still [--labels file]
//
// Reruns the still-picture calibration: each labelled clip's stillest 3 s window, measured on the whole
// frame (the old rule) and on what is on screen (the rule the QA gate uses), and the range of limits that
// calls every clip right. Labels: --labels, else <video>/qa/still-labels.json ([{ file, label: "still" |
// "moving", from?, to? }], files relative to the video folder), else the built-in labelled set. It writes
// nothing (the built-in clips go to a temp folder that is removed): a new limit goes into config by hand, with the owner, and stays provisional until real clips
// from the channel are in the set.
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'

import { calibrate, minWindowShare, readGray } from './lib/still.mjs'
import { makeStillSet } from './lib/still-set.mjs'

const pct = (x) => `${(x * 100).toFixed(2)}%`

export function main(args, { root, config }) {
  const i = args.indexOf('--labels')
  const labelsFile = i >= 0 ? resolve(args[i + 1] ?? '') : root && existsSync(join(root, 'qa', 'still-labels.json')) ? join(root, 'qa', 'still-labels.json') : null
  let clips
  let tmp = null
  if (labelsFile) {
    const list = JSON.parse(readFileSync(labelsFile, 'utf8'))
    if (!Array.isArray(list) || !list.every((c) => c?.file && ['still', 'moving'].includes(c.label))) throw new Error(`${labelsFile}: a list of { file, label: "still" | "moving" }`)
    clips = list.map((c) => ({ ...c, name: basename(c.file), file: resolve(root ?? '.', c.file) }))
    console.log(`labels: ${labelsFile}`)
  } else {
    tmp = mkdtempSync(join(tmpdir(), 'yt-still-set-'))
    clips = makeStillSet(tmp)
    console.log('labels: the built-in labelled set')
  }
  const sp = config.qa.stillPicture
  const opts = { sec: sp.maxSec, level: config.qa.inBeat.changedLevel, contentLevel: sp.contentLevel, minContentShare: sp.minContentShare }
  const rows = clips.map((c) => {
    const g = readGray(c.file, config.qa.inBeat, { from: c.from ?? null, to: c.to ?? null })
    return { name: c.name, label: c.label, frame: minWindowShare(g, { ...opts, measure: 'frame' }), content: minWindowShare(g, { ...opts, measure: 'content' }) }
  })
  const w = Math.max(4, ...rows.map((r) => r.name.length))
  console.log(`${'clip'.padEnd(w)}  label   frame    content`)
  for (const r of rows) console.log(`${r.name.padEnd(w)}  ${r.label.padEnd(6)}  ${pct(r.frame).padStart(7)}  ${pct(r.content).padStart(7)}`)
  const c = calibrate(rows)
  const line = (key, limit) => {
    const r = c[key]
    if (!r) return `${key}: still and moving clips overlap, no limit calls them all right (limit now ${pct(limit)})`
    return `${key}: still at or below ${pct(r[0])}, moving from ${pct(r[1])} (limit now ${pct(limit)}: ${r[0] < limit && limit < r[1] ? 'inside' : 'outside'})`
  }
  console.log(line('frame', sp.area))
  console.log(line('content', sp.contentArea))
  if (tmp) rmSync(tmp, { recursive: true, force: true })
  return true
}
