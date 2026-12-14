// The lines of a video's shot-requirements.md that are requirements: one bullet or numbered item each. Sections that only
// discuss (clashes, gaps, suggested drops) and the "Dropped:" list of an owner decision are not requirements.
// A line's id is a hash of its words, so a new or reworded owner line has no mapped check until someone maps it.
import { createHash } from 'node:crypto'

const SKIP_HEADING = /^(#+\s*)(clashes|gaps|suggested)/i
const norm = (t) => String(t).toLowerCase().replace(/\s+/g, ' ').trim()
export const lineId = (text) => `sr-${createHash('sha1').update(norm(text)).digest('hex').slice(0, 8)}`

/** [{ id, text, section }] */
export function requirementLines(markdown) {
  const out = []
  let section = ''
  let skipSection = false
  let dropped = false
  let cur = null
  const flush = () => { if (cur) out.push({ id: lineId(cur.text), text: cur.text.trim(), section: cur.section }); cur = null }
  for (const raw of String(markdown).split('\n')) {
    const line = raw.replace(/\s+$/, '')
    if (/^#{1,6}\s/.test(line)) {
      flush()
      section = line.replace(/^#+\s*/, '')
      skipSection = SKIP_HEADING.test(line)
      dropped = false
      continue
    }
    if (/^(dropped|added):?\s*$/i.test(line.trim())) { flush(); dropped = /^dropped/i.test(line.trim()); continue }
    const m = /^(?:[-*]|\d+[.)])\s+(.*)$/.exec(line)
    if (m) {
      flush()
      if (!skipSection && !dropped) cur = { text: m[1], section }
    } else if (cur && /^\s+\S/.test(line)) cur.text += ` ${line.trim()}`
    else if (!line.trim()) flush()
  }
  flush()
  return out
}
