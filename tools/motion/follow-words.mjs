// yt motion follow-words [motion.json] [--write]
//   Name tags anchored to a voice word (a mark's `word: { beat, phrase, offset? }`) are put back on the word after a
//   retime. Without --write it only says what would move. Shots whose marks moved need a render again (yt motion render --only).
import fs from 'node:fs'
import path from 'node:path'

import { followWords, shotStarts } from './lib/follow-words.mjs'

/** Returns true when every anchored mark could be placed. */
export async function main(argv) {
  const write = argv.includes('--write')
  const file = argv.find((a) => !a.startsWith('--'))
  const { loadTimelineLines } = await import('../voice/edit.mjs')
  const ctx = await loadTimelineLines()
  const motionFile = file ? path.resolve(file) : path.join(ctx.root, 'motion.json')
  if (!fs.existsSync(motionFile)) throw new Error(`no motion list at ${motionFile}`)
  const list = JSON.parse(fs.readFileSync(motionFile, 'utf8'))
  const starts = shotStarts(ctx.read, ctx.starts, list.shots ?? [])
  const r = followWords({ shots: list.shots ?? [], lines: ctx.lines, startOf: (_s, i) => starts[i] })
  const anchored = (list.shots ?? []).flatMap((s) => (s.props?.marks ?? []).filter((m) => m?.word)).length
  for (const c of r.changes) console.log(`${c.shot} "${c.label}": at ${c.from} -> ${c.to}`)
  for (const p of r.problems) console.log(`not placed: ${p}`)
  if (!anchored) console.log('no mark has a word anchor (marks[].word = { beat, phrase }), nothing to follow')
  else if (!r.changes.length) console.log(`${anchored} anchored marks, all on their words`)
  if (r.stale.length) {
    if (write) {
      fs.writeFileSync(motionFile, `${JSON.stringify({ ...list, shots: r.shots }, null, 2)}\n`)
      console.log(`wrote ${motionFile}`)
    } else console.log('motion.json not changed; run again with --write to apply')
    console.log(`render again: yt motion render --only ${r.stale.join(',')}`)
  }
  return r.problems.length === 0
}
