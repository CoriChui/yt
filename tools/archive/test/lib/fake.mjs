// A throwaway home with a video folder and its output, and a bucket that is a folder on disk behind a fake rclone.
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { deepMerge, loadConfig } from '../../../core/lib/project.mjs'

export const md5 = (b) => crypto.createHash('md5').update(b).digest('hex')

export function world(t, { archive } = {}) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt archive ')))
  t.after(() => fs.rmSync(home, { recursive: true, force: true }))
  const base = path.join(home, 'Movies', 'yt')
  const output = path.join(base, 'my vid')
  const root = path.join(home, 'web', 'my vid')
  const config = deepMerge(structuredClone(loadConfig(null).config), { slug: 'my-vid', archive: archive ?? null, paths: { output, outputBase: base } })
  const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof text === 'string' || Buffer.isBuffer(text) ? text : JSON.stringify(text)); return file }
  fs.mkdirSync(output, { recursive: true })
  fs.mkdirSync(root, { recursive: true })
  const w = {
    home, base, output, root, config,
    out: (rel, text = `bytes of ${rel}`) => write(path.join(output, rel), text),
    put: (rel, text) => write(path.join(root, rel), text),
    home_: (rel, text) => write(path.join(home, rel), text),
    has: (rel) => fs.existsSync(path.join(output, rel)),
    key: (rel) => `Movies/yt/my vid/${rel}`,
    url: (p) => `file://${p.split('/').map(encodeURIComponent).join('/')}`,
    fcpxml(rel, sources) { w.out(rel, `<fcpxml>${sources.map((p) => `<media-rep src="${w.url(p)}"/>`).join('')}</fcpxml>`) },
    ship() { w.put('measure/shipped.json', { id: 'x' }) },
  }
  return w
}

/** An in-memory bucket with bucket.mjs's own interface. */
export function memoryBucket(home) {
  const objects = new Map()
  const b = {
    objects, noHash: new Set(), drop: new Set(), copied: [],
    async push(paths) { for (const p of paths) { b.copied.push(p); if (!b.drop.has(p)) objects.set(p, fs.readFileSync(path.join(home, p))) } },
    async list(paths) { return new Map(paths.filter((p) => objects.has(p)).map((p) => [p, { size: objects.get(p).length, md5: b.noHash.has(p) ? null : md5(objects.get(p)) }])) },
    async copy(from, to) { objects.set(to, objects.get(from)) },
    async pull(paths) { for (const p of paths) { const f = path.join(home, p); if (!objects.has(p) || fs.existsSync(f)) continue; fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, objects.get(p)) } },
    async read(p) { return objects.has(p) ? objects.get(p).toString() : null },
  }
  return b
}
