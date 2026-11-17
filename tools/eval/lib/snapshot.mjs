// A frozen copy of a video: its cut list, config, voice folder, OCR cache and packaging text, plus a manifest of the
// media it uses. The media files are never copied (they are gigabytes), only listed in manifest.json with hashes.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, extname, join, resolve } from 'node:path'

import { expandHome } from '../../core/lib/project.mjs'
import { buildManifest, defaultHash, defaultStat } from './manifest.mjs'
import { mapOldCut } from './map-old-cut.mjs'

export { mapOldCut }

const TEXT_EXT = new Set(['.json', '.md', '.txt', '.srt'])

/** A motion render has a final (x.mp4) and a draft (x.draft.mp4). The cut names the final; with no final on disk, the draft is what exists. */
function renderFile(file, exists) {
  if (!/\.mp4$/.test(file) || /\.draft\.mp4$/.test(file) || exists(file)) return file
  const draft = file.replace(/\.mp4$/, '.draft.mp4')
  return exists(draft) ? draft : file
}

/**
 * Every file a cut list uses, absolute and without repeats: each media entry (recordings, motion renders, music and sound
 * files are all media keys). A relative path is read from `root`. A render named by its final file that is not there is
 * taken as its draft, when that exists.
 */
export function mediaFiles(cut, { root, exists = existsSync } = {}) {
  const seen = new Set()
  for (const p of Object.values(cut?.media ?? {})) {
    if (typeof p !== 'string' || !p) continue
    const abs = resolve(root ?? '.', expandHome(p))
    seen.add(renderFile(abs, exists))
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
 * Writes the snapshot into `dest` (<evalRoot>/<name>). Refuses when `dest` already holds one, unless `replace`; a replace
 * rewrites the snapshot's own files and leaves out/ alone. The packaging thumbnail (any non-text file) goes in the manifest,
 * not the copy. Returns { written, manifest, mapped, missing }: missing are media files that were not on disk, left out of the manifest.
 */
export function snapshot({ name, cutFile, videoFile, audioDir, ocrCache, packagingDir, dest, replace = false, stat = defaultStat, hash = defaultHash, exists = existsSync }) {
  if (!name) throw new Error('a snapshot needs a name')
  if (existsSync(join(dest, 'manifest.json')) && !replace) throw new Error(`there is already a snapshot at ${dest}; use --replace to write over it`)
  const written = []
  const { cut, mapped } = mapOldCut(JSON.parse(readFileSync(cutFile, 'utf8')))
  const video = JSON.parse(readFileSync(videoFile, 'utf8'))
  video.paths = { ...video.paths, output: join(dest, 'out') }
  delete video.paths.outputBase

  mkdirSync(dest, { recursive: true })
  if (replace) for (const f of ['audio', 'packaging']) rmSync(join(dest, f), { recursive: true, force: true })
  writeJson(join(dest, 'cut.json'), cut, written)
  writeJson(join(dest, 'video.json'), video, written)
  if (audioDir) copyTree(audioDir, join(dest, 'audio'), written)
  if (ocrCache) {
    mkdirSync(join(dest, 'verify'), { recursive: true })
    copyFileSync(ocrCache, join(dest, 'verify', 'ocr-cache.json'))
    written.push(join(dest, 'verify', 'ocr-cache.json'))
  }
  const thumbnails = []
  if (packagingDir) copyTree(packagingDir, join(dest, 'packaging'), written, { textOnly: true, skipped: thumbnails })

  const wanted = [...mediaFiles(cut, { root: dirname(resolve(cutFile)), exists }), ...thumbnails]
  const present = wanted.filter((f) => exists(f))
  const missing = wanted.filter((f) => !exists(f))
  const manifest = buildManifest(present, { stat, hash })
  writeJson(join(dest, 'manifest.json'), manifest, written)

  const notes = [
    `# ${name}`,
    '',
    `Frozen from ${resolve(cutFile)}.`,
    '',
    mapped.length ? 'Changes made to the cut list in this copy:' : 'The cut list was copied as it is.',
    ...mapped.map((m) => `- ${m}`),
    ...(missing.length ? ['', 'Media files that were not on disk when this was frozen (not in the manifest):', ...missing.map((m) => `- ${m}`)] : []),
    '',
  ].join('\n')
  writeFileSync(join(dest, 'notes.md'), notes)
  written.push(join(dest, 'notes.md'))
  return { written, manifest, mapped, missing }
}
