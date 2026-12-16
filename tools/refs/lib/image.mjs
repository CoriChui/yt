// Image measures for one video: thumbnail words (OCR), face, top colours and contrast; sprite sheets: share of tiles that
// change from the one before, and main colours. Every tool goes through a seam (ocr, face, magick), so tests need none of
// them. A missing tool gives null with a why "<tool> not installed". Children run as `taskpolicy -c utility`.
import { spawn, spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { defaultCacheDir, ocrImages } from '../../roughcut/lib/ocr.mjs'
import { refsConfig } from './paths.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const FACE_SOURCE = path.join(here, '..', 'face', 'face.swift')
const UTILITY = ['taskpolicy', '-c', 'utility']
const TILE_W = 32
const TILE_H = 18

export const IMAGE_FIELDS = ['thumb_words', 'thumb_face', 'thumb_colours', 'thumb_contrast', 'picture_change_share', 'picture_colours']
const PICTURE_FIELDS = ['picture_change_share', 'picture_colours']

/** An error that says a tool is not there: its message is the why. */
export class MissingTool extends Error {
  constructor(tool) {
    super(`${tool} not installed`)
    this.tool = tool
  }
}

const onPath = (name) => (process.env.PATH ?? '').split(path.delimiter).some((d) => d && fs.existsSync(path.join(d, name)))

/** Path to the face program: YT_FACE_BIN, or the compiled helper (compiled on first use, rebuilt when its source changes). */
export function faceBinary({ cacheDir = defaultCacheDir() } = {}) {
  if (process.env.YT_FACE_BIN) return process.env.YT_FACE_BIN
  const id = crypto.createHash('sha256').update(fs.readFileSync(FACE_SOURCE)).digest('hex').slice(0, 12)
  const bin = path.join(cacheDir, `face-${id}`)
  if (fs.existsSync(bin)) return bin
  fs.mkdirSync(cacheDir, { recursive: true })
  const r = spawnSync('swiftc', ['-O', FACE_SOURCE, '-o', bin], { encoding: 'utf8' })
  if (r.error) throw new MissingTool('swiftc')
  if (r.status !== 0) throw new Error(`could not compile the face helper:\n${r.stderr}`)
  return bin
}

function run(argv, { binary = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(argv[0], argv.slice(1), { stdio: ['ignore', 'pipe', 'pipe'] })
    const out = []
    let err = ''
    child.stdout.on('data', (d) => out.push(d))
    child.stderr.on('data', (d) => (err += d))
    child.on('error', reject)
    child.on('close', (status) => {
      if (status !== 0) return reject(new Error(`${argv[1] === '-c' ? argv[3] : argv[0]} exited with ${status}: ${err.trim().slice(0, 300)}`))
      const buf = Buffer.concat(out)
      resolve(binary ? buf : buf.toString('utf8'))
    })
  })
}

/** Real seams. magick(args, {binary}) gives stdout (a Buffer with binary); face(paths) gives Map(path -> count|null); ocr(paths) gives Map(path -> lines). */
export const realTools = {
  magick: (args, { binary = false } = {}) => {
    if (!onPath('magick')) throw new MissingTool('magick')
    return run([...UTILITY, 'magick', ...args], { binary })
  },
  face: async (paths, { cacheDir } = {}) => {
    const bin = faceBinary({ cacheDir })
    const text = await run([...UTILITY, bin, ...paths])
    const out = new Map(paths.map((p) => [p, null]))
    for (const line of text.split('\n')) {
      const [file, n] = line.split('\t')
      if (out.has(file) && /^\d+$/.test(n ?? '')) out.set(file, Number(n))
    }
    return out
  },
  ocr: (paths, { cacheDir } = {}) => ocrImages(paths, { jobs: 1, cacheDir }),
}

/** Top 3 hex colours (upper case) from `magick -format %c histogram:info:-` text, most pixels first. */
export function parseHistogram(text) {
  return text
    .split('\n')
    .map((l) => /^\s*(\d+):.*?(#[0-9A-Fa-f]{6})/.exec(l))
    .filter(Boolean)
    .map((m) => ({ n: Number(m[1]), hex: m[2].toUpperCase() }))
    .sort((a, b) => b.n - a.n)
    .slice(0, 3)
    .map((c) => c.hex)
}

/** Raw grey bytes of a sheet (cols*32 by rows*18) to one Buffer per tile, row by row. */
export function splitTiles(raw, cols, rows) {
  const w = cols * TILE_W
  const tiles = []
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const t = Buffer.alloc(TILE_W * TILE_H)
      for (let y = 0; y < TILE_H; y++) raw.copy(t, y * TILE_W, (r * TILE_H + y) * w + c * TILE_W, (r * TILE_H + y) * w + (c + 1) * TILE_W)
      tiles.push(t)
    }
  }
  return tiles
}

/** Mean absolute difference of two grey tiles, 0..1. */
export function tileDiff(a, b) {
  let sum = 0
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i])
  return sum / a.length / 255
}

