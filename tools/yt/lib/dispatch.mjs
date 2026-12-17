// Maps each `yt <tool>` subcommand to its entry. A string is a node file
// relative to tools/; {exec} is a program relative to the foundation root,
// run with the arguments unchanged.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { channelId } from '../../core/lib/channel.mjs'
import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'
import { resolveProjectRoot } from '../../core/lib/project.mjs'

export const TOOLS = {
  app: 'app/app.mjs',
  archive: 'archive/archive.mjs',
  audio: 'audio/audio.mjs',
  bug: 'bug/bug.mjs',
  build: 'roughcut/build.mjs',
  capture: 'capture/capture.mjs',
  card: 'capture/card.mjs',
  channel: 'channel/channel.mjs',
  codex: 'codex/codex.mjs',
  cast: 'cast/cast.mjs',
  critic: 'critic/critic.mjs',
  export: 'export/export.mjs',
  fal: 'fal/fal.mjs',
  flow: 'flow/flow.mjs',
  freeze: 'capture/freeze.mjs',
  cut: 'roughcut/cut.mjs',
  demand: 'demand/demand.mjs',
  doctor: 'doctor/doctor.mjs',
  draft: 'draft/draft.mjs',
  eval: 'eval/eval.mjs',
  hook: 'hook/hook.mjs',
  init: 'init/init.mjs',
  instagram: 'instagram/instagram.mjs',
  job: 'job/job.mjs',
  judge: 'judge/judge.mjs',
  lock: 'lock/lock.mjs',
  brief: 'brief/brief.mjs',
  meme: 'meme/meme.mjs',
  models: 'codex/models.mjs',
  moment: 'capture/moment.mjs',
  moments: 'moments/moments.mjs',
  marker: 'marker/marker.mjs',
  measure: 'measure/measure.mjs',
  motion: 'motion/motion.mjs',
  obs: 'obs/obs.mjs',
  outliers: 'outliers/outliers.mjs',
  pace: 'pace/pace.mjs',
  shotreq: 'shotreq/shotreq.mjs',
  packaging: 'packaging/packaging.mjs',
  pitch: 'init/pitch.mjs',
  prompt: 'prompt/prompt.mjs',
  qa: 'qa/qa.mjs',
  rea: 'rea/rea.mjs',
  refs: 'refs/refs.mjs',
  rec: 'rec/rec.mjs',
  rife: 'rife/rife.mjs',
  reels: 'reels/reels.mjs',
  replay: 'capture/replay.mjs',
  root: 'core/root.mjs',
  rules: 'rules/rules.mjs',
  scout: { exec: 'scout/bin/scout' },
  session: 'session/session.mjs',
  snap: 'snap/snap.mjs',
  shipped: 'measure/shipped.mjs',
  stats: 'roughcut/stats.mjs',
  study: 'study/study.mjs',
  tokens: 'tokens/tokens.mjs',
  trace: 'trace/trace.mjs',
  storyboard: 'storyboard/storyboard.mjs',
  voice: 'voice/voice.mjs',
  wall: 'wall/wall.mjs',
  youtube: 'youtube/youtube.mjs',
  zoom: 'zoom/zoom.mjs',
}

export function resolveTool(name) {
  if (Object.hasOwn(TOOLS, name)) {
    const t = TOOLS[name]
    return typeof t === 'string' ? { entry: t } : { exec: t.exec }
  }
  return { error: `unknown tool "${name}". Tools: ${Object.keys(TOOLS).join(', ')}` }
}

// The scout recipes yt may run, with how many arguments each takes (a number is
// exact, '+' or '*' means one or more, any). just reads extra words after a
// recipe with fixed arguments as more recipes, so those counts are enforced.
// digest, weekly, dev and once send messages or run unattended: never from yt.
const SCOUT_RECIPES = {
  scout: 0, pack: 0, 'add-pitches': 1, verdict: '+', 'verdict-undo': 1, 'import-outliers': '+', 'find-outliers': '+',
  shipped: 2, 'video-detail': 1, suggest: '+', made: '+', 'seed-channels': '*', 'auth-youtube': 0, install: 0, test: 0, types: 0,
  'idea-gather': '+', 'idea-brief': 1, 'idea-score': '+', 'idea-compare': '+', sweep: '*', wins: '*',
}
const NEVER_FROM_YT = ['digest', 'weekly', 'dev', 'once']

export function scoutArgsError(args) {
  if (args[0] === '--channel') {
    if (args.length < 2 || args[1].startsWith('-')) return 'scout --channel needs a channel id'
    args = args.slice(2)
  }
  const [recipe, ...rest] = args
  if (args.length === 1 && (recipe === '--summary' || recipe === '--list')) return null
  if (NEVER_FROM_YT.includes(recipe)) return `scout ${recipe} sends messages or runs unattended, so it is not run from yt`
  if (!Object.hasOwn(SCOUT_RECIPES, recipe ?? '')) return `"${recipe ?? ''}" is not a scout recipe. Recipes: ${Object.keys(SCOUT_RECIPES).join(', ')}`
  const n = SCOUT_RECIPES[recipe]
  if (n === '+' && rest.length === 0) return `scout ${recipe} needs at least one argument`
  if (typeof n === 'number' && rest.length !== n) return n === 0 ? `scout ${recipe} takes no arguments` : `scout ${recipe} takes ${n} argument${n > 1 ? 's' : ''}`
  return null
}

/** The usage comment at the top of a tool's entry file (relative to tools/), without the comment marks. */
export function helpText(entry) {
  const lines = readFileSync(new URL(`../../${entry}`, import.meta.url), 'utf8').split('\n')
  const out = []
  for (const line of lines) {
    if (line.startsWith('#!')) continue
    if (!line.startsWith('//')) break
    out.push(line.replace(/^\/\/ ?/, ''))
  }
  return out.join('\n')
}

/**
 * The scout's channel for one `yt scout` call, so it agrees with every other yt tool. In a video folder the video's
 * channel is passed as `--channel <id>` unless the caller gave one. Outside a video folder nothing is added. The
 * scout's own YT_CHANNEL variable is not passed on from yt (the other yt tools ignore it too, so a leftover export would
 * send only the scout to another channel); `ignoredEnv` carries its value so the caller can say so. Returns
 * { args, env, ignoredEnv, error }; error is set when the folder's video.json cannot name a channel.
 */
export function scoutChannel(args, { cwd = process.cwd(), env = process.env, foundationRoot = FOUNDATION_ROOT } = {}) {
  const ignoredEnv = env.YT_CHANNEL?.trim() || null
  // YT_VIDEO_ROOT is set here and nowhere else: a leftover export must not make the scout believe in a video folder.
  const { YT_CHANNEL: _drop, YT_VIDEO_ROOT: _stale, ...rest } = env
  const out = { args, env: rest, ignoredEnv, error: null }
  const named = args[0] === '--channel' || args[0] === '--summary' || args[0] === '--list'
  let root
  try {
    root = resolveProjectRoot({ cwd, env })
  } catch (e) {
    return named ? out : { ...out, error: e.message }
  }
  if (!root) return out
  // the video folder, so the scout can tell whether its hook is picked (hook/pick.json): the idea report and `verdict taken` say "hook untested" until then
  out.env = { ...rest, YT_VIDEO_ROOT: root }
  if (named) return out
  try {
    const id = channelId(JSON.parse(readFileSync(join(root, 'video.json'), 'utf8')), { foundationRoot })
    return { ...out, args: ['--channel', id, ...args] }
  } catch (e) {
    return { ...out, error: `${join(root, 'video.json')}: ${e.message}` }
  }
}
