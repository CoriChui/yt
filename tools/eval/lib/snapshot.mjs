// A frozen copy of a video: its cut list, config, voice folder, OCR cache and packaging text, plus a manifest of the
// media it uses. The media files are never copied (they are gigabytes), only listed in manifest.json with hashes.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, extname, join, resolve } from 'node:path'

import { expandHome } from '../../core/lib/project.mjs'
import { buildManifest, defaultHash, defaultStat } from './manifest.mjs'
import { mapOldCut } from './map-old-cut.mjs'

export { mapOldCut }

const TEXT_EXT = new Set(['.json', '.md', '.txt', '.srt'])

/**
 * Every file a cut list uses, absolute and without repeats: each media entry (recordings, motion renders, music and sound
 * files are all media keys). A relative path is read from `root`, the source video's folder: the timeline only expands `~`, so a
 * relative path is relative to the project root it runs in.
 */
export function mediaFiles(cut, { root } = {}) {
  const seen = new Set()
  for (const p of Object.values(cut?.media ?? {})) {
    if (typeof p !== 'string' || !p) continue
    seen.add(resolve(root ?? '.', expandHome(p)))
  }
  return [...seen]
}

function copyTree(src, dest, written, { textOnly = false, skipped = [] } = {}) {
  mkdirSync(dest, { recursive: true })
  for (const name of readdirSync(src).sort()) {
    const from = join(src, name)
    const to = join(dest, name)
    if (statSync(from).isDirectory()) copyTree(from, to, written, { textOnly, skipped })
    else if (!textOnly || TEXT_EXT.has(extname(name).toLowerCase())) {
      copyFileSync(from, to)
      written.push(to)
    } else skipped.push(from)
  }
}

function writeJson(file, data, written) {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`)
  written.push(file)
}

/**
 * Writes the snapshot into `dest` (<evalRoot>/<name>). Refuses when `dest` already exists, unless `replace`; a replace
 * clears the snapshot's own files (cut, config, audio, verify, packaging, manifest, notes) and leaves out/ alone. The packaging thumbnail (any non-text file) goes in the manifest,
 * not the copy. Returns { written, manifest, mapped, missing }: missing are media files that were not on disk, kept in the manifest as { path, missing: true }.
 */
export function snapshot({ name, cutFile, videoFile, audioDir, ocrCache, packagingDir, dest, replace = false, stat = defaultStat, hash = defaultHash }) {
  if (!name) throw new Error('a snapshot needs a name')
  if (existsSync(dest) && !replace) throw new Error(`there is already a snapshot at ${dest}; use --replace to write over it`)
  const written = []
  const { cut, mapped } = mapOldCut(JSON.parse(readFileSync(cutFile, 'utf8')))
  const sourceRoot = dirname(resolve(videoFile))
  // the copy moves to another folder, so every media path is written absolute, resolved from the source video's folder
  for (const [k, p] of Object.entries(cut.media ?? {})) if (typeof p === 'string' && p) cut.media[k] = resolve(sourceRoot, expandHome(p))
  const video = JSON.parse(readFileSync(videoFile, 'utf8'))
  video.paths = { ...video.paths, output: join(dest, 'out') }
  delete video.paths.outputBase

  mkdirSync(dest, { recursive: true })
  if (replace) for (const f of ['audio', 'packaging', 'verify', 'scratchpad.md', 'cut.json', 'video.json', 'manifest.json', 'notes.md']) rmSync(join(dest, f), { recursive: true, force: true })
  writeJson(join(dest, 'cut.json'), cut, written)
  writeJson(join(dest, 'video.json'), video, written)
  if (audioDir) copyTree(audioDir, join(dest, 'audio'), written)
  if (ocrCache) {
    mkdirSync(join(dest, 'verify'), { recursive: true })
    copyFileSync(ocrCache, join(dest, 'verify', 'ocr-cache.json'))
    written.push(join(dest, 'verify', 'ocr-cache.json'))
  }
  // coverage reads the Decisions list from <root>/scratchpad.md
  const scratchpad = join(sourceRoot, 'scratchpad.md')
  const hasScratchpad = existsSync(scratchpad)
  if (hasScratchpad) {
    copyFileSync(scratchpad, join(dest, 'scratchpad.md'))
    written.push(join(dest, 'scratchpad.md'))
  }
  const thumbnails = []
  if (packagingDir) copyTree(packagingDir, join(dest, 'packaging'), written, { textOnly: true, skipped: thumbnails })

  const wanted = [...mediaFiles(cut, { root: sourceRoot }), ...thumbnails]
  const manifest = buildManifest(wanted, { stat, hash })
  const missing = manifest.files.filter((e) => e.missing).map((e) => e.path)
  writeJson(join(dest, 'manifest.json'), manifest, written)

  const notes = [
    `# ${name}`,
    '',
    `Frozen from ${resolve(cutFile)}.`,
    '',
    mapped.length ? 'Changes made to the cut list in this copy:' : 'The cut list was copied as it is.',
    ...mapped.map((m) => `- ${m}`),
    '',
    hasScratchpad ? 'scratchpad.md was copied (the coverage step reads its Decisions list).' : 'There was no scratchpad.md in the source, so the coverage step will fail in runs of this snapshot.',
    ...(missing.length ? ['', 'Media files that were not on disk when this was frozen (not in the manifest):', ...missing.map((m) => `- ${m}`)] : []),
    '',
  ].join('\n')
  writeFileSync(join(dest, 'notes.md'), notes)
  written.push(join(dest, 'notes.md'))
  return { written, manifest, mapped, missing }
}
