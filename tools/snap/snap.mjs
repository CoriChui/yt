#!/usr/bin/env node
// yt snap <label> [files...]              copy the contract files (cut, motion, brief, editor-notes, voice-draft, packaging
//                                         and hook candidates; only those that exist) or the named files into
//                                         .history/<time>-<label>/ with a manifest. Run it before you rewrite one.
// yt snap list [--file <path>]            the snapshots, newest first
// yt snap diff <snapshot> <file>          unified diff of the snapshot's file against the file now
// yt snap restore <snapshot> [files...]   put the snapshot's files back; what is there now is snapshotted first
//                                         (before-restore-<label>), so a restore can be undone
// yt snap import-siblings [--apply]       one-off: turn old <name>.before-<label>.<ext> / <name>.old-...-<label>.<ext> files
//                                         into snapshots (copies; the originals stay). Without --apply it only lists.
// <snapshot> is its full id, a label ("before-c108", the newest with that label) or an id prefix.
// .history/ is ignored by git in a video made with yt init.
import { fileURLToPath } from 'node:url'

import { resolveProjectRoot } from '../core/lib/project.mjs'
import { diffSnap, importSiblings, listSnaps, restoreSnap, takeSnap } from './lib/snap.mjs'

const die = (m, code = 2) => { console.error(`yt snap: ${m}`); process.exit(code) }

export function main(argv) {
  let root
  try { root = resolveProjectRoot({ cwd: process.cwd(), env: process.env }) } catch (e) { die(e.message) }
  const [sub, ...rest] = argv
  if (!sub || sub === '--help' || sub === '-h') die('usage: yt snap <label> [files...] | list | diff <snapshot> <file> | restore <snapshot> [files...] | import-siblings [--apply]')
  try {
    if (sub === 'list') {
      const i = rest.indexOf('--file')
      const snaps = listSnaps(root, { file: i >= 0 ? rest[i + 1] : null })
      if (!snaps.length) return console.log('no snapshots yet (yt snap <label>)')
      for (const s of snaps) console.log(`${s.id}${s.imported ? '  (imported)' : ''}  ${s.files.map((f) => f.path).join(', ')}`)
    } else if (sub === 'diff') {
      if (rest.length !== 2) die('usage: yt snap diff <snapshot> <file>')
      const d = diffSnap(root, rest[0], rest[1])
      console.log(d || `${rest[1]} is the same as in ${rest[0]}`)
    } else if (sub === 'restore') {
      if (!rest.length) die('usage: yt snap restore <snapshot> [files...]')
      const r = restoreSnap(root, rest[0], rest.slice(1))
      console.log(`restored ${r.restored.join(', ')}${r.undo ? `; what was there is in ${r.undo}` : ''}`)
    } else if (sub === 'import-siblings') {
      const apply = rest.includes('--apply')
      const r = importSiblings(root, { apply })
      if (!r.plan.length) return console.log('nothing to import: no sibling backups of the contract files')
      for (const g of r.plan) console.log(`${g.label}: ${g.items.map((i) => i.file).join(', ')}${g.done ? '  (already imported)' : ''}`)
      console.log(apply ? `imported ${r.made.length} snapshots; the originals are untouched` : 'dry run: add --apply to import them')
    } else {
      const r = takeSnap(root, sub, rest)
      console.log(r.id ? `snapshot ${r.id}: ${r.files.map((f) => f.path).join(', ')}` : 'nothing to snapshot: no contract file exists yet')
    }
  } catch (e) {
    die(e.message)
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2))
