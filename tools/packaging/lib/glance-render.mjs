// Renders the first-glance strip with ffmpeg, at heavy-job priority and capped threads (ffthreads.mjs).
// Top: one row per candidate at 320x180, ours first, then three real thumbnails from the same search. Bottom: every
// candidate at 168x94 among the competitors, the size of a phone's search and suggested list. A label strip sits under
// each tile, never on the picture. Also writes each candidate alone at 320x180 and packaging/glance.json.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { capThreads, heavyCmd } from '../../core/lib/ffthreads.mjs'
import { GLANCE_DIR, GLANCE_JSON, GLANCE_PNG, SIZES, competitors, glanceStamp, thumbnailImages } from './glance.mjs'

const FONT = '/System/Library/Fonts/Supplemental/Arial.ttf'
const BG = '0x0f0f0f'
const PER_ROW = 3 // competitors next to each candidate in the big rows
const SMALL_COLS = 7

function ffmpeg(args) {
  const [cmd, full] = heavyCmd('ffmpeg', capThreads(['-v', 'error', '-y', ...args]))
  const r = spawnSync(cmd, full, { encoding: 'utf8' })
  if (r.error) throw new Error(`ffmpeg not found (brew install ffmpeg): ${r.error.message}`)
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${(r.stderr || '').trim().split('\n').slice(-2).join(' ')}`)
}

// fill the 16:9 box like the feed does (a 4:3 hqdefault loses its black bars)
const fill = ({ width, height }) => `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1`
const safe = (s) => String(s).replace(/[^A-Za-z0-9 #-]/g, '')

/** One tile: the image (or a grey "no image" card) at the size, with a label strip under it. */
function tile(src, size, label, ours, out) {
  const lh = size.height >= 150 ? 22 : 16
  const text = existsSync(FONT) ? `,drawtext=fontfile=${FONT}:text='${safe(label)}':x=4:y=h-${lh - 3}:fontsize=${lh - 6}:fontcolor=${ours ? '0xffd400' : '0x9a9a9a'}` : ''
  const pad = `pad=iw:ih+${lh}:0:0:color=${ours ? '0x2a2400' : BG}${text}`
  if (src) ffmpeg(['-i', src, '-vf', `${fill(size)},${pad}`, '-frames:v', '1', out])
  else ffmpeg(['-f', 'lavfi', '-i', `color=c=0x303030:s=${size.width}x${size.height}`, '-vf', `${pad}${existsSync(FONT) ? `,drawtext=fontfile=${FONT}:text='no image':x=(w-tw)/2:y=(h-${lh})/2:fontsize=${Math.round(size.height / 8)}:fontcolor=0xbbbbbb` : ''}`, '-frames:v', '1', out])
}

/** The width of an image, from ffprobe. */
function widthOf(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width', '-of', 'csv=p=0', file], { encoding: 'utf8' })
  const w = Number(String(r.stdout).trim())
  if (r.status !== 0 || !w) throw new Error(`ffprobe could not read ${file}`)
  return w
}

/** Tiles of one size into one picture, cols wide, in one ffmpeg call (xstack; a short last row stays background). */
function sheet(files, cols, size, out) {
  const gap = 6
  const margin = 8
  const w = size.width
  const h = size.height + (size.height >= 150 ? 22 : 16)
  const layout = files.map((_, k) => `${(k % cols) * (w + gap)}_${Math.floor(k / cols) * (h + gap)}`).join('|')
  const inputs = files.flatMap((f) => ['-i', f])
  const stack = files.length > 1 ? `${files.map((_, k) => `[${k}]`).join('')}xstack=inputs=${files.length}:layout=${layout}:fill=${BG}` : '[0]null'
  ffmpeg([...inputs, '-filter_complex', `${stack},pad=iw+${2 * margin}:ih+${2 * margin}:${margin}:${margin}:color=${BG}[v]`, '-map', '[v]', '-frames:v', '1', out])
}

/**
 * Renders the glance for the candidates in doc, in the video folder root. Returns { images, competitors, files, record }.
 * Throws with ffmpeg's reason when a render fails; a candidate whose named sketch or frame is missing throws first.
 */
export function renderGlance(root, doc, { now = new Date() } = {}) {
  const images = thumbnailImages(root, doc)
  const missing = images.filter((i) => i.problem)
  if (missing.length) throw new Error(missing.map((i) => i.problem).join('; '))
  if (!images.length) throw new Error('packaging/candidates.json has no thumbnail ideas')
  const comp = competitors(root, { max: PER_ROW * Math.max(images.length, 3) })
  const tmp = mkdtempSync(join(tmpdir(), 'yt-glance-'))
  const [big, small] = SIZES
  const files = { png: join(root, GLANCE_PNG), json: join(root, GLANCE_JSON), each: [] }
  try {
    mkdirSync(join(root, GLANCE_DIR), { recursive: true })
    for (const i of images) {
      if (!i.file) continue
      const each = join(root, GLANCE_DIR, `${i.id}.png`)
      ffmpeg(['-i', i.file, '-vf', `${fill(big)},scale=${big.width}:${big.height}:flags=lanczos`, '-frames:v', '1', each])
      files.each.push(each)
    }
    let n = 0
    const make = (src, size, label, ours) => {
      const out = join(tmp, `t${String(n++).padStart(3, '0')}.png`)
      tile(src, size, label, ours, out)
      return out
    }
    const compLabel = (c) => (c.rank ? `#${c.rank}` : safe(c.id).slice(0, 11))
    // big rows: ours first, then the next competitors in rank order
    const bigTiles = []
    images.forEach((i, k) => {
      bigTiles.push(make(i.file, big, `ours ${i.index}`, true))
      for (let j = 0; j < PER_ROW; j++) {
        const c = comp.items[k * PER_ROW + j] ?? comp.items[j]
        bigTiles.push(c ? make(c.file, big, compLabel(c), false) : make(null, big, '', false))
      }
    })
    // small rows: ours spread among the competitors, as a phone list mixes them
    const smallTiles = []
    const pool = [...comp.items]
    const gap = Math.max(1, Math.floor(pool.length / images.length))
    images.forEach((i) => {
      smallTiles.push(make(i.file, small, `ours ${i.index}`, true))
      for (const c of pool.splice(0, gap)) smallTiles.push(make(c.file, small, compLabel(c), false))
    })
    const top = join(tmp, 'top.png')
    const bottom = join(tmp, 'bottom.png')
    sheet(bigTiles, 1 + PER_ROW, big, top)
    sheet(smallTiles, Math.min(SMALL_COLS, smallTiles.length), small, bottom)
    mkdirSync(dirname(files.png), { recursive: true })
    const w = Math.max(widthOf(top), widthOf(bottom))
    ffmpeg(['-i', top, '-i', bottom, '-filter_complex', `[0]pad=${w}:ih:0:0:color=${BG}[a];[1]pad=${w}:ih:0:0:color=${BG}[b];[a][b]vstack=inputs=2[v]`, '-map', '[v]', '-frames:v', '1', files.png])
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
  const record = {
    version: 1,
    at: now.toISOString(),
    stamp: glanceStamp(images),
    sizes: SIZES.map((s) => `${s.width}x${s.height}`),
    thumbnails: images.map((i) => ({ id: i.id, source: i.rel, from: i.from, hash: i.hash, ...(i.file ? { small: join(GLANCE_DIR, `${i.id}.png`) } : {}) })),
    competitors: { from: comp.from, ids: comp.items.map((c) => c.id) },
  }
  writeFileSync(files.json, JSON.stringify(record, null, 2) + '\n')
  return { images, competitors: comp, files, record }
}
