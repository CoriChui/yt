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
