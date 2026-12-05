// The stand-alone pose-sheet prompt for one shot: a fixed template filled from the shot's text and the channel's character
// file. The owner pastes it into a fresh image-model chat with the attachments, so it describes the character and the style
// in full, numbers every pose, asks for a plain white background, lists the attachments by absolute path, and never says
// where to save anything.
import { surfaceOf } from './moments.mjs'

/** the text of a "## <title>" section of a markdown file, without its heading and without the lines that talk about it */
export function section(md, title) {
  const lines = String(md).split('\n')
  const i = lines.findIndex((l) => new RegExp(`^##\\s+${title}\\s*$`, 'i').test(l))
  if (i < 0) return null
  const out = []
  for (const l of lines.slice(i + 1)) {
    if (/^#{1,2}\s/.test(l)) break
    out.push(l)
  }
  // the section's first paragraph says how the section is used (it names the tool): not part of the prompt
  const paras = out.join('\n').trim().split(/\n\s*\n/)
  if (/yt prompt sheet/.test(paras[0] ?? '')) paras.shift()
  return paras.join('\n\n').trim() || null
}

/** the character paragraphs: the file's "Sheet prompt" section, else its "The look" bullets turned into one paragraph */
export function characterText(md, name) {
  const own = section(md, 'Sheet prompt')
  if (own) return own
  const look = section(md, 'The look')
  if (!look) throw new Error(`the character file has neither a "## Sheet prompt" nor a "## The look" section`)
  const bits = look.split('\n').filter((l) => /^-\s/.test(l)).map((l) => l.replace(/^-\s+/, '').replace(/\.$/, ''))
  return `The character is ${name}, exactly as in the attached art: ${bits.join('; ')}.\n\nStyle: flat colours, no shading, no gradients.`
}

/** how the poses sit on the sheet */
export function layout(n) {
  if (n <= 4) return 'side by side in one row'
  if (n === 5 || n === 6) return 'in two rows of three'
  if (n <= 8) return 'in two rows of four'
  if (n === 9) return 'in three rows of three'
  return `in rows of four (${Math.ceil(n / 4)} rows)`
}

/** the camera line without the cut and the lock-off: what the drawing should look like from where */
export function viewOf(camera) {
  return String(camera ?? '')
    .split('.')
    .map((s) => s.trim())
    .filter((s) => s && !/^(hard cut|locked off|cut|match cut)/i.test(s) && !/\bcamera scale\b/i.test(s))
    .join('. ')
    .replace(/\([^)]*\)/g, '')
    .replace(/,?\s*\b(locked off|hard cut|static)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * The prompt and its attachments. shot: shotBlock(); poses: moments(); character: { name, text, art (absolute) };
 * attach: more absolute paths (the video's reference sheets).
 */
export function sheetPrompt({ shot, poses, character, attach = [] }) {
  if (!poses.length) throw new Error(`no poses found in ${shot.id}'s text`)
  const n = poses.length
  const secs = shot.seconds ? `${shot.seconds}-second` : 'short'
  const all = Object.values(shot.fields).join(' ')
  const surface = surfaceOf(all)
  const ground = !surface ? 'no scenery at all'
    : /floor|ground/.test(surface) ? 'no scenery except a thin black floor line under every pose'
      : `one prop surface only: ${surface.replace(/^the /, 'a plain flat ')}, drawn as a thick black-outlined ledge in the same place in every pose`
  const view = viewOf(shot.fields.camera)
  const lines = [
    `Make one character reference sheet image: a multi-pose key sheet for a single ${secs} shot. Plain flat white background, ${ground}. No text except a small number under each pose (1 to ${n}). Every pose is the same character at the same size and the same line weight, ${layout(n)}, nothing overlapping.`,
    '',
    character.text,
    '',
    `${view ? `View: ${view}. ` : ''}Keep every glove, prop and contact clearly visible: a glove that touches something touches it, and nothing hides behind the body unless the pose says so.`,
    ...poses.map((p, i) => `${i + 1}. ${p.text}`),
  ]
  const files = [character.art, ...attach].filter((f, i, a) => f && a.indexOf(f) === i)
  return { prompt: lines.join('\n'), attachments: files }
}
