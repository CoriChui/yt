// The motion library on disk: component and recipe files, their checks, and saving a recipe.
//   assets/motion-library/components/<id>.json   one file per component (schema/motion-component.schema.json)
//   assets/motion-library/recipes/<id>.json      one file per saved recipe (schema/motion-recipe.schema.json)
//   assets/motion-library/references/<source>.json   links and search terms for upstream examples
//   assets/motion-library/previews.json          the preview kinds and their params
// YT_MOTION_LIBRARY points at another library folder (tests use it).
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { FOUNDATION_ROOT } from '../../../core/lib/foundation.mjs'
import { validate } from '../../../core/lib/validate.mjs'
import { findBannedWord, findEmDashes } from '../../../core/lib/text-rules.mjs'
import { compose } from './compose.mjs'

/** The tag for components made for screen recordings. */
export const SCREEN_TAG = 'screen'
/**
 * Which videos a component is for: screen recordings, designed motion scenes, or both. Every component file has one.
 * The loader turns screen and both into the screen tag, so anything that reads tags (yt motion suggest --screen,
 * yt doctor) counts them as screen. The tag is never written by hand.
 */
export const SCOPES = ['screen', 'scene', 'both']
export const inScreen = (c) => c?.scope === 'screen' || c?.scope === 'both'
export const inScene = (c) => c?.scope === 'scene' || c?.scope === 'both'
/** The numbers tagged UNVERIFIED: the catalog's mark for weak evidence (a blog figure, a search summary, or a value no source publishes). */
export const unverifiedOf = (c) => (c?.numbers ?? []).filter((n) => n.tag === 'UNVERIFIED')

export const CAT_ORDER = ['style', 'camera', 'lens', 'transition', 'animation', 'light-grade', 'type', 'sound']

export function libraryDir(env = process.env) {
  return env.YT_MOTION_LIBRARY ? resolve(env.YT_MOTION_LIBRARY) : join(FOUNDATION_ROOT, 'assets', 'motion-library')
}

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'))
const jsonFiles = (dir) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')).sort() : [])

export function loadPreviews(dir = libraryDir()) {
  return readJson(join(dir, 'previews.json'))
}

/** A safe id from a name: lower-case words joined by hyphens, at most 48 characters, or null when nothing usable is left. */
export function safeId(s) {
  const id = String(s ?? '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48).replace(/-+$/g, '')
  return id || null
}
export const isSafeId = (s) => typeof s === 'string' && /^[a-z0-9][a-z0-9-]{0,47}$/.test(s)

const isHex = (v) => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v)

/** Problems with one preview's params against the kind's spec in previews.json. */
export function previewProblems(preview, previews) {
  const spec = previews.kinds?.[preview?.kind]
  if (!spec) return [`preview kind "${preview?.kind}" is not in previews.json`]
  const params = preview.params ?? {}
  const out = []
  for (const k of Object.keys(params)) if (!(k in spec.params)) out.push(`preview param "${k}" is not a param of ${preview.kind}`)
  for (const [k, p] of Object.entries(spec.params)) {
    const v = params[k]
    if (v === undefined) {
      if (!p.optional) out.push(`preview param "${k}" is missing`)
      continue
    }
    const bad = (why) => out.push(`preview param "${k}" ${why}`)
    switch (p.type) {
      case 'int':
        if (!Number.isInteger(v) || v < p.min || v > p.max) bad(`must be a whole number from ${p.min} to ${p.max}`)
        break
      case 'number':
        if (typeof v !== 'number' || !Number.isFinite(v) || v < p.min || v > p.max) bad(`must be a number from ${p.min} to ${p.max}`)
        break
      case 'enum':
        if (!p.values.includes(v)) bad(`must be one of ${p.values.join(', ')}`)
        break
      case 'colors':
        if (!Array.isArray(v) || v.length < p.min || v.length > p.max || !v.every(isHex)) bad(`must be ${p.min} to ${p.max} hex colours`)
        break
      case 'color-or-null':
        if (v !== null && !isHex(v)) bad('must be a hex colour or null')
        break
      case 'numbers':
        if (!Array.isArray(v) || !v.every((x) => typeof x === 'number' && x >= p.min && x <= p.max)) bad(`must be a list of numbers from ${p.min} to ${p.max}`)
        break
      case 'string':
        if (typeof v !== 'string' || v.length === 0 || v.length > p.maxLength) bad(`must be text of 1 to ${p.maxLength} characters`)
        break
      case 'bool':
        if (typeof v !== 'boolean') bad('must be true or false')
        break
      default:
        out.push(`previews.json: unknown param type "${p.type}"`)
    }
  }
  if (preview.live !== undefined) out.push(...liveProblems(preview, previews))
  return out
}

