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
    // a retimed clip (time map) names timeline length, not media length: its media use is the last time map value
    if (!m[0].endsWith('/>') && /^\s*<timeMap>/.test(xml.slice(m.index + m[0].length, m.index + m[0].length + 200))) continue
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

/**
 * overlay-join-gap: a beat with an overlay on a lane (the HUD strip, the picture-in-picture, the kinetic type) whose overlay ends
 * before the beat does, while the next beat on the spine starts its own overlay on that lane at its first frame. For the frames
 * between, the picture shows the footage with no overlay: a one or two frame flicker at the cut (a 30 fps overlay file on a 60 fps
 * beat with an odd frame count ends a frame short). A gap of `maxFrames` (default 6) or fewer is the glitch; a longer one is a
 * chosen early end and is not this rule's. Reads the XML; one message per join, with its timeline time.
 */
export function overlayJoinGaps(xml, { maxFrames = 6, fps = 60 } = {}) {
  const spine = /<spine>([\s\S]*?)<\/spine>/.exec(xml)?.[1] ?? ''
  const attr = (a, k) => new RegExp(`\\b${k}="([^"]*)"`).exec(a)?.[1]
  const beats = []
  let depth = 0
  for (const m of spine.matchAll(/<(\/?)asset-clip\b([^>]*?)(\/?)>/g)) {
    if (m[1]) { depth--; continue }
    const self = m[3] === '/'
    if (depth === 0) beats.push({ start: secOf(attr(m[2], 'start')) ?? 0, off: secOf(attr(m[2], 'offset')) ?? 0, dur: secOf(attr(m[2], 'duration')) ?? 0, name: attr(m[2], 'name') ?? '?', overlays: [] })
    else if (depth === 1 && Number(attr(m[2], 'lane')) > 0) beats[beats.length - 1].overlays.push({ lane: Number(attr(m[2], 'lane')), off: (secOf(attr(m[2], 'offset')) ?? 0) - beats[beats.length - 1].start, dur: secOf(attr(m[2], 'duration')) ?? 0 })
    if (!self) depth++
  }
  const out = []
  const frame = 1 / fps
  for (let i = 0; i + 1 < beats.length; i++) {
    const b = beats[i], n = beats[i + 1]
    for (const o of b.overlays) {
      const nextStarts = n.overlays.some(x => x.lane === o.lane && x.off < 1.5 * frame)
      const gap = (b.dur - o.off - o.dur) / frame // o.off is in the beat's own time, 0 at its first frame
      if (nextStarts && gap > 0.5 && gap <= maxFrames + 1e-6) {
        out.push(`overlay-join-gap at ${(b.off + b.dur).toFixed(3)} s: "${b.name}" has its lane ${o.lane} overlay end ${Math.round(gap)} frame(s) before the beat does, and the next beat's overlay starts at its first frame, so the footage shows with no overlay between them`)
      }
    }
  }
  return out
}
