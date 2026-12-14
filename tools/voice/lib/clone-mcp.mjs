// The ElevenLabs MCP path for yt voice clone read (MCP generations cost half the credits). A CLI can't borrow the lead
// session's MCP connection, so it is two steps: `--mcp-jobs` writes the list of lines to make (text, voice, model,
// settings, where to save), the lead session generates each with the MCP speech tool and saves the audio into the inbox
// folder as <key>.<ext>, and `--mcp-import` turns those files into the same cache files the API path writes. No key is
// read and nothing is sent here. Lines the MCP tool can't make the same way (a pronunciation dictionary applies) stay on the API.
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

export const JOBS_FILE = 'clone-mcp-jobs.json'
export const inboxDir = (outDir) => path.join(outDir, 'mcp-inbox')

/** The MCP tool takes stability and similarity only: no style, speaker boost or neighbouring-line context. */
export function mcpSettings(settings = {}) {
  const unsupported = Object.keys(settings).filter((k) => !['stability', 'similarity_boost'].includes(k) && settings[k] !== 0 && settings[k] !== false)
  const out = {}
  if (settings.stability !== undefined) out.stability = settings.stability
  if (settings.similarity_boost !== undefined) out.similarity = settings.similarity_boost
  return { settings: out, unsupported }
}

/** A saved file for a key in the inbox (any extension, not a .part), or null. */
export function inboxFile(dir, key) {
  if (!fs.existsSync(dir)) return null
  const f = fs.readdirSync(dir).find((n) => n.startsWith(`${key}.`) && !n.endsWith('.part'))
  return f ? path.join(dir, f) : null
}

/** What goes in the jobs file for the lines still to make. apiOnly: lines that must use the API (their rules need the dictionary). */
export function buildJobs({ toMake, voiceId, cfg, outDir }) {
  const jobs = []
  const apiOnly = []
  const { settings, unsupported } = mcpSettings(cfg.read.settings)
  for (const it of toMake) {
    if (it.rules) { apiOnly.push({ n: it.line.n, beat: it.line.beat, why: 'pronunciation dictionary rules apply' }); continue }
    jobs.push({ n: it.line.n, beat: it.line.beat, key: it.key, text: it.body.text, save_as: path.join(inboxDir(outDir), it.key) })
  }
  return { version: 1, voiceId, model: cfg.read.model, voice_settings: settings, unsupported, inbox: inboxDir(outDir), jobs, apiOnly }
}

export function writeJobs(outDir, doc) {
  const file = path.join(outDir, JOBS_FILE)
  fs.mkdirSync(outDir, { recursive: true })
  fs.writeFileSync(file, `${JSON.stringify(doc, null, 2)}\n`)
  return file
}

/** Any audio file to a 48 kHz mono 16-bit WAV (the form the cache holds). */
export function convertToWav(from, to) {
  const r = spawnSync('ffmpeg', ['-y', '-v', 'error', '-i', from, '-ar', '48000', '-ac', '1', '-c:a', 'pcm_s16le', to], { encoding: 'utf8' })
  if (r.error) throw new Error(`ffmpeg not found (brew install ffmpeg): ${r.error.message}`)
  if (r.status !== 0) throw new Error(`could not read ${from}: ${String(r.stderr).trim().slice(0, 200)}`)
}

/**
 * Puts each saved MCP file into the cache. Returns { imported: items, left: items }. convert and the cache write are injectable.
 */
export function importInbox({ toMake, outDir, convert = convertToWav, log = () => {} }) {
  const dir = inboxDir(outDir)
  const imported = []
  const left = []
  for (const it of toMake) {
    const f = it.rules ? null : inboxFile(dir, it.key)
    if (!f) { left.push(it); continue }
    fs.mkdirSync(path.dirname(it.file), { recursive: true })
    const part = `${it.file}.part`
    try {
      convert(f, part)
      fs.renameSync(part, it.file)
    } catch (e) {
      fs.rmSync(part, { force: true })
      throw new Error(`line ${it.line.n}: ${e.message}`)
    }
    imported.push(it)
    log(`imported line ${it.line.n} from the MCP inbox`)
  }
  return { imported, left }
}
