// Plans the files and folders of a new video folder. Pure: applying the plan is
// the CLI's job, and it never overwrites anything.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'

const MAX_SLUG = 48
const TEMPLATES = ['AGENTS.md', 'scratchpad.md', 'brief.md', 'editor-notes.md', 'cut.json', 'motion.json', 'packaging/upload.json']
const STAGE_DIRS = ['hook', 'moments', 'packaging', 'measure']

export const DEFAULT_DISCLOSURE = {
  spoken: 'AI agents did the building and helped draft this script. The calls and the voice are mine.',
  description: 'Made with AI agents, which built the project and helped draft the script. Every event shown is real footage or a real log. The voice and the decisions are mine.',
}

export function slugify(title) {
  const s = String(title).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  if (s.length <= MAX_SLUG) return s
  const cut = s.slice(0, MAX_SLUG + 1)
  const at = cut.lastIndexOf('-')
  return (at > 0 ? cut.slice(0, at) : s.slice(0, MAX_SLUG)).replace(/-+$/, '')
}

function fill(text, values) {
  return text.replace(/\{\{(\w+)\}\}/g, (_, k) => values[k] ?? '')
}

function template(name) {
  return readFileSync(join(FOUNDATION_ROOT, 'templates', 'project', name), 'utf8')
}

export function planScaffold({ dir, slug, pitch, foundationRoot, instructionsFileName, outputBase, ideaReport }) {
  const values = {
    slug,
    title: pitch.title,
    pitchId: pitch.id,
    build: pitch.build ?? '',
    whyNow: pitch.whyNow ?? '',
    packagingTitle: pitch.packaging?.title ?? '(none)',
    packagingQuery: pitch.packaging?.query ?? '(none)',
  }
  const video = { slug, title: pitch.title, pitch: { id: pitch.id }, ...(ideaReport ? { idea: { report: ideaReport } } : {}), disclosure: { ...DEFAULT_DISCLOSURE } }
  const files = [
    { path: join(dir, 'video.json'), content: JSON.stringify(video, null, 2) + '\n' },
    ...TEMPLATES.map(t => ({ path: join(dir, t), content: fill(template(t), values) })),
    { path: join(dir, '.gitignore'), content: template('gitignore') },
    { path: join(dir, instructionsFileName), content: `@${join(foundationRoot, 'AGENTS.md')}\n@AGENTS.md\n` },
  ]
  const dirs = [...STAGE_DIRS.map(d => join(dir, d)), join(outputBase, slug, 'state')]
  return { files, dirs }
}

export function conflicts(plan, exists) {
  return plan.files.map(f => f.path).filter(p => exists(p))
}

// .git/info/exclude with the instructions file listed. That file names the agent
// runtime, so it must never be committed; exclude is untracked, unlike .gitignore.
export function excludeWith(text, name) {
  const lines = text.split('\n')
  if (lines.includes(name)) return text
  return `${text}${text && !text.endsWith('\n') ? '\n' : ''}${name}\n`
}
