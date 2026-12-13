// The library commands of `yt motion`: library, recipes, prompt, use. Each returns an exit code; output goes through
// out and err so tests can read it.
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ChannelError, DEFAULT_CHANNEL, channelId } from '../../../core/lib/channel.mjs'
import { FOUNDATION_ROOT } from '../../../core/lib/foundation.mjs'
import { withMotionLock } from '../../../core/lib/motion-lock.mjs'
import { resolveProjectRoot } from '../../../core/lib/project.mjs'
import { CAT_LABEL, TARGETS } from './compose.mjs'
import { isSafeId, libraryDir, loadCatalog, loadRecipes, loadReferenceIndex, promptOf, recipeFromRequest, safeId, saveRecipe } from './catalog.mjs'
import { findReferences, matchScore, suggestStack, words } from './suggest.mjs'

export const LIBRARY_COMMANDS = ['library', 'recipes', 'prompt', 'use', 'suggest']
export const LIBRARY_USAGE = [
  'yt motion library [--port N]                      open the motion library page (browse, stack, save a recipe)',
  'yt motion recipes                                 list the saved recipes',
  'yt motion prompt <recipe> [--target video|hyperframes|still] [--length <sec>]   print the composed prompt',
  'yt motion use <recipe>                            hand a recipe to the video in this folder (writes motion.json "recipe")',
  'yt motion suggest "<what the shot says>" [--screen] [--pick id,id,...]   propose a stack, save it as a draft recipe (in the video folder when run in one)',
  'yt motion suggest "<what the shot says>" --references [--screen]       list up to three components and examples without saving a recipe',
  'yt motion suggest --references                                        list the upstream catalogs indexed for lookup',
].join('\n')

class Refusal extends Error {}
const refuse = (m) => {
  throw new Refusal(m)
}

