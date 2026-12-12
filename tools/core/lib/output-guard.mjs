// Renders and drafts go to the video's output folder (config.paths.output, set in video.json or derived from the slug).
// A folder named out inside the video folder is not it. Helpers wrote there by habit, so a write under it is refused with
// the right path, and yt doctor warns when one exists.
import fs from 'node:fs'
import path from 'node:path'

/** The stray <video>/out folder path, or null when output is that folder itself or no output is known. */
export function strayOutDir(config, root) {
  const output = config?.paths?.output
  if (!output || !root) return null
  const stray = path.resolve(root, 'out')
  return path.resolve(output) === stray ? null : stray
}

/** Whether target is inside the stray out folder; returns the refusal text, else null. */
export function outputRefusal(target, config, root) {
  const stray = strayOutDir(config, root)
  if (!stray) return null
  const t = path.resolve(target)
  if (t !== stray && !t.startsWith(stray + path.sep)) return null
  return `${t} is under ${stray}, but this video's output folder is ${path.resolve(config.paths.output)} (paths.output in video.json). Write renders and drafts there.`
}

/** Doctor check: a warning when a stray <video>/out exists next to a different output folder. */
export function checkStrayOut(config, root, exists = fs.existsSync) {
  const stray = strayOutDir(config, root)
  if (stray && exists(stray)) {
    return { name: 'output folder', level: 'warn', detail: `${stray} exists, but the output folder is ${path.resolve(config.paths.output)}`, fix: `move anything you need into ${path.resolve(config.paths.output)}, then remove ${stray}` }
  }
  return { name: 'output folder', level: 'ok', detail: stray ? `no stray ${stray}` : 'output is the video folder\'s own out' }
}
