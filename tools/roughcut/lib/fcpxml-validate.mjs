// The FCPXML is checked against Apple's FCPXML 1.9 DTD before Resolve sees it. The DTD is Apple's
// file, so it is not kept in this repo: ./install downloads it once into the cache, from a pinned
// commit, and checks its sha256 (config "fcpxml.dtd").
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

/** { ok, errors } from xmllint; each error line names the file and line. */
export function validateFcpxml(file, { dtd }) {
  if (!fs.existsSync(dtd)) return { ok: false, errors: [`the FCPXML DTD is missing at ${dtd}; run ./install`] }
  const r = spawnSync('xmllint', ['--noout', '--dtdvalid', dtd, file], { encoding: 'utf8' })
  if (r.error) return { ok: false, errors: [`xmllint not found: ${r.error.message}`] }
  const errors = r.status === 0 ? [] : r.stderr.split('\n').filter(l => /error/.test(l)).map(l => l.trim())
  return { ok: r.status === 0, errors: r.status === 0 ? [] : errors.length ? errors : [r.stderr.trim()] }
}

const sha = bytes => createHash('sha256').update(bytes).digest('hex')

/** Downloads the DTD when it is missing or wrong, and refuses one whose checksum differs from the pin. */
export async function ensureDtd({ file, url, sha256 }, { fetchBytes = async u => Buffer.from(await (await fetch(u)).arrayBuffer()) } = {}) {
  if (fs.existsSync(file) && sha(fs.readFileSync(file)) === sha256) return { file, fetched: false }
  const bytes = await fetchBytes(url)
  if (sha(bytes) !== sha256) throw new Error(`the FCPXML DTD from ${url} has the wrong checksum (got ${sha(bytes)}, pinned ${sha256}); not saved`)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, bytes)
  return { file, fetched: true }
}

const secOf = t => { const m = /^(\d+)(?:\/(\d+))?s$/.exec(t ?? ''); return m ? Number(m[1]) / Number(m[2] ?? 1) : null }

/**
 * Asset-clips that ask for media past their asset: start + duration beyond the asset's duration, by more than a thousandth of a
 * frame. Resolve shows black for the missing frames. Reads the XML text; returns one message per clip.
 */
export function assetOverruns(xml) {
  const assets = {}
  for (const m of xml.matchAll(/<asset\b[^>]*>/g)) {
    const id = /\bid="([^"]+)"/.exec(m[0])?.[1]
    const dur = secOf(/\bduration="([^"]+)"/.exec(m[0])?.[1])
    const name = /\bname="([^"]*)"/.exec(m[0])?.[1] ?? id
    if (id && dur !== null) assets[id] = { dur, name }
  }
  const out = []
  for (const m of xml.matchAll(/<asset-clip\b[^>]*>/g)) {
    const ref = /\bref="([^"]+)"/.exec(m[0])?.[1]
    const a = assets[ref]
    if (!a) continue
    const start = secOf(/\bstart="([^"]+)"/.exec(m[0])?.[1]) ?? 0
    const dur = secOf(/\bduration="([^"]+)"/.exec(m[0])?.[1])
    const off = /\boffset="([^"]+)"/.exec(m[0])?.[1]
    const label = /\bname="([^"]*)"/.exec(m[0])?.[1] ?? ref
    if (dur === null) continue
    const frame = 1 / 60
    if (start + dur > a.dur + 1e-6) out.push(`asset-clip "${label}" (offset ${off}) uses ${(start + dur).toFixed(4)} s of ${a.name}, which is only ${a.dur.toFixed(4)} s long (${((start + dur - a.dur) / frame).toFixed(1)} frames at 60 fps past the end)`)
  }
  return out
}
