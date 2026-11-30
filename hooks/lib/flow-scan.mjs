// The video folders under a folder, three levels down, found with no library loaded: a session started far from any video
// must not pay for the stage reader.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

const DEPTH = 3
const FOLDERS_READ = 400

/** Every folder with a video.json under cwd, nearest first. The home folder and anything above it: none. */
export function* videoFolders(cwd, home = homedir()) {
  const top = resolve(cwd)
  if (top === '/' || top === resolve(home) || resolve(home).startsWith(`${top}/`)) return
  let read = 0
  let level = [top]
  for (let depth = 0; depth < DEPTH && level.length; depth++) {
    const next = []
    for (const dir of level) {
      if (read++ >= FOLDERS_READ) return
      let names = []
      try {
        names = readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules').map((e) => join(dir, e.name))
      } catch { /* a folder nobody may read */ }
      for (const d of names.sort()) {
        if (existsSync(join(d, 'video.json'))) yield d
        else next.push(d)
      }
    }
    level = next
  }
}

/** True when a video under cwd may have the flow on. */
export function anyFlow(cwd, home = homedir()) {
  for (const d of videoFolders(cwd, home)) {
    try {
      if (readFileSync(join(d, 'video.json'), 'utf8').includes('"flow"')) return true
    } catch { /* unreadable: not one of ours */ }
  }
  return false
}
