// yt channel link: adds the channel-rules import line to a video folder's instructions file. planLink reads, applyLink
// writes; applyLink only inserts the one line, so every other byte of the file stays as it was.
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { channelId } from '../../core/lib/channel.mjs'
import { FOUNDATION_ROOT, rtPaths } from '../../core/lib/foundation.mjs'

/** A folder can't be linked: its video.json names a channel that doesn't exist. The message starts with the folder. */
export class LinkError extends Error {
  constructor(message) {
    super(message)
    this.name = 'LinkError'
  }
}

/** The import line for one channel's rules file. */
export const rulesImportLine = (foundationRoot, id) => `@${join(foundationRoot, 'channels', id, 'rules.md')}`

/** True when some line of the instructions text imports channels/<id>/rules.md. */
export const hasRulesImport = (text, id) => text.split('\n').some(l => l.startsWith('@') && l.includes(`channels/${id}/rules.md`))

/**
 * The folders whose instructions file lacks their channel's rules import: [{ dir, file, add, after }]. `add` is the line
 * to insert, `after` the 0-based index of the foundation AGENTS.md line it goes under. The channel comes from each
 * folder's video.json (none means the default channel); an unknown channel throws a LinkError naming the folder. A folder
 * with no video.json, no instructions file or no foundation import line is passed to `skip(dir, reason)` and left out.
 */
export function planLink(videoDirs, { readFile = (f) => readFileSync(f, 'utf8'), exists = existsSync, foundationRoot = FOUNDATION_ROOT, instructionsFileName = rtPaths().instructionsFileName, skip = () => {} } = {}) {
  const plan = []
  const foundationLine = `@${join(foundationRoot, 'AGENTS.md')}`
  for (const dir of videoDirs) {
    const file = join(dir, instructionsFileName)
    if (!exists(join(dir, 'video.json'))) { skip(dir, 'no video.json'); continue }
    if (!exists(file)) { skip(dir, `no ${instructionsFileName}`); continue }
    let id
    try {
      id = channelId(JSON.parse(readFile(join(dir, 'video.json'))), { foundationRoot })
    } catch (e) {
      throw new LinkError(`${dir}: ${e.message}`)
    }
    const text = readFile(file)
    if (hasRulesImport(text, id)) continue
    const after = text.split('\n').indexOf(foundationLine)
    if (after < 0) { skip(dir, `no ${foundationLine} line to put the import under`); continue }
    plan.push({ dir, file, add: rulesImportLine(foundationRoot, id), after })
  }
  return plan
}

/** Writes each planned file: the one line goes in under the foundation line, nothing else changes. */
export function applyLink(plan, { readFile = (f) => readFileSync(f, 'utf8'), writeFile = writeFileSync } = {}) {
  for (const p of plan) {
    const lines = readFile(p.file).split('\n')
    lines.splice(p.after + 1, 0, p.add)
    writeFile(p.file, lines.join('\n'))
  }
}
