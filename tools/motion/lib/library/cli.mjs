// The library commands of `yt motion`: library, recipes, prompt, use. Each returns an exit code; output goes through
// out and err so tests can read it.
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { FOUNDATION_ROOT } from '../../../core/lib/foundation.mjs'
import { resolveProjectRoot } from '../../../core/lib/project.mjs'
import { TARGETS } from './compose.mjs'
import { libraryDir, loadCatalog, loadRecipes, promptOf } from './catalog.mjs'

export const LIBRARY_COMMANDS = ['library', 'recipes', 'prompt', 'use']
export const LIBRARY_USAGE = [
  'yt motion library [--port N]                      open the motion library page (browse, stack, save a recipe)',
  'yt motion recipes                                 list the saved recipes',
  'yt motion prompt <recipe> [--target video|hyperframes|still] [--length <sec>]   print the composed prompt',
  'yt motion use <recipe>                            hand a recipe to the video in this folder (writes motion.json "recipe")',
].join('\n')

class Refusal extends Error {}
const refuse = (m) => {
  throw new Refusal(m)
}

/** Splits args into positionals and --flag value pairs. Unknown flags are a refusal. */
function parse(args, allowed) {
  const pos = []
  const flags = {}
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a.startsWith('--')) {
      const k = a.slice(2)
      if (!allowed.includes(k)) refuse(`unknown option --${k}`)
      if (i + 1 >= args.length || args[i + 1].startsWith('--')) refuse(`--${k} needs a value`)
      flags[k] = args[++i]
    } else pos.push(a)
  }
  return { pos, flags }
}

function openLibrary(dir) {
  const { components, problems } = loadCatalog(dir)
  if (problems.length) refuse(`the library has problems:\n  ${problems.slice(0, 10).join('\n  ')}${problems.length > 10 ? `\n  ... and ${problems.length - 10} more` : ''}`)
  return components
}

function findRecipe(dir, components, id) {
  if (!id) refuse('give a recipe id (yt motion recipes lists them)')
  const { recipes } = loadRecipes(dir, new Set(components.map((c) => c.id)))
  const r = recipes.find((x) => x.id === id)
  if (!r) refuse(`no recipe "${id}"${recipes.length ? `. Saved recipes: ${recipes.map((x) => x.id).join(', ')}` : '. None are saved yet'}`)
  return r
}

function overrides(flags) {
  const o = {}
  if (flags.target !== undefined) {
    if (!TARGETS.includes(flags.target)) refuse(`--target must be one of ${TARGETS.join(', ')}`)
    o.target = flags.target
  }
  if (flags.length !== undefined) {
    const n = Number(flags.length)
    if (!(Number.isFinite(n) && n > 0)) refuse('--length must be a number of seconds above 0')
    o.lengthSec = n
  }
  return o
}

/** A minimal motion list, the same one a new video folder starts with (templates/project/motion.json). */
const emptyList = () => JSON.parse(readFileSync(join(FOUNDATION_ROOT, 'templates', 'project', 'motion.json'), 'utf8'))

/**
 * Runs one library command. ctx: { cwd, env, dir, out, err, startServer, waitFor }. Returns the exit code (0 or 1).
 * startServer and waitFor are for the library command only (tests replace them).
 */
export async function libraryMain(sub, args, ctx = {}) {
  const { cwd = process.cwd(), env = process.env, out = (s) => console.log(s), err = (s) => console.error(s) } = ctx
  const dir = ctx.dir ?? libraryDir(env)
  try {
    if (sub === 'library') {
      const { flags, pos } = parse(args, ['port'])
      if (pos.length) refuse('yt motion library takes no recipe')
      const port = flags.port === undefined ? 0 : Number(flags.port)
      if (!Number.isInteger(port) || port < 0 || port > 65535) refuse('--port must be a whole number from 0 to 65535')
      const components = openLibrary(dir)
      const start = ctx.startServer ?? (async (o) => (await import('./server.mjs')).startLibrary(o))
      const s = await start({ dir, port })
      out(`yt motion library: open this in the browser on this Mac (Ctrl-C stops it)\n  ${s.url}`)
      out(`${components.length} components. Recipes you save go to ${join(dir, 'recipes')}.`)
      out(`Leave this running; it stops after ${s.idleMinutes} minutes with no use.`)
      await (ctx.waitFor ?? (async (srv) => {
        let onInt
        const interrupted = new Promise((resolve) => {
          onInt = resolve
          process.once('SIGINT', onInt)
        })
        await Promise.race([srv.closed, interrupted])
        process.removeListener('SIGINT', onInt)
        await srv.close()
      }))(s)
      return 0
    }
    if (sub === 'recipes') {
      parse(args, [])
      const components = openLibrary(dir)
      const { recipes, problems } = loadRecipes(dir, new Set(components.map((c) => c.id)))
      for (const p of problems) err(`recipe problem: ${p}`)
      if (!recipes.length) out('No saved recipes yet. Build one in yt motion library.')
      for (const r of recipes) out(`${r.id}  ${r.target}, ${r.lengthSec} s, ${r.components.length} components  ${r.name}`)
      return problems.length ? 1 : 0
    }
    if (sub === 'prompt') {
      const { pos, flags } = parse(args, ['target', 'length'])
      if (pos.length !== 1) refuse('usage: yt motion prompt <recipe> [--target video|hyperframes|still] [--length <sec>]')
      const components = openLibrary(dir)
      out(promptOf(findRecipe(dir, components, pos[0]), components, overrides(flags)).text)
      return 0
    }
    if (sub === 'use') {
      const { pos } = parse(args, [])
      if (pos.length !== 1) refuse('usage: yt motion use <recipe>')
      const root = resolveProjectRoot({ cwd, env })
      if (!root) refuse('yt motion use: run it in a video folder (one with video.json)')
      const components = openLibrary(dir)
      const recipe = findRecipe(dir, components, pos[0])
      const text = promptOf(recipe, components).text
      const file = join(root, 'motion.json')
      let list
      if (existsSync(file)) {
        try {
          list = JSON.parse(readFileSync(file, 'utf8'))
        } catch (e) {
          refuse(`${file} is not valid JSON (${e.message}); fix it first`)
        }
        if (list === null || typeof list !== 'object' || Array.isArray(list)) refuse(`${file} is not a motion list (an object); fix it first`)
      } else list = emptyList()
      list.recipe = { id: recipe.id, name: recipe.name, target: recipe.target, lengthSec: recipe.lengthSec, prompt: text }
      const tmp = `${file}.${process.pid}.tmp`
      writeFileSync(tmp, `${JSON.stringify(list, null, 2)}\n`)
      renameSync(tmp, file)
      out(`Wrote recipe "${recipe.id}" (${recipe.target}, ${recipe.lengthSec} s) into ${file} under "recipe". The editor and the motion agents build from it.\n\n${text}`)
      return 0
    }
    refuse(`unknown library command "${sub}"`)
  } catch (e) {
    if (!(e instanceof Refusal)) throw e
    err(e.message.startsWith('yt motion') ? e.message : `yt motion ${sub}: ${e.message}`)
    return 1
  }
}
