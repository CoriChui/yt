// The upstream Remotion usage skills, fetched at a pinned commit into skills/remotion-*/. They are not
// ours: .gitignore keeps them out of git and the skills test leaves them alone. A small file next to
// them records the commit, so a second install does nothing.
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const PREFIX = 'remotion-'
const MARK = '.remotion-skills-commit'
const git = (args, cwd) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()

/** { repo, commit (full sha), dest (the skills folder) } -> a one-line note. Throws when the commit can't be had. */
export function ensureRemotionSkills({ repo, commit, dest }) {
  const mark = join(dest, MARK)
  const ours = () => (existsSync(dest) ? readdirSync(dest).filter((d) => d.startsWith(PREFIX)) : [])
  if (existsSync(mark) && readFileSync(mark, 'utf8').trim() === commit && ours().length) return `already at ${commit.slice(0, 7)}`
  const tmp = mkdtempSync(join(tmpdir(), 'yt-remotion-skills-'))
  try {
    git(['clone', '--quiet', '--no-checkout', repo, tmp])
    try {
      git(['checkout', '--quiet', commit], tmp)
    } catch {
      throw new Error(`commit ${commit} is not in ${repo}`)
    }
    if (git(['rev-parse', 'HEAD'], tmp) !== commit) throw new Error(`${repo} gave ${git(['rev-parse', 'HEAD'], tmp)}, not ${commit}`)
    const src = join(tmp, 'skills')
    const skills = existsSync(src) ? readdirSync(src).filter((d) => d.startsWith(PREFIX)) : []
    if (!skills.length) throw new Error(`no ${PREFIX}* skills in ${repo} at ${commit}`)
    mkdirSync(dest, { recursive: true })
    for (const d of ours()) rmSync(join(dest, d), { recursive: true, force: true })
    for (const d of skills) cpSync(join(src, d), join(dest, d), { recursive: true })
    writeFileSync(mark, `${commit}\n`)
    return `installed ${skills.length} skill${skills.length === 1 ? '' : 's'} at ${commit.slice(0, 7)}`
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}
