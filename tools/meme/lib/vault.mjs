// The meme vault, seen from the cut list: which ids it holds, and where the memes of one video are kept.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/** The folder that holds the memes fetched for one video: <output>/memes. config.paths.output is already ~-expanded. */
export const memeDir = config => join(config.paths.output, 'memes')

/** The ids in <vault>/vault.jsonl, as a Set. A missing file gives an empty set. */
export function vaultIds(vaultPath) {
  let text
  try {
    text = readFileSync(join(vaultPath, 'vault.jsonl'), 'utf8')
  } catch (e) {
    if (e.code === 'ENOENT') return new Set()
    throw e
  }
  const ids = new Set()
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    const id = JSON.parse(line)?.id
    if (typeof id === 'string' && id) ids.add(id)
  }
  return ids
}
