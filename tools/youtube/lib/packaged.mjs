// What yt youtube upload-private sends, read from the video folder: the checked export and the packaging that passed.
// It runs yt packaging check itself and refuses on a problem, so nothing unchecked can go up.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { listConfig, shortOf } from '../../core/lib/short.mjs'
import { currentExport } from '../../export/lib/current.mjs'
import { SHORT_PACKAGING, shortDescription } from '../../packaging/lib/short.mjs'

const YT = fileURLToPath(new URL('../../yt/yt.mjs', import.meta.url))

const check = (root, args) => spawnSync(process.execPath, [YT, 'packaging', 'check', ...args], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 24 })

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (e) {
    throw new Error(`could not read ${file}: ${e.message}`)
  }
}

/**
 * { file, st, title, description, synthetic, config }. list: a Short's cut.json, or null for the video itself.
 * Throws when the packaging check or the export is not clean. runCheck is injectable for tests.
 */
export function packagedUpload({ root, config: videoConfig, list = null, runCheck = check }) {
  const cutFile = path.resolve(root, list ?? 'cut.json')
  const short = list ? shortOf(cutFile, root) : null
  if (list && !short) throw new Error(`${list} is not a Short's cut list (shorts/<name>/cut.json)`)
  const config = short ? listConfig(videoConfig, { root, file: cutFile }) : videoConfig
  const r = runCheck(root, list ? [cutFile] : [])
  if (r.status !== 0) throw new Error(`yt packaging check did not pass, so nothing goes up: ${String(r.stdout || r.stderr || '').trim().split('\n').slice(0, 4).map((l) => l.trim()).join('; ')}`)
  const { problem, record } = currentExport({ root, config, raw: readJson(cutFile), file: cutFile })
  if (problem) throw new Error(problem)
  const st = fs.statSync(record.file)
  if (short) {
    const doc = readJson(path.join(short.dir, SHORT_PACKAGING))
    return { file: record.file, st, title: doc.title, description: shortDescription(doc), synthetic: doc.synthetic?.answer, config }
  }
  const dir = path.join(root, 'packaging')
  const up = readJson(path.join(dir, 'upload.json'))
  const desc = path.resolve(dir, up.description ?? 'description.md')
  const inside = path.relative(fs.realpathSync(root), fs.realpathSync(desc))
  if (inside.startsWith('..') || path.isAbsolute(inside)) throw new Error(`upload.json's description ${desc} is outside the video folder ${root}; keep it inside`)
  return { file: record.file, st, title: up.title, description: fs.readFileSync(desc, 'utf8'), synthetic: up.synthetic?.answer, config }
}
