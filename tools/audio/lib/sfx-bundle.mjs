// yt audio sfx inbox <zip|folder>: a licensed sound bundle (the Sonniss #GameAudioGDC bundles, say) into the library inbox.
// The sounds go to inbox/<bundle>/ with the bundle's folders kept (py/bundle.py unpacks them with the names fixed), one manifest
// record per sound with the bundle, the licence text, its URL and the proof (the licence PDF found in the bundle). A zip is
// moved into raw/<bundle>/ afterwards and kept there. Nothing is deleted or overwritten.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'
import { move } from './sfx-inbox.mjs'

const SCRIPT = path.join(FOUNDATION_ROOT, 'tools', 'audio', 'py', 'bundle.py')

// bundles whose licence is known: the record's fields come from here (checked against the existing sonniss records, 2026-12-05)
export const KNOWN_BUNDLES = [
  {
    match: /^Sonniss\.com-GDC(\d{4})-GameAudioBundle\d+of\d+(?:\s*\(\d+\))?\.zip$/i,
    bundle: (m) => `sonniss-gdc${m[1]}`,
    source: 'sonniss',
    licence: 'Sonniss #GameAudioGDC Bundle Licensing Agreement (royalty-free, commercial, no attribution, no AI training)',
    licenceUrl: 'https://sonniss.com/gameaudiogdc',
    pageUrl: 'https://sonniss.com/gameaudiogdc',
  },
]

const slug = (s) => String(s).normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)
const localDate = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/**
 * What a bundle is: { bundle, source, licence, licenceUrl, pageUrl }. A known bundle's name says it all; for any other one the
 * flags must give source, licence and licence URL (the bundle name defaults to the file's name).
 */
export function bundleInfo(src, { bundle = null, source = null, licence = null, licenceUrl = null, pageUrl = null } = {}) {
  const name = path.basename(src)
  for (const k of KNOWN_BUNDLES) {
    const m = k.match.exec(name)
    if (m) return { bundle: bundle ?? k.bundle(m), source: source ?? k.source, licence: licence ?? k.licence, licenceUrl: licenceUrl ?? k.licenceUrl, pageUrl: pageUrl ?? k.pageUrl }
  }
  if (!source || !licence || !licenceUrl) throw new Error(`${name} is not a bundle yt knows: give --source <name> --licence "<licence text>" --licence-url <url> [--bundle <name>] [--page <url>]`)
  if (!/^https?:\/\//.test(licenceUrl) || (pageUrl && !/^https?:\/\//.test(pageUrl))) throw new Error('--licence-url and --page must be http(s) addresses')
  return { bundle: bundle ?? slug(name.replace(/\.zip$/i, '')), source: slug(source), licence, licenceUrl, pageUrl: pageUrl ?? licenceUrl }
}

/** the licence PDF among the bundle's files: one named like a licence, else the only PDF; its path relative to the inbox */
export function licenceProof(files, bundle) {
  const pdfs = files.filter((f) => f.kind === 'pdf').map((f) => f.rel)
  const pick = pdfs.find((p) => /licen[cs]e|eula|terms/i.test(path.basename(p))) ?? (pdfs.length === 1 ? pdfs[0] : null)
  return pick ? `${bundle}/${pick}` : null
}

/** runs bundle.py; returns its { files, conflicts, unsafe } */
export function unpack(src, dest, { run = spawnSync } = {}) {
  const mode = fs.statSync(src).isDirectory() ? 'dir' : 'zip'
  const r = run('python3', ['-B', SCRIPT, mode, src, dest], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
  if (r.error) throw new Error(`could not start python3: ${r.error.message}`)
  if (r.status !== 0) throw new Error(`could not unpack ${path.basename(src)}: ${String(r.stderr).trim().split('\n').at(-1)}`)
  return JSON.parse(r.stdout)
}

/**
 * Files a bundle into <libraryDir>/inbox/<bundle>/. Every sound with no record yet gets one (a sound skipped because it was
 * already there at the same size, too, if it had none). The manifest is checked before anything is written and written once,
 * atomically. A zip outside raw/<bundle>/ is then moved there (left where it is when a file of that name is already there).
 * Returns { info, added, skipped, conflicts, unsafe, proof, zip: { from, to, moved } | null }.
 */
export function fileBundle({ src, libraryDir, flags = {}, now = new Date(), run, moveFile = move }) {
  if (!fs.existsSync(src)) throw new Error(`no bundle at ${src}`)
  const isDir = fs.statSync(src).isDirectory()
  if (!isDir && !/\.zip$/i.test(src)) throw new Error(`${path.basename(src)} is neither a zip nor a folder`)
  const info = bundleInfo(src, flags)
  const inbox = path.join(libraryDir, 'inbox')
  const manifestFile = path.join(inbox, 'manifest.json')
  let list = []
  if (fs.existsSync(manifestFile)) {
    try {
      list = JSON.parse(fs.readFileSync(manifestFile, 'utf8'))
    } catch (e) {
      throw new Error(`${manifestFile} is not valid JSON (${e.message}); nothing was unpacked`)
    }
    if (!Array.isArray(list)) throw new Error(`${manifestFile} must be a list of records; nothing was unpacked`)
  }
  const dest = path.join(inbox, info.bundle)
  fs.mkdirSync(dest, { recursive: true })
  const r = unpack(src, dest, { run })
  const proof = licenceProof(r.files, info.bundle) ?? list.find((x) => x.bundle && String(x.file).startsWith(`${info.bundle}/`) && x.licence_proof)?.licence_proof ?? null
  if (!proof) throw new Error(`no licence PDF in ${path.basename(src)} and none recorded for ${info.bundle} before: the records need one as proof. The sounds are unpacked in ${dest}; put the licence PDF there and run this again`)
  const have = new Set(list.map((x) => String(x.file).normalize('NFC')))
  const fetched = localDate(now)
  const added = [], skipped = []
  for (const f of r.files) {
    if (f.kind !== 'audio') continue
    const file = `${info.bundle}/${f.rel}`.normalize('NFC')
    if (!f.done) skipped.push(file)
    if (have.has(file)) continue
    have.add(file)
    const pack = f.rel.includes('/') ? f.rel.split('/')[0] : info.bundle
    added.push({ file, source: info.source, pack_or_category: pack, page_url: info.pageUrl, bundle: path.basename(src), licence: info.licence, licence_url: info.licenceUrl, licence_proof: proof, fetched })
  }
  if (added.length) {
    const tmp = `${manifestFile}.part`
    fs.writeFileSync(tmp, `${JSON.stringify([...list, ...added], null, 2)}\n`)
    fs.renameSync(tmp, manifestFile)
  }
  let zip = null
  if (!isDir) {
    const rawDir = path.join(libraryDir, 'raw', info.bundle)
    const to = path.join(rawDir, path.basename(src))
    if (path.resolve(src) === path.resolve(to)) zip = { from: src, to, moved: false }
    else if (fs.existsSync(to)) zip = { from: src, to, moved: false, why: 'a zip of that name is already in raw' }
    else {
      fs.mkdirSync(rawDir, { recursive: true })
      moveFile(src, to)
      zip = { from: src, to, moved: true }
    }
  }
  return { info, added, skipped, conflicts: r.conflicts, unsafe: r.unsafe, proof, zip }
}
