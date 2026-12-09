// The stand-in tile: a picture the storyboard draws itself for a beat whose shot is not drawn yet. A beat with `standin`
// whose reason starts with "new" ("new shot not built yet"), or whose source is missing, would otherwise show an old frame
// of another shot or a blank tile. The tile is the beat's plate (named in the note, "over office@4x.png", or found in the
// scenario by the shot's framing), dimmed, with a bar "NEW SHOT, NOT DRAWN YET <shot id> <framing>", the planned purpose
// and the words on screen from the note. 1280x720 PNG, cached by what it shows. Text reaches ffmpeg only through text files
// with expansion off, and ffmpeg runs in the work folder with bare names (as in sheet.mjs).
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, isAbsolute, join, resolve } from 'node:path'

import { expandHome } from '../../core/lib/project.mjs'
import { wrapLine } from './sheet.mjs'

export const TILE_W = 1280
export const TILE_H = 720
const IMAGE = /\.(png|jpe?g|webp)$/i
const VERSION = 'standin-tile-1'

/** True when a beat's `standin` reason says its shot is new: it starts with "new" ("new shot not built yet"). */
export const isNewShot = (beat) => typeof beat?.standin === 'string' && /^\s*new\b/i.test(beat.standin)

/** The shot id and framing from a label like "S02-01 F-DESK": { shot, framing }. A label with no id is the shot itself. */
export function shotOfLabel(label) {
  const words = String(label ?? '').trim().split(/\s+/).filter(Boolean)
  if (words.length && /^[A-Za-z]{1,4}\d+[-_.]\d+[A-Za-z]?$/.test(words[0])) return { shot: words[0], framing: words.slice(1).join(' ') }
  return { shot: words.join(' '), framing: '' }
}

// one part of a note, "Purpose: ... Text: ... Sound: ...": the text after `name:` up to the next known heading
const PART_END = '(?=\\s+(?:Purpose|Text|Sound|Props|Moves|Voice):|$)'
const part = (note, name) => {
  const m = String(note ?? '').match(new RegExp(`\\b${name}:\\s*([\\s\\S]*?)${PART_END}`))
  return m ? m[1].trim() : ''
}

/**
 * What the note plans: { plate (the file name it names, or null), purpose, words: [{ kind, text }] }. Words are the quoted
 * strings in its Text part with the word in capitals before each ("BOSS", "SIGN"); with no Text part, any quoted strings.
 */
export function noteParts(note) {
  const text = String(note ?? '')
  const plate = text.match(/\b(?:over|on|plate:?)\s+`?([^\s`,;()]+\.(?:png|jpe?g|webp))/i)?.[1] ?? null
  const purpose = part(text, 'Purpose').replace(/\.$/, '')
  const words = []
  const t = part(text, 'Text')
  const scope = t || (/\bText:/.test(text) ? '' : text)
  if (!/^none\.?$/i.test(t)) {
    for (const m of scope.matchAll(/(?:\b([A-Z][A-Z0-9]*(?: [A-Z][A-Z0-9]*)?)\s+)?["“]([^"”]+)["”]/g)) {
      if (!words.some((w) => w.text === m[2])) words.push({ kind: m[1] ?? '', text: m[2] })
    }
  }
  return { plate, purpose, words }
}

