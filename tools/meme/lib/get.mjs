// yt meme get: fetch and process each picked candidate into the video's meme folder.
// A failed candidate switches once to the next one. A second failure drops the meme.
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileSeconds } from '../../roughcut/lib/music.mjs'

/** YouTube refused the download (python exit 3). proposal holds what was fetched before the block. */
export class YouTubeBlocked extends Error {
  constructor(message, proposal = null, notes = []) {
    super(message)
    this.name = 'YouTubeBlocked'
    this.proposal = proposal
    this.notes = notes
  }
}

const lastLine = (r) => String(r.stderr || r.stdout || '').trim().split('\n').filter(Boolean).at(-1) || `exit ${r.status}`

// "4-9" stays as is; { start, end } becomes "start-end".
const sectionArg = (s) => (s && typeof s === 'object' ? `${s.start}-${s.end}` : s)

// Fetches, processes and measures one candidate. Returns { ok: true, raw, durSec } or { ok: false, why }. Exit 3 throws.
function tryCandidate(m, url, { settings, run, seconds }, file) {
  const blocked = (r) => {
    if (r.status === 3) throw new YouTubeBlocked(lastLine(r))
  }
  const fetchArgs = [m.kind, url]
  if (m.kind === 'clip' && m.section) fetchArgs.push('--section', String(sectionArg(m.section)))
  const f = run('fetch', fetchArgs)
  blocked(f)
  if (f.status !== 0) return { ok: false, why: lastLine(f) }
  let raw
  try {
    raw = JSON.parse(f.stdout).file
  } catch {
    raw = null
  }
  if (!raw) return { ok: false, why: 'fetch printed no file' }
  const procArgs = [m.kind, raw, file]
  if (m.kind === 'sound') procArgs.push('--max-sec', String(settings.soundMaxSec))
  const p = run('process', procArgs)
  blocked(p)
  if (p.status !== 0) return { ok: false, why: lastLine(p) }
  try {
    return { ok: true, raw, durSec: seconds(file) }
  } catch (e) {
    return { ok: false, why: e.message }
  }
}

/**
 * Fetches and processes every live meme. Returns { proposal, dropped, notes } where notes has one line per meme.
 * Skips a meme whose file exists and was fetched from the url it now picks. Struck memes are left alone. A tool drop sets dropped: { why } (struck stays the owner's); a rerun retries it.
 * seconds(file) reads a file's length; it is a parameter so tests need no ffprobe.
 */
export function getMemes(proposal, { memeDir, settings, run, seconds = fileSeconds }) {
  const out = structuredClone(proposal)
  const dropped = []
  const notes = []
  mkdirSync(memeDir, { recursive: true })
  for (const m of out.memes) {
    if (m.struck) continue
    const file = join(memeDir, `${m.id}${m.kind === 'clip' ? '.mp4' : '.wav'}`)
    if (m.file && existsSync(m.file) && m.fetchedUrl === m.candidates[m.pick]?.url) {
      delete m.dropped
      notes.push(`meme ${m.n} "${m.name}": reused`)
      continue
    }
    const first = m.pick
    let result
    try {
      result = tryCandidate(m, m.candidates[m.pick].url, { settings, run, seconds }, file)
      if (!result.ok && m.pick + 1 < m.candidates.length) {
        m.pick += 1
        result = tryCandidate(m, m.candidates[m.pick].url, { settings, run, seconds }, file)
      }
    } catch (e) {
      if (e instanceof YouTubeBlocked) Object.assign(e, { proposal: out, notes })
      throw e
    }
    if (!result.ok) {
      m.pick = first
      m.file = null
      m.dropped = { why: result.why }
      dropped.push({ n: m.n, name: m.name, why: result.why })
      notes.push(`meme ${m.n} "${m.name}": dropped: ${result.why}`)
      continue
    }
    m.file = file
    m.raw = result.raw
    m.fetchedUrl = m.candidates[m.pick].url
    m.vaultId = null
    m.section ??= null
    m.durSec = result.durSec
    delete m.dropped
    notes.push(`meme ${m.n} "${m.name}": ${m.pick === first ? 'fetched' : `switched to candidate ${m.pick}`}`)
  }
  return { proposal: out, dropped, notes }
}
