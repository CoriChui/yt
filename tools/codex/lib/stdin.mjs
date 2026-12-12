import { readFileSync } from 'node:fs'

/** All of stdin as text, '' when there is none. */
export function readStdinSync() {
  try {
    return readFileSync(0, 'utf8')
  } catch {
    return ''
  }
}
