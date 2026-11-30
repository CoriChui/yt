// When a recording was made, from its container.
import { spawnSync } from 'node:child_process'

/** The container's creation_time tag, or null (ffprobe missing, no tag). */
export function probeCreation(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format_tags=creation_time', '-of', 'csv=p=0', file], { encoding: 'utf8' })
  const t = r.status === 0 ? r.stdout.trim() : ''
  return t || null
}