/** Problems in preview.live: the subject must be in previews.json live.subjects and show this kind; text stays short. */
function liveProblems(preview, previews) {
  const live = preview.live
  if (!live || typeof live !== 'object') return ['preview live must be an object']
  const subject = previews.live?.subjects?.[live.subject]
  if (!subject) return [`preview live subject "${live.subject}" is not in previews.json`]
  const out = []
  if (!subject.kinds.includes(preview.kind)) out.push(`preview live subject "${live.subject}" cannot show kind ${preview.kind}`)
  if (live.text !== undefined) {
    if (typeof live.text !== 'string' || !live.text.trim() || live.text.length > 24) out.push('preview live text must be 1 to 24 characters')
    else if (live.text.trim().split(/\s+/).length > 3) out.push('preview live text must be at most 3 words')
    if (preview.kind !== 'type') out.push('preview live text only works with the type kind')
  }
  if (live.palette !== undefined && (!Array.isArray(live.palette) || live.palette.length < 2 || !live.palette.every(isHex))) out.push('preview live palette must be 2 or more hex colours')
  return out
}

/** Text rules for a file's raw text: no em-dash, never the runtime's name. */
function textProblems(label, text) {
  const out = []
  for (const h of findEmDashes(text)) out.push(`${label}:${h.line}: has an em-dash`)
  for (const h of findBannedWord(text)) out.push(`${label}:${h.line}: names the agent runtime`)
  return out
}

/** Every problem in the component files of a library folder, plus the components that loaded. */
export function loadCatalog(dir = libraryDir()) {
  const problems = []
  let previews
  try {
    previews = loadPreviews(dir)
  } catch (e) {
    return { components: [], problems: [`previews.json: ${e.message}`] }
  }
  const loaded = []
  for (const f of jsonFiles(join(dir, 'components'))) {
    const label = `components/${f}`
    const file = join(dir, 'components', f)
    const raw = readFileSync(file, 'utf8')
    problems.push(...textProblems(label, raw))
    let comp
    try {
      comp = JSON.parse(raw)
    } catch (e) {
      problems.push(`${label}: not JSON (${e.message})`)
      continue
    }
    const errs = validate('motion-component', comp)
    problems.push(...errs.map((m) => `${label}: ${m}`))
    if (comp?.id && `${comp.id}.json` !== f) problems.push(`${label}: the id "${comp.id}" does not match the file name`)
    if (errs.length === 0) {
      problems.push(...previewProblems(comp.preview, previews).map((m) => `${label}: ${m}`))
      if (!Array.isArray(comp.tags)) comp.tags = []
      if (comp.tags.includes(SCREEN_TAG)) problems.push(`${label}: the screen tag comes from scope; set "scope" and drop the tag`)
      else if (inScreen(comp)) comp.tags.push(SCREEN_TAG)
    }
    loaded.push(comp)
  }
  const ids = new Set(loaded.map((c) => c?.id))
  for (const c of loaded) {
    if (!c || typeof c !== 'object') continue
    for (const g of c.goes ?? []) {
      if (g === c.id) problems.push(`${c.id}: goes points at itself`)
      else if (!ids.has(g)) problems.push(`${c.id}: goes points at "${g}", which is not in the library`)
    }
    for (const k of Object.keys(c.clashes ?? {})) {
      if (k === c.id) problems.push(`${c.id}: clashes with itself`)
      else if (!ids.has(k)) problems.push(`${c.id}: clashes with "${k}", which is not in the library`)
    }
  }
  const rank = (c) => CAT_ORDER.indexOf(c.cat)
  const components = loaded.filter((c) => c && typeof c === 'object' && typeof c.id === 'string').sort((a, b) => rank(a) - rank(b) || a.id.localeCompare(b.id))
  return { components, problems }
}

/** Load upstream links for reference searches. Recipe and preview callers use loadCatalog alone. */
export function loadReferenceIndex(dir, components) {
  const entries = []
  const problems = []
  const indexes = []
  const ids = new Set(components.map((component) => component.id))
  const referenceIds = new Set()
  const folder = join(dir, 'references')
  for (const file of jsonFiles(folder)) {
    const label = `references/${file}`
    let index
    try {
      index = readJson(join(folder, file))
    } catch (error) {
      problems.push(`${label}: ${error.message}`)
      continue
    }
    const errors = validate('motion-reference-index', index)
    if (errors.length) {
      problems.push(...errors.map((message) => `${label}: ${message}`))
      continue
    }
    indexes.push({ name: index.source, url: index.url, count: index.entries.length })
    for (const entry of index.entries) {
      if (ids.has(entry.id) || referenceIds.has(entry.id)) problems.push(`${label}: duplicate id "${entry.id}"`)
      if (entry.component && !ids.has(entry.component)) problems.push(`${label}: unknown component "${entry.component}" for "${entry.id}"`)
      referenceIds.add(entry.id)
      entries.push({ ...entry, source: index.source })
    }
  }
  return { entries, indexes, problems }
}