/** Share of consecutive tile pairs whose difference is above `threshold`; null with fewer than 2 tiles. */
export function changeShare(tiles, threshold) {
  if (tiles.length < 2) return null
  let changed = 0
  for (let i = 1; i < tiles.length; i++) if (tileDiff(tiles[i - 1], tiles[i]) > threshold) changed++
  return Math.round((changed / (tiles.length - 1)) * 1000) / 1000
}

const round3 = (x) => Math.round(x * 1000) / 1000

/**
 * The image fields of one video, {id: {value, why?}}. dir holds thumb.jpg and sprites/sb-NN.jpg. opts: { only: ids to
 * compute (default all), tileChangeDiff, config, lane, ocr, face, magick }. A control has no sprites: its picture_*
 * fields are left out. A tool that is not installed gives null with why "<tool> not installed".
 */
export async function imageMeasures(dir, snapshot, opts = {}) {
  const { lane = snapshot?.lane, config, only = IMAGE_FIELDS } = opts
  const tools = { ...realTools, ...Object.fromEntries(['ocr', 'face', 'magick'].filter((k) => opts[k]).map((k) => [k, opts[k]])) }
  const tileChangeDiff = opts.tileChangeDiff ?? refsConfig(config).picture.tileChangeDiff
  const want = new Set(only)
  const out = {}
  const put = (id, value, why) => {
    out[id] = why === undefined ? { value } : { value, why }
  }
  // Runs fn for ids; a thrown error becomes null with a why on each of them.
  const guard = async (ids, tool, fn) => {
    const todo = ids.filter((id) => want.has(id))
    if (!todo.length) return
    try {
      await fn(todo)
    } catch (e) {
      const why = e instanceof MissingTool ? e.message : `${tool} failed: ${String(e.message).split('\n')[0]}`
      for (const id of todo) put(id, null, why)
    }
  }

  const thumb = path.join(dir, 'thumb.jpg')
  const haveThumb = fs.existsSync(thumb)
  const thumbIds = ['thumb_words', 'thumb_face', 'thumb_colours', 'thumb_contrast']
  if (!haveThumb) {
    for (const id of thumbIds) if (want.has(id)) put(id, null, 'no thumb.jpg')
  } else {
    await guard(['thumb_words'], 'ocr', async () => {
      const lines = (await tools.ocr([thumb])).get(thumb) ?? []
      put('thumb_words', lines.join(' ').split(/\s+/).filter(Boolean).length)
    })
    await guard(['thumb_face'], 'face', async () => {
      const n = (await tools.face([thumb])).get(thumb)
      if (n == null) throw new Error('no count for thumb.jpg')
      put('thumb_face', n > 0)
    })
    await guard(['thumb_colours'], 'magick', async () => {
      put('thumb_colours', parseHistogram(await tools.magick([thumb, '-resize', '160x90!', '-kmeans', '5', '-format', '%c', 'histogram:info:-'])))
    })
    await guard(['thumb_contrast'], 'magick', async () => {
      const sd = Number(await tools.magick([thumb, '-colorspace', 'Gray', '-format', '%[fx:standard_deviation]', 'info:']))
      if (!Number.isFinite(sd)) throw new Error('no contrast value')
      put('thumb_contrast', round3(sd))
    })
  }

  if (lane === 'control') return out
  const sb = snapshot?.storyboard
  const sheets = sb ? fs.existsSync(path.join(dir, 'sprites')) ? fs.readdirSync(path.join(dir, 'sprites')).filter((f) => /^sb-\d+\.jpg$/.test(f)).sort() : [] : []
  if (!sb || !sheets.length) {
    for (const id of PICTURE_FIELDS) if (want.has(id)) put(id, null, sb ? 'no sprite sheets' : 'no storyboard')
    return out
  }
  const files = sheets.map((f) => path.join(dir, 'sprites', f))
  await guard(['picture_colours'], 'magick', async () => {
    // Each sheet is shrunk first, so every sheet counts the same; this order gives the hand-made values.
    put('picture_colours', parseHistogram(await tools.magick([...files, '-resize', '160x90!', '-append', '-resize', '160x90!', '-kmeans', '5', '-format', '%c', 'histogram:info:-'])))
  })
  await guard(['picture_change_share'], 'magick', async () => {
    const per = sb.rows * sb.cols
    const tiles = []
    for (const [i, f] of files.entries()) {
      // The last sheet is cropped: read its size, not the storyboard's rows.
      const [w, h] = (await tools.magick([f, '-format', '%w %h', 'info:'])).trim().split(/\s+/).map(Number)
      const cols = Math.min(sb.cols, Math.floor(w / sb.width))
      const rows = Math.min(sb.rows, Math.floor(h / sb.height))
      if (!(cols > 0 && rows > 0)) continue
      const raw = await tools.magick([f, '-resize', `${cols * TILE_W}x${rows * TILE_H}!`, '-colorspace', 'Gray', '-depth', '8', 'gray:-'], { binary: true })
      splitTiles(raw, cols, rows).forEach((t, k) => {
        // Tiles past the end of the video are padding.
        if ((i * per + k) * sb.tile_sec < snapshot.duration) tiles.push(t)
      })
    }
    put('picture_change_share', changeShare(tiles, tileChangeDiff), tiles.length < 2 ? 'fewer than 2 tiles' : undefined)
  })
  return out
}
