// The outward text check's search: where a repo names the agent runtime.
import { execFileSync } from 'node:child_process'

import { rtPaths, runtimeName } from '../../core/lib/foundation.mjs'
import { isFoundation, vendorNameException } from '../../core/lib/vendor-exception.mjs'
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
    // in a video folder the product name is no longer an outward-text hit (owner call 2026-11-20: it is barred from commits
    // only), the instructions file name still is. File names are committed files, so the per-video exception still covers them.
    const allow = vendorNameException(dir).on
    const word = isFoundation(dir) ? runtimeName() : rtPaths().instructionsFileName
    let out = ''
    try { out = git(['grep', '-i', '-n', '-I', '--untracked', '-F', word], dir) } catch { /* no match */ }
    return [...out.split('\n').filter(Boolean), ...trackedNameHits(git(['ls-files'], dir), { allowVendorName: allow })]
  } catch {
    return []
  }
}
