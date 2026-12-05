// The glove library (trace.gloves: a module that exports GLOVES, { name: { r: {d, at, crease?, ownBean?}, l: {...} } }) as
// JSON for the python tracer: { '<name>.r': {d, at, crease, ownBean}, ... }. The file is rewritten only when it changes, so
// the tracer's glove rasters (cached by this file's time) stay valid between runs.
// The traced-hands module (trace.hands, KEY_TRACED), when given and present, is merged on top: a hand traced this run is
// found at once, even when the library module does not import it.
// usage: node gloves-json.mjs <gloves module> <out.json> [hands module]
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

/** GLOVES flattened to '<name>.<side>' entries */
export function flatGloves(GLOVES) {
  const out = {}
  for (const [n, g] of Object.entries(GLOVES ?? {})) for (const s of ['r', 'l']) if (g?.[s]) out[`${n}.${s}`] = { d: g[s].d, at: g[s].at, crease: g[s].crease ?? '', ownBean: !!g[s].ownBean }
  return out
}

/** writes text to file unless the file already holds it; true when written */
export function writeIfChanged(file, text) {
  if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text) return false
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, text)
  return true
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [mod, out, hands] = process.argv.slice(2)
  if (!mod || !out) { console.error('usage: node gloves-json.mjs <gloves module> <out.json>'); process.exit(2) }
  const { GLOVES } = await import(pathToFileURL(path.resolve(mod)).href)
  if (!GLOVES) { console.error(`${mod} exports no GLOVES`); process.exit(1) }
  let flat = flatGloves(GLOVES)
  if (hands && fs.existsSync(hands)) {
    const { KEY_TRACED } = await import(`${pathToFileURL(path.resolve(hands)).href}?t=${Date.now()}`)
    for (const [k, v] of Object.entries(KEY_TRACED ?? {})) flat[k] = { d: v.d, at: v.at, crease: v.crease ?? '', ownBean: !!v.ownBean }
  }
  writeIfChanged(out, JSON.stringify(flat))
  console.log(Object.keys(flat).length, 'gloves')
}
