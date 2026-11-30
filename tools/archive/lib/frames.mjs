// A numbered frame sequence can go when the film made from it is beside it: the same count and the same pictures.
import { spawnSync } from 'node:child_process'
import path from 'node:path'

const FRAME = /^(.*?)(\d+)\.(png|jpe?g|webp|tiff?|exr)$/i
const FILM = /\.(mp4|mov|mkv|webm)$/i
const MIN = 24
const AT = [0.05, 0.3, 0.5, 0.7, 0.95]
const SSIM = 0.97

/** The frame sequences among `files` ([{ rel }]): [{ dir, files: [rel in number order] }]. A gap in the numbers is no sequence. */
export function sequences(files) {
  const groups = new Map()
  for (const { rel } of files) {
    const m = FRAME.exec(path.posix.basename(rel))
    if (!m) continue
    const dir = path.posix.dirname(rel)
    const k = `${dir}\0${m[1]}\0${m[3].toLowerCase()}`
    if (!groups.has(k)) groups.set(k, { dir, list: [] })
    groups.get(k).list.push({ rel, n: Number(m[2]) })
  }
  const out = []
  for (const { dir, list } of groups.values()) {
    if (list.length < MIN) continue
    list.sort((a, b) => a.n - b.n)
    if (list.some((f, i) => i && f.n !== list[i - 1].n + 1)) continue
    out.push({ dir, files: list.map((f) => f.rel) })
  }
  return out
}

/** The films that could be made from a sequence in `dir`: in that folder or the two above it. */
export function filmsNear(files, dir) {
  const up = [dir, path.posix.dirname(dir), path.posix.dirname(path.posix.dirname(dir))].filter((d, i, all) => d !== '.' && all.indexOf(d) === i)
  return files.filter((f) => FILM.test(f.rel) && up.includes(path.posix.dirname(f.rel)))
}

const run = (cmd, args) => spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 26 })

/** { frames, width, fps } of a film or a picture, or null when it can't be read. */
export function probe(file, exec = run) {
  const r = exec('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=nb_frames,width,avg_frame_rate', '-of', 'json', file])
  try {
    const s = JSON.parse(r.stdout).streams[0]
    const [a, b] = s.avg_frame_rate.split('/').map(Number)
    return { frames: Number(s.nb_frames) || 0, width: s.width, fps: a / b || 0 }
  } catch {
    return null
  }
}

/** How alike frame `k` of the film and the picture are, 0 to 1. */
export function likeness(film, fps, k, picture, exec = run) {
  const look = 'scale=640:360,format=rgb24,format=gray'
  const r = exec('ffmpeg', ['-hide_banner', '-nostdin', '-threads', '8', '-ss', String(Math.max(0, (k - 0.5) / fps)), '-i', film, '-i', picture, '-lavfi', `[0:v]trim=end_frame=1,${look}[a];[1:v]${look}[b];[a][b]ssim`, '-f', 'null', '-'])
  return Number(/All:([\d.]+)/.exec(r.stderr ?? '')?.[1] ?? 0)
}

/** The film (rel) that shows every frame of the sequence, or null. `abs` turns a rel into a path on disk. */
export function filmOf(seq, films, abs, { probe: look = probe, likeness: alike = likeness } = {}) {
  const n = seq.files.length
  const width = films.length ? look(abs(seq.files[0]))?.width : null
  if (!width) return null
  for (const f of films) {
    const p = look(abs(f.rel))
    if (!p || !p.fps || Math.abs(p.frames - n) > 2 || p.width < width) continue
    if (AT.every((at) => { const k = Math.min(n - 1, Math.floor(n * at)); return alike(abs(f.rel), p.fps, k, abs(seq.files[k])) >= SSIM })) return f.rel
  }
  return null
}