/** Splits args into positionals and --flag value pairs. Unknown flags are a refusal. */
function parse(args, allowed, bools = []) {
  const pos = []
  const flags = {}
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a.startsWith('--')) {
      const k = a.slice(2)
      if (bools.includes(k)) {
        flags[k] = true
        continue
      }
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

// Drafts from `yt motion suggest` run in a video folder live in that folder, never in the foundation library.
const draftsDir = (root) => join(root, 'motion-drafts')

// The library's recipes plus this video folder's drafts (when run in one). A library recipe wins on a clashing id.
function allRecipes(dir, components, root) {
  const ids = new Set(components.map((c) => c.id))
  const lib = loadRecipes(dir, ids)
  if (!root || !existsSync(join(draftsDir(root), 'recipes'))) return lib
  const own = loadRecipes(draftsDir(root), ids)
  const taken = new Set(lib.recipes.map((r) => r.id))
  const recipes = [...lib.recipes, ...own.recipes.filter((r) => !taken.has(r.id))].sort((a, b) => a.id.localeCompare(b.id))
  return { recipes, problems: [...lib.problems, ...own.problems.map((m) => `${draftsDir(root)}/${m}`)] }
}

function findRecipe(dir, components, id, root = null) {
  if (!id) refuse('give a recipe id (yt motion recipes lists them)')
  const { recipes } = allRecipes(dir, components, root)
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
      const { recipes, problems } = allRecipes(dir, components, resolveProjectRoot({ cwd, env }))
      for (const p of problems) err(`recipe problem: ${p}`)
      if (!recipes.length) out('No saved recipes yet. Build one in yt motion library.')
      for (const r of recipes) out(`${r.id}  ${r.target}, ${r.lengthSec} s, ${r.components.length} components  ${r.name}${r.status === "draft" ? " (draft)" : ""}`)
      return problems.length ? 1 : 0
    }
    if (sub === 'prompt') {
      const { pos, flags } = parse(args, ['target', 'length'])
      if (pos.length !== 1) refuse('usage: yt motion prompt <recipe> [--target video|hyperframes|still] [--length <sec>]')
      const components = openLibrary(dir)
      out(promptOf(findRecipe(dir, components, pos[0], resolveProjectRoot({ cwd, env })), components, overrides(flags)).text)
      return 0
    }
    if (sub === 'use') {
      const { pos } = parse(args, [])
      if (pos.length !== 1) refuse('usage: yt motion use <recipe>')
      const root = resolveProjectRoot({ cwd, env })
      if (!root) refuse('yt motion use: run it in a video folder (one with video.json)')
      const components = openLibrary(dir)
      const recipe = findRecipe(dir, components, pos[0], root)
      const text = promptOf(recipe, components).text
      const file = join(root, 'motion.json')
      // read, change and write under the lock, so a designer's edit made a moment ago is never overwritten
      withMotionLock(file, () => {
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
      })
      out(`Wrote recipe "${recipe.id}" (${recipe.target}, ${recipe.lengthSec} s) into ${file} under "recipe". The editor and the motion agents build from it.\n\n${text}`)
      return 0
    }
    if (sub === 'suggest') {
      const { pos, flags } = parse(args, ['pick'], ['screen', 'references'])
      const shot = (pos[0] ?? '').trim().replace(/\s+/g, ' ')
      if (pos.length > 1 || (!shot && (pos.length || !flags.references))) refuse('usage: yt motion suggest "<what the shot says>" [--screen] [--references | --pick id,id,...]')
      if (shot.length > 300) refuse('the shot sentence is longer than 300 characters; say it in one sentence')
      const shotWords = words(shot)
      if (shot && !shotWords.length) refuse('the shot sentence has no words to match on; say what the shot shows')
      if (flags.references) {
        if (flags.pick !== undefined) refuse('--references and --pick are separate modes')
        const components = openLibrary(dir)
        const { entries, indexes, problems } = loadReferenceIndex(dir, components)
        if (problems.length) refuse(`the reference index has problems:\n  ${problems.slice(0, 10).join('\n  ')}`)
        if (!shot) {
          out(`yt motion library: ${components.length} local components, ${entries.length} upstream references`)
          for (const index of indexes) out(`  ${index.name} (${index.count}): ${index.url}`)
          return 0
        }
        const references = findReferences({ components, entries, shotWords, screen: flags.screen })
        out(`Shot: ${shot}`)
        if (!references.length) out('No matching references. Try naming the action or change the viewer should see.')
        for (const component of references) {
          const source = component.source ? ` (${component.source})` : ''
          out(`  ${component.id}${source}: ${component.desc}`)
          if (component.rule === 'warn') out(`    Rule warning: ${component.ruleNote}`)
          for (const example of component.examples.slice(0, 2)) out(`    ${example.label}: ${example.ref}`)
        }
        return 0
      }
      const pick = flags.pick === undefined ? [] : flags.pick.split(',').map((x) => x.trim()).filter(Boolean)
      if (flags.pick !== undefined && !pick.length) refuse('--pick needs component ids, separated by commas')
      // the channel: the video's own when run in a video folder, else the default one
      let channel = DEFAULT_CHANNEL
      const root = resolveProjectRoot({ cwd, env })
      if (root) {
        let video
        try {
          video = JSON.parse(readFileSync(join(root, 'video.json'), 'utf8'))
        } catch (e) {
          refuse(`${join(root, 'video.json')} is not valid JSON (${e.message}); fix it first`)
        }
        try {
          channel = channelId(video)
        } catch (e) {
          if (!(e instanceof ChannelError)) throw e
          refuse(e.message)
        }
      }
      const components = openLibrary(dir)
      const { picks, problems } = suggestStack({ components, shot, screen: flags.screen === true, pick })
      if (problems.length) refuse(`${problems.join('; ')}. Nothing was saved`)
      if (!picks.length) refuse('nothing in the library matches that sentence, so no draft was saved. Say more about what the shot shows, or name components with --pick')
      const base = safeId(`draft ${shot}`)?.slice(0, 44).replace(/-+$/g, '') ?? 'draft'
      const note = `Suggested by yt motion suggest for channel ${channel}${flags.screen ? ' (screen recording footage)' : ''}. A proposal: open it on the light table and change it.`
      let id = base
      let saved = null
      for (let n = 1; n <= 99 && !saved; n++) {
        id = n === 1 ? base : `${base}-${n}`
        if (!isSafeId(id)) refuse('could not make a recipe id from that sentence')
        const recipe = recipeFromRequest({ id, name: `Draft: ${shot}`.slice(0, 80), target: 'video', lengthSec: 6, components: picks.map((p) => p.id), status: 'draft', shot, note }, components)
        try {
          saveRecipe(root ? draftsDir(root) : dir, recipe)
          saved = recipe
        } catch (e) {
          if (!e.exists) throw e
        }
      }
      if (!saved) refuse('too many drafts with that name; remove some from the recipes folder')
      const byId = new Map(components.map((c) => [c.id, c]))
      out(`Channel: ${channel}${root ? '' : ' (default, not in a video folder)'}`)
      out(`Shot: ${shot}`)
      out(`Stack, ${picks.length} ${picks.length === 1 ? 'component' : 'components'}:`)
      for (const p of picks) out(`  ${(CAT_LABEL[p.cat] ?? p.cat).padEnd(15)} ${p.id}: ${p.why}`)
      const skipped = components.filter((c) => c.rule === 'warn' && !picks.some((p) => p.id === c.id))
        .map((c) => ({ c, ...matchScore(c, shotWords) })).filter((x) => x.score >= 2).sort((a, b) => b.score - a.score).slice(0, 3)
      if (skipped.length) out(`Left out for a rule warning (add with --pick to use anyway): ${skipped.map((x) => x.c.id).join(', ')}`)
      out(`Saved as draft recipe "${saved.id}" in ${root ? draftsDir(root) : join(dir, 'recipes')}.${root ? '' : ' It opens in yt motion library.'}`)
      out(`Next: yt motion prompt ${saved.id}`)
      return 0
    }
    refuse(`unknown library command "${sub}"`)
  } catch (e) {
    if (!(e instanceof Refusal)) throw e
    err(e.message.startsWith('yt motion') ? e.message : `yt motion ${sub}: ${e.message}`)
    return 1
  }
}
