// The outward text check's search: where a repo names the agent runtime.
import { execFileSync } from 'node:child_process'

import { runtimeName } from '../../core/lib/foundation.mjs'
import { trackedNameHits } from './checks.mjs'

const git = (args, cwd) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 })

/**
 * "file:line:text" for each line of a repo's files that names the runtime, plus each tracked file whose
 * name does. Untracked files count (they are one `git add` away); gitignored ones do not, since git grep
 * --untracked leaves them out. So scraped research the video gitignore covers (other creators' titles in
 * hook/outliers/) never fails the check, while the same file tracked still does: it would be pushed.
 */
export function outwardTextHits(dir) {
  try {
    let out = ''
    try { out = git(['grep', '-i', '-n', '-I', '--untracked', runtimeName()], dir) } catch { /* no match */ }
    return [...out.split('\n').filter(Boolean), ...trackedNameHits(git(['ls-files'], dir))]
  } catch {
    return []
  }
}