/** Problems in one recipe object: its schema, its component ids against the library, and the text rules on its strings. */
export function recipeProblems(recipe, ids) {
  const out = validate('motion-recipe', recipe)
  if (out.length) return out
  for (const id of recipe.components) if (!ids.has(id)) out.push(`recipe "${recipe.id}": component "${id}" is not in the library`)
  out.push(...textProblems(`recipe "${recipe.id}"`, JSON.stringify(recipe, null, 2)))
  return out
}

export function loadRecipes(dir = libraryDir(), ids = null) {
  const problems = []
  const recipes = []
  for (const f of jsonFiles(join(dir, 'recipes'))) {
    const label = `recipes/${f}`
    let r
    try {
      r = readJson(join(dir, 'recipes', f))
    } catch (e) {
      problems.push(`${label}: not JSON (${e.message})`)
      continue
    }
    const errs = ids ? recipeProblems(r, ids) : validate('motion-recipe', r)
    problems.push(...errs.map((m) => `${label}: ${m}`))
    if (r?.id && `${r.id}.json` !== f) problems.push(`${label}: the id "${r.id}" does not match the file name`)
    if (errs.length === 0) recipes.push(r)
  }
  recipes.sort((a, b) => a.id.localeCompare(b.id))
  return { recipes, problems }
}

/** The components of a recipe, in strip order, from the catalog. Throws a plain message for an id the library lacks. */
export function recipeComponents(recipe, components) {
  const byId = new Map(components.map((c) => [c.id, c]))
  return recipe.components.map((id) => {
    const c = byId.get(id)
    if (!c) throw new Error(`recipe "${recipe.id}" uses "${id}", which is not in the library`)
    return c
  })
}

/** The composed prompt of a saved recipe, with optional target and length overrides. */
export function promptOf(recipe, components, { target, lengthSec } = {}) {
  return compose({ components: recipeComponents(recipe, components), target: target ?? recipe.target, lengthSec: lengthSec ?? recipe.lengthSec })
}

/**
 * Builds a recipe from a save request { id?, name, target, lengthSec, components, note? }: checks it against the library and fills
 * id (from the name), created and the composed prompt. Throws a plain message on a refusal.
 */
export function recipeFromRequest(body, components, now = new Date()) {
  if (!body || typeof body !== 'object') throw new Error('the recipe must be an object')
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  if (!name) throw new Error('the recipe needs a name')
  const id = body.id === undefined ? safeId(name) : body.id
  if (!isSafeId(id)) throw new Error('the recipe id must be lower-case letters, digits and hyphens')
  if (!Array.isArray(body.components) || body.components.length === 0) throw new Error('the recipe needs at least one component')
  const target = body.target ?? 'video'
  const lengthSec = body.lengthSec ?? 6
  const recipe = {
    id, name, target, lengthSec, components: body.components,
    created: now.toISOString().replace(/\.\d+Z$/, 'Z'),
    prompt: '',
  }
  if (typeof body.note === 'string' && body.note.trim()) recipe.note = body.note.trim()
  if (body.status !== undefined) recipe.status = body.status
  if (typeof body.shot === 'string' && body.shot.trim()) recipe.shot = body.shot.trim()
  const byId = new Map(components.map((c) => [c.id, c]))
  for (const cid of recipe.components) if (!byId.has(cid)) throw new Error(`"${cid}" is not in the library`)
  recipe.prompt = promptOf(recipe, components).text
  const errs = recipeProblems(recipe, new Set(byId.keys()))
  if (errs.length) throw new Error(errs[0])
  return recipe
}

/** Writes a recipe file. Refuses to replace one unless `overwrite` is true. Returns the file path. */
export function saveRecipe(dir, recipe, { overwrite = false } = {}) {
  if (!isSafeId(recipe.id)) throw new Error('the recipe id must be lower-case letters, digits and hyphens')
  const folder = join(dir, 'recipes')
  mkdirSync(folder, { recursive: true })
  const file = join(folder, `${recipe.id}.json`)
  if (existsSync(file) && !overwrite) {
    const e = new Error(`a recipe named "${recipe.id}" already exists`)
    e.exists = true
    throw e
  }
  const tmp = `${file}.${process.pid}.tmp`
  writeFileSync(tmp, `${JSON.stringify(recipe, null, 2)}\n`)
  renameSync(tmp, file)
  return file
}