/** Image paths the scenario names, in backticks, each with its line: [{ path, line }]. */
export function scenarioImages(text) {
  const out = []
  for (const line of String(text ?? '').split('\n')) {
    for (const m of line.matchAll(/`([^`\n]+)`/g)) if (IMAGE.test(m[1].trim())) out.push({ path: m[1].trim(), line })
  }
  return out
}

/**
 * The plate file for a stand-in: the one the note names (an existing path, a scenario path with that file name, or the
 * name in the video folder, its art/plates or plates folder), else the plate of the scenario line that lists the framing.
 * Returns an absolute path that exists, or null.
 */
export function findPlate({ named, framing, scenario = '', root, scenarioDir = root }) {
  const abs = (p) => (isAbsolute(expandHome(p)) ? expandHome(p) : resolve(scenarioDir ?? root ?? '.', p))
  const ok = (p) => p && existsSync(p) && statSync(p).isFile()
  const images = scenarioImages(scenario)
  if (named) {
    const direct = abs(named)
    if (isAbsolute(expandHome(named)) && ok(direct)) return direct
    const hit = images.map((x) => abs(x.path)).find((p) => basename(p) === basename(named) && ok(p))
    if (hit) return hit
    const local = [root, root && join(root, 'art', 'plates'), root && join(root, 'plates')].filter(Boolean).map((d) => join(d, named)).find(ok)
    if (local) return local
  }
  if (framing) {
    const word = new RegExp(`(^|[^A-Za-z0-9-])${framing.split(/\s+/)[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^A-Za-z0-9-]|$)`)
    const hit = images.filter((x) => word.test(x.line)).map((x) => abs(x.path)).find(ok)
    if (hit) return hit
  }
  return null
}

/** Everything a stand-in tile shows for one beat: { shot, framing, plate, purpose, words, bar }. */
export function standinInfo(beat, { scenario = '', root = null, scenarioDir = root } = {}) {
  const { shot, framing } = shotOfLabel(beat?.label)
  const parts = noteParts(beat?.note)
  const plate = findPlate({ named: parts.plate, framing, scenario, root, scenarioDir })
  const bar = `NEW SHOT, NOT DRAWN YET   ${shot}${framing ? `  ${framing}` : ''}`
  return { shot, framing, plate, plateNamed: parts.plate, purpose: parts.purpose, words: parts.words, bar }
}

/** The lines the tile draws: { purpose: [...], words: [...] } (purpose wrapped at 44 columns, 5 lines; 3 words, 2 lines each). */
export function tileLines(info) {
  const purpose = info.purpose ? wrapLine(`Purpose: ${info.purpose}`, 44).slice(0, 5) : []
  const words = info.words.slice(0, 3).flatMap((w) => wrapLine(`${w.kind ? `${w.kind}: ` : ''}"${w.text}"`, 52).slice(0, 2))
  return { purpose, words }
}

const keyOf = (info, font) => crypto.createHash('sha1').update(JSON.stringify([VERSION, info.bar, info.purpose, info.words, info.plate && [info.plate, statSync(info.plate).size, statSync(info.plate).mtimeMs], font])).digest('hex').slice(0, 16)

/** The ffmpeg filter that draws the tile over its input (the plate scaled and cropped to 1280x720, or a plain colour). */
export function tileFilter({ lines, plate, fontArg = '' }) {
  const text = (f, x, y, size, color) => `drawtext=${fontArg}textfile=${f}:expansion=none:fontsize=${size}:fontcolor=${color}:x=${x}:y=${y}`
  const steps = [
    ...(plate ? [`scale=${TILE_W}:${TILE_H}:force_original_aspect_ratio=increase`, `crop=${TILE_W}:${TILE_H}`] : []),
    'format=rgb24',
    'colorchannelmixer=rr=0.45:gg=0.45:bb=0.45',
    `drawbox=x=0:y=0:w=${TILE_W}:h=70:color=0xc84628:t=fill`,
    text('bar.txt', 30, 16, 36, 'white'),
    ...lines.purpose.map((_, k) => text(`purpose_${k}.txt`, 60, 120 + k * 60, 46, 'white')),
    ...lines.words.map((_, k) => text(`words_${k}.txt`, 60, 140 + lines.purpose.length * 60 + k * 46, 36, '0xffd678')),
  ]
  return steps.join(',')
}

/**
 * Draws the tile into dir (cached) and returns its path. info: from standinInfo. font: a font file (pickFont) or null.
 * run(cmd, args, opts) is injectable for tests.
 */
export function drawStandinTile(info, { dir, font = null, run = (cmd, args, opts) => spawnSync(cmd, args, { encoding: 'utf8', ...opts }) }) {
  mkdirSync(dir, { recursive: true })
  const out = join(dir, `standin-${keyOf(info, font)}.png`)
  if (existsSync(out)) return out
  const work = join(dir, `work-${process.pid}-${basename(out, '.png')}`)
  rmSync(work, { recursive: true, force: true })
  mkdirSync(work, { recursive: true })
  try {
    const fontArg = font ? `fontfile=font${extname(font)}:` : ''
    if (font) symlinkSync(font, join(work, `font${extname(font)}`))
    const lines = tileLines(info)
    writeFileSync(join(work, 'bar.txt'), info.bar)
    lines.purpose.forEach((l, k) => writeFileSync(join(work, `purpose_${k}.txt`), l))
    lines.words.forEach((l, k) => writeFileSync(join(work, `words_${k}.txt`), l))
    const input = info.plate ? ['-f', 'image2', '-pattern_type', 'none', '-i', info.plate] : ['-f', 'lavfi', '-i', `color=c=0x282830:s=${TILE_W}x${TILE_H}`]
    const part = `${basename(out, '.png')}.part.png`
    const r = run('ffmpeg', ['-nostdin', '-v', 'error', '-y', ...input, '-frames:v', '1', '-vf', tileFilter({ lines, plate: info.plate, fontArg }), '-update', '1', part], { cwd: work })
    if (r.status !== 0 || !existsSync(join(work, part))) throw new Error(`could not draw the stand-in tile for ${info.shot}: ${String(r.stderr ?? '').trim().split('\n').pop()}`)
    writeFileSync(out, readFileSync(join(work, part)))
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
  return out
}

/** The video's scenario text and its folder (config.scenario, else scenario.md in the video folder), or '' when there is none. */
export function readScenario(root, config) {
  if (!root) return { text: '', dir: root }
  const file = resolve(root, expandHome(config?.scenario ?? 'scenario.md'))
  try {
    return { text: readFileSync(file, 'utf8'), dir: dirname(file) }
  } catch {
    return { text: '', dir: root }
  }
}

/**
 * The plan with a drawn stand-in tile for every beat that has `standin` and either a new shot (isNewShot) or no picture
 * (kind missing). Such an entry becomes { kind: 'standin-tile', file, status: 'standin', why, note }. A tile that cannot be
 * drawn leaves the entry as it was, with the reason in its note. cut: the raw cut list.
 */
export function withStandinTiles(plan, { cut, root = null, config = {}, dir, font = null, run } = {}) {
  let scenario = null
  return plan.map((p, i) => {
    const beat = cut.beats[i]
    if (!beat?.standin || !(isNewShot(beat) || p.kind === 'missing')) return p
    scenario ??= readScenario(root, config)
    const info = standinInfo(beat, { scenario: scenario.text, root, scenarioDir: scenario.dir })
    try {
      const file = drawStandinTile(info, { dir, font, ...(run ? { run } : {}) })
      const plateNote = info.plate ? `over ${basename(info.plate)}` : info.plateNamed ? `plate ${info.plateNamed} not found` : 'no plate named'
      return { beat: p.beat, kind: 'standin-tile', file, status: 'standin', why: `new shot, not drawn yet: ${beat.standin}`, note: `stand-in tile (${plateNote})` }
    } catch (e) {
      return { ...p, note: `${p.note ? `${p.note}; ` : ''}${e.message}` }
    }
  })
}
