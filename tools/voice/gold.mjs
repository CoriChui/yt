// yt voice gold build|list|show (owner, 2026-12-15: "how do we get real golden sets"). The gold set is real talk at the moments
// viewers replayed most (gold) and skipped (reject), from YouTube's Most Replayed heatmap and the auto captions of the outlier
// videos and of the voice style's source videos. It lives outside the repo (<outputBase>/voice-gold/gold.json, cache next to it)
// because the quotes are other people's talk. The writer of `yt voice live` and the judges of `yt voice auto` read a small
// excerpt of it (lib/gold.mjs goldText).
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { buildGold, sourcesOf, ytDlpFetch } from './lib/gold-run.mjs'
import { goldCounts, goldText, mergeGold, readGold, writeGold } from './lib/gold.mjs'

const USAGE = 'usage: yt voice gold build [--style <id>] [--jobs N] [--refresh] | yt voice gold list [--kind gold|reject] | yt voice gold show [<moment or tag>]'

const readJson = (f) => {
  try {
    return JSON.parse(readFileSync(f, 'utf8'))
  } catch {
    return null
  }
}

/** Where the gold set and its cache live. */
export const goldFiles = (outputBase) => ({ dir: join(outputBase, 'voice-gold'), file: join(outputBase, 'voice-gold', 'gold.json'), cache: join(outputBase, 'voice-gold', 'cache') })

/** The gold text for a video's writer and judges: '' when the set is empty or missing. */
export const goldFor = (config, moment = null) => {
  const base = config?.paths?.outputBase
  return base ? goldText(readGold(goldFiles(base).file), { moment }) : ''
}

export async function runGold(args, { fail, project, styleFor, fetch = ytDlpFetch, log = console.log } = {}) {
  const [sub, ...rest] = args
  const opt = (name, d = null) => (rest.includes(name) ? rest[rest.indexOf(name) + 1] : d)
  if (!['build', 'list', 'show'].includes(sub)) return fail(USAGE)
  const p = project()
  const f = goldFiles(p.config.paths.outputBase)
  if (sub === 'list' || sub === 'show') {
    const gold = readGold(f.file)
    if (!gold.entries.length) return log('the gold set is empty: run `yt voice gold build`')
    if (sub === 'show') return log(goldText(gold, { moment: rest[0] ?? null, max: 6 }) || 'nothing')
    const kind = opt('--kind')
    for (const e of gold.entries.filter((x) => !kind || x.kind === kind)) log(`${e.kind} ${e.video} ${e.t} (${e.value}) [${e.moment}${e.tags.length ? `, ${e.tags.join('/')}` : ''}] ${e.channel}: ${e.text.split(/\s+/).slice(0, 18).join(' ')}`)
    const c = goldCounts(gold)
    return log(`${c.gold} gold and ${c.reject} reject passages from ${c.videos} videos`)
  }
  const style = opt('--style') ?? styleFor?.(p)?.id ?? null
  const outliers = readJson(join(p.root, 'hook', 'outliers', 'outliers.json')) ?? []
  const researchFile = style ? join(p.config.paths.outputBase, 'voice-styles', style, 'research', 'videos.json') : null
  const research = researchFile && existsSync(researchFile) ? readJson(researchFile) ?? [] : []
  if (!outliers.length && !research.length) return fail('no videos: hook/outliers/outliers.json is missing and the style has no research/videos.json')
  const sources = sourcesOf({ outliers, research, style })
  log(`gold build: ${sources.length} videos (${outliers.length} outliers, ${research.length} from style ${style ?? 'none'}), cache ${f.cache}`)
  const r = await buildGold({ sources, cacheDir: f.cache, fetch, jobs: Number(opt('--jobs', 3)) || 3, say: () => {} })
  const merged = mergeGold(readGold(f.file), r.entries, { replaceVideos: r.videos.filter((v) => v.status === 'ok').map((v) => v.id) })
  writeGold(f.file, merged)
  const c = goldCounts(merged)
  const bad = r.videos.filter((v) => v.status !== 'ok')
  for (const v of bad) log(`skipped ${v.id}: ${v.status}`)
  log(`fetched ${r.fetched} (the rest came from the cache); ${r.videos.length - bad.length} of ${r.videos.length} videos gave passages`)
  log(`${c.gold} gold and ${c.reject} reject passages from ${c.videos} videos in ${f.file}`)
}
