// The phrase bank: real spoken lines, each with the situation it was said in. The script writer reads all of it, so it prints in
// numbered parts that end in a marker with a code; the draft hands the codes back and yt voice lint sees a part that was skipped.
// The bank itself is not in the repo: its quotes name vendors. It lives in the channel's data folder, or at config voice.bank.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { expandHome } from '../../core/lib/project.mjs'

const flat = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()

export function bankFile(config) {
  if (config.voice?.bank) return expandHome(config.voice.bank)
  return join(config.paths.outputBase, 'channels', config.channel.id, 'voice', 'bank.json')
}

/** The entries, each with a key by its place in the file (b001, b002, ...). Throws one clear line. */
export function loadBank(file) {
  if (!existsSync(file)) throw new Error(`no phrase bank at ${file}`)
  let list
  try {
    list = JSON.parse(readFileSync(file, 'utf8'))
  } catch (e) {
    throw new Error(`could not read the phrase bank ${file}: ${e.message}`)
  }
  if (!Array.isArray(list) || !list.length) throw new Error(`${file} is not a list of entries`)
  return list.map((e, i) => {
    if (!flat(e?.quote)) throw new Error(`${file}: entry ${i + 1} has no quote`)
    return { ...e, key: `b${String(i + 1).padStart(3, '0')}`, quote: flat(e.quote), situation: flat(e.situation) || 'other' }
  })
}

const line = (e) => {
  const about = [e.means, e.tone, e.channel].map(flat).filter(Boolean).join('; ')
  return `${e.key} [${e.situation}] "${e.quote}"${about ? ` (${about})` : ''}`
}

/** The whole bank in parts of at most maxBytes (an entry is never split): [{ n, of, code, text }]. */
export function bankParts(entries, maxBytes = 24000) {
  const bodies = []
  let cur = []
  let size = 0
  for (const e of entries) {
    const l = line(e)
    const bytes = Buffer.byteLength(l) + 1
    if (cur.length && size + bytes > maxBytes) {
      bodies.push(cur.join('\n'))
      cur = []
      size = 0
    }
    cur.push(l)
    size += bytes
  }
  if (cur.length) bodies.push(cur.join('\n'))
  return bodies.map((body, i) => {
    const code = createHash('sha256').update(body).digest('hex').slice(0, 6)
    return { n: i + 1, of: bodies.length, code, text: `${body}\n-- end of part ${i + 1} of ${bodies.length}, code ${code} --` }
  })
}

/** What yt voice bank prints: the overview, one part, or one situation (no code: it is not proof of a full read). */
export function bankText(entries, { part, situation } = {}) {
  const parts = bankParts(entries)
  const groups = new Map()
  for (const e of entries) groups.set(e.situation, [...(groups.get(e.situation) ?? []), e])
  if (situation !== undefined) {
    if (!groups.has(situation)) throw new Error(`no situation "${situation}": ${[...groups.keys()].sort().join(', ')}`)
    return groups.get(situation).map(line).join('\n')
  }
  if (part !== undefined) {
    if (!(Number.isInteger(part) && part >= 1 && part <= parts.length)) throw new Error(`--part is part 1 to ${parts.length}`)
    return parts[part - 1].text
  }
  const counts = [...groups].sort((a, b) => b[1].length - a[1].length).map(([s, l]) => `  ${s} ${l.length}`)
  return `${entries.length} entries in ${parts.length} part${parts.length === 1 ? '' : 's'}: yt voice bank --part 1 to --part ${parts.length}, keep the code at the end of each\n${counts.join('\n')}`
}
