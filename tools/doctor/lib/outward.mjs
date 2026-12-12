// The outward text check's search: where a repo names the agent runtime.
import { execFileSync } from 'node:child_process'

import { isFoundation, rtPaths, runtimeName } from '../../core/lib/foundation.mjs'
import { helperSettingLine } from '../../core/lib/text-rules.mjs'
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
    // in a video folder the product name is fine, in files, file names and commits (owner, 2026-11-23: "drop the check");
    // the instructions file name is not. The foundation keeps both out.
    const allow = !isFoundation(dir)
    const word = allow ? rtPaths().instructionsFileName : runtimeName()
    let out = ''
    try { out = git(['grep', '-i', '-n', '-I', '--untracked', '-F', word], dir) } catch { /* no match */ }
    // the helper setting line in an agent's frontmatter is the one place the word may stand (core/lib/text-rules.mjs)
    const setting = helperSettingLine()
    const hits = out.split('\n').filter(Boolean).filter((l) => !(/^agents\/[a-z-]+\.md:\d+:/.test(l) && setting.test(l.replace(/^[^:]+:\d+:/, ''))))
    return [...hits, ...trackedNameHits(git(['ls-files'], dir), { allowVendorName: allow })]
  } catch {
    return []
  }
}
