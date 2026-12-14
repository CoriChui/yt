// The rules a helper agent holds. Helpers skip the instructions file (the setting in agents/*.md that skips it), so they don't pay for
// the lead's part of AGENTS.md, the owner's global file or a voice file they never use. `yt rules helper` prints what they
// need instead: the files the video's instructions file imports, in its order, with the lead's section of the foundation
// AGENTS.md left out and the channel's voice file only with --voice.
import { existsSync, readFileSync } from 'node:fs'
import { basename, isAbsolute, join, resolve } from 'node:path'

export const LEAD_SECTION = '## Leading the agents'
/** Headings in editor-notes.md whose section is a standing rule for every helper. */
export const STANDING_HEADINGS = /^##\s+(standing rules|banned patterns)\b/i

/** The standing-rules sections of editor-notes.md (heading to the next "## " heading); '' when it has none. */
export function standingSections(text) {
  const out = []
  let on = false
  for (const l of String(text).split('\n')) {
    if (l.startsWith('## ')) on = STANDING_HEADINGS.test(l.trim())
    if (on) out.push(l)
  }
  return out.join('\n').trim()
}

/** The foundation AGENTS.md without its lead-only section (from its heading to the next "## " heading). */
export function withoutLeadSection(text) {
  const lines = String(text).split('\n')
  const out = []
  let skip = false
  for (const l of lines) {
    if (l.startsWith('## ')) skip = l.trim() === LEAD_SECTION
    if (!skip) out.push(l)
  }
  return out.join('\n')
}

/** A rule's dated owner quote, "(owner, 2026-12-01: "...")": the lead keeps it as the record, a helper needs only the rule. */
export const withoutOwnerQuotes = (text) => String(text).replace(/ ?\(owner[^()]*\)/g, '')

/** The @import paths of an instructions file, resolved against the video folder. */
export function importsOf(text, root) {
  return String(text).split('\n').map((l) => l.trim()).filter((l) => /^@\S/.test(l)).map((l) => {
    const p = l.slice(1)
    return isAbsolute(p) ? p : resolve(root, p)
  })
}

/** The helper's rules as one text. root: the video folder; instructions: its instructions file's text (null when none). */
export function helperRules({ root, instructions, foundationRoot, voice = false, videoJson = null, read = (f) => readFileSync(f, 'utf8'), exists = existsSync }) {
  const files = instructions ? importsOf(instructions, root) : [join(foundationRoot, 'AGENTS.md'), join(root, 'AGENTS.md')]
  const parts = []
  for (const f of files) {
    if (!exists(f)) continue
    if (basename(f) === 'voice.md' && !voice) {
      parts.push(`(The channel's voice file ${f} is for voice work: read it when you write or judge a voice line.)`)
      continue
    }
    // the foundation's AGENTS.md is any AGENTS.md outside the video folder (the import may name another checkout of it)
    const foundation = basename(f) === 'AGENTS.md' && f !== join(root, 'AGENTS.md')
    const text = foundation ? withoutOwnerQuotes(withoutLeadSection(read(f))) : read(f)
    parts.push(`=== ${f}\n${text.trim()}`)
  }
  // the video's own rule files, after the channel's: a helper must not depend on the lead naming them
  const seen = new Set(files)
  const own = [join(root, 'AGENTS.md'), join(root, 'shot-requirements.md'), join(root, 'editor-notes.md'), ...((videoJson?.rules?.files) ?? []).map((f) => (isAbsolute(f) ? f : resolve(root, f)))]
  for (const f of own) {
    if (seen.has(f) || !exists(f)) continue
    seen.add(f)
    let text = read(f)
    if (basename(f) === 'editor-notes.md' && f === join(root, 'editor-notes.md')) {
      text = standingSections(text)
      if (!text) continue
    }
    if (text.trim()) parts.push(`=== ${f}\n${text.trim()}`)
  }
  parts.push([
    '=== From the owner\'s own rules',
    '- Heavy jobs (renders, encodes, full test runs) start with `taskpolicy -c utility`; ffmpeg gets `-threads 8`; at most two heavy jobs at once, one render.',
    '- Never put the owner\'s name, email or other personal details in a request to an outside service.',
    '- Tokens live in the macOS Keychain; never ask for, print or hard-code one.',
  ].join('\n'))
  return parts.join('\n\n') + '\n'
}
