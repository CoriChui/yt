// Picture evidence is always three frame files, in start, middle, end order.
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

export const POSITIONS = ['start', 'middle', 'end']

/** Resolve and check evidence before a model call. Missing frames never become text-only facts. */
export function pictureImages(facts, root = process.cwd()) {
  const files = []
  for (const f of facts.filter((f) => f.kind === 'picture')) {
    if (!Array.isArray(f.source) || f.source.length !== 3 || f.source.some((s) => typeof s !== 'string' || !s.trim())) throw new Error(`picture fact ${f.id} needs start, middle and end frame paths`)
    for (const s of f.source) {
      const file = resolve(root, s)
      if (!existsSync(file)) throw new Error(`picture fact ${f.id}: missing frame ${file}; run yt voice facts picture again`)
      if (!files.includes(file)) files.push(file)
    }
  }
  return files
}

/** Facts keep their image numbers even when two pieces share evidence. */
export function pictureEvidence(facts, root = process.cwd()) {
  const images = pictureImages(facts, root)
  const note = facts.filter((f) => f.kind === 'picture').map((f) => `${f.id}: ${f.source.map((s, i) => `${POSITIONS[i]} = image ${images.indexOf(resolve(root, s)) + 1}`).join(', ')}`).join('\n')
  return { images, note: note ? `\n\nPicture evidence (inspect every image; descriptions can be wrong):\n${note}` : '' }
}
