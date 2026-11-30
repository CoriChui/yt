// The flow folder of a video. What only this machine needs (the state, the lease, the lock) is ignored by a file inside it, so
// a video made before the flow never commits it.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const IGNORED = ['.gitignore', 'state.json', 'lease.json', 'lock', '*.tmp']

/** flow/ in a video folder, made when it is not there. */
export function flowDir(root) {
  const dir = join(root, 'flow')
  mkdirSync(dir, { recursive: true })
  const ignore = join(dir, '.gitignore')
  if (!existsSync(ignore)) writeFileSync(ignore, IGNORED.join('\n') + '\n')
  return dir
}
