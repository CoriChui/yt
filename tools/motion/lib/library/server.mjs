// The motion library page's server: 127.0.0.1 only, under a random token path, stopping after some idle minutes
// (the same server the sound pages use: tools/audio/lib/sfx-server.mjs).
//
// Routes (every path is under /<token>/):
//   GET  /                     the page (ui/index.html)
//   GET  <file>                any file under the ui folder (fonts, css, js)
//   GET  compose.mjs           the composer, the same file the CLI imports
//   GET  api/components        { components: [...], problems: [...] }   problems is empty when the catalog is clean
//   GET  api/previews          previews.json: the preview kinds and their params
//   GET  api/recipes           { recipes: [...] }
//   POST api/recipes           body { name, id?, target?, lengthSec?, components: [id], note?, overwrite? }
//                              answers { recipe, use: "yt motion use <id>" }; 409 when the id exists and overwrite is not true
// The catalog is read again on every request, so a file edited while the page is open shows up on reload.
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { dirname, extname, join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { json, notFound, readBody, send, startTokenServer } from '../../../audio/lib/sfx-server.mjs'
import { libraryDir, loadCatalog, loadPreviews, loadRecipes, recipeFromRequest, saveRecipe } from './catalog.mjs'

const here = dirname(fileURLToPath(import.meta.url))
export const UI_DIR = join(here, '..', '..', 'library', 'ui')
export const COMPOSE_FILE = join(here, 'compose.mjs')

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.txt': 'text/plain; charset=utf-8',
}

/** A file under `root` for the path segments, or null: no dot-files, nothing outside the folder (links included), files only. */
export function staticFile(root, segs) {
  if (segs.some((s) => s.startsWith('.'))) return null
  const wanted = segs.length === 1 && segs[0] === '' ? ['index.html'] : segs
  if (wanted.some((s) => s === '')) return null
  let realRoot
  try {
    realRoot = realpathSync(root)
  } catch {
    return null
  }
  const file = join(realRoot, ...wanted)
  try {
    const real = realpathSync(file)
    if (!real.startsWith(realRoot + sep) || !statSync(real).isFile()) return null
    return real
  } catch {
    return null
  }
}

/**
 * Starts the page server. opts: dir (the library folder), uiDir, port (0 = any), idleMinutes (default 30).
 * Resolves { url, port, token, close, closed }.
 */
export async function startLibrary({ dir = libraryDir(), uiDir = UI_DIR, port = 0, idleMinutes = 30 } = {}) {
  const serve = (res, file) => send(res, 200, TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream', readFileSync(file))

  const handle = async (req, res, segs) => {
    const get = req.method === 'GET'
    const post = req.method === 'POST'
    if (segs[0] === 'api') {
      if (segs.length !== 2) return notFound(res)
      if (get && segs[1] === 'components') {
        const { components, problems } = loadCatalog(dir)
        return json(res, 200, { components, problems })
      }
      if (get && segs[1] === 'previews') return json(res, 200, loadPreviews(dir))
      if (get && segs[1] === 'recipes') {
        const { components } = loadCatalog(dir)
        const { recipes, problems } = loadRecipes(dir, new Set(components.map((c) => c.id)))
        return json(res, 200, { recipes, problems })
      }
      if (post && segs[1] === 'recipes') {
        const body = await readBody(req)
        const { components } = loadCatalog(dir)
        const recipe = recipeFromRequest(body, components)
        try {
          saveRecipe(dir, recipe, { overwrite: body.overwrite === true })
        } catch (e) {
          if (e.exists) return json(res, 409, { error: e.message, exists: true })
          throw e
        }
        return json(res, 200, { recipe, use: `yt motion use ${recipe.id}` })
      }
      return notFound(res)
    }
    if (!get) return notFound(res)
    if (segs.length === 1 && segs[0] === 'compose.mjs') return serve(res, COMPOSE_FILE)
    const file = staticFile(uiDir, segs)
    if (!file) return notFound(res)
    return serve(res, file)
  }

  const server = await startTokenServer({ port, idleMinutes, handle })
  return { ...server, idleMinutes }
}
