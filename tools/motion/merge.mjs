// yt motion merge <side file> [--dry-run] [--list motion.json]
// A designer writes shots into a side file (the motion.json shot schema; each shot's `beat` is a card key or a beat label,
// never a beat number) while an editor owns motion.json and cut.json. This resolves every shot's beat in cut.json, adds the shot to motion.json
// (or replaces the one of the same name), drops the stand-in that drew the beat, points the beat's card key at the shot's render,
// backs both files up first and prints what changed. A missing or ambiguous beat refuses the whole merge before anything is written.
import { warnIfHeld } from '../core/lib/writer-lock.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { resolveProjectRoot } from '../core/lib/project.mjs'
import { withMotionLock } from '../core/lib/motion-lock.mjs'
import { isStandin } from './lib/standin.mjs'
import { openList } from './render.mjs'

const readJson = f => JSON.parse(fs.readFileSync(f, 'utf8'))
const show = b => `"${String(b?.label ?? '').slice(0, 60)}"`

/**
 * The 0-based index of the one beat a side shot's `beat` names, or { error }. A number is the beat number (1-based). A string is a
 * card key (a beat's `src`), else a label (the whole label, else the start of one). Two beats under one key or one label is ambiguous.
 */
export function resolveBeat(ref, beats) {
  if (typeof ref === 'number') return Number.isInteger(ref) && ref >= 1 && ref <= beats.length ? { index: ref - 1 } : { error: `beat ${ref} is not in the cut (1 to ${beats.length})` }
  if (typeof ref !== 'string' || !ref) return { error: 'it names no beat (set "beat" to a card key or a beat label)' }
  const tiers = [
    ['card key', b => b?.src === ref],
    ['label', b => b?.label === ref],
    ['label start', b => String(b?.label ?? '').startsWith(ref)],
  ]
  for (const [what, test] of tiers) {
    const hit = beats.map((b, i) => (test(b) ? i : -1)).filter(i => i >= 0)
    if (hit.length === 1) return { index: hit[0] }
    if (hit.length > 1) return { error: `"${ref}" is ambiguous: ${hit.length} beats share that ${what} (beats ${hit.map(i => i + 1).join(', ')}); name one by a longer label` }
  }
  return { error: `no beat has the card key or label "${ref}"` }
}

/**
 * Works out the merge without touching a file. Returns { motion, cut, changes } (the new contents and one sentence per change)
 * or { problems } when any shot cannot be placed.
 */
export function planMerge({ side, motion, cut, outDir }) {
  const problems = []
  const changes = []
  const beats = cut.beats ?? []
  const shots = [...(motion.shots ?? [])]
  const media = { ...(cut.media ?? {}) }
  const newBeats = beats.map(b => ({ ...b }))
  const seen = new Map()
  for (const s of side.shots ?? []) {
    const name = s?.name
    if (typeof name !== 'string' || !name) { problems.push('a side shot has no name'); continue }
    if (typeof s.beat === 'number') { problems.push(`${name}: "beat" is a number; name the beat by its card key or a beat label, never a beat number (numbers go stale when the cut is reordered)`); continue }
    const r = resolveBeat(s.beat, beats)
    if (r.error) { problems.push(`${name}: ${r.error}`); continue }
    if (seen.has(r.index)) { problems.push(`${name}: beat ${r.index + 1} ${show(beats[r.index])} is also taken by ${seen.get(r.index)} in the side file`); continue }
    seen.set(r.index, name)
    const beat = newBeats[r.index]
    if (typeof beat.src !== 'string' || !beat.src) { problems.push(`${name}: beat ${r.index + 1} ${show(beat)} has no card key (src) to point at the shot`); continue }
    // the shots now drawing this beat (not this one itself): a stand-in goes, anything else is a clash
    const drawing = shots.map((x, i) => ({ x, i })).filter(({ x }) => x.name !== name && x.beat !== undefined && x.beat !== null && resolveBeat(x.beat, beats).index === r.index)
    const clash = drawing.find(({ x }) => !isStandin(x))
    if (clash) { problems.push(`${name}: beat ${r.index + 1} ${show(beat)} is already drawn by ${clash.x.name}`); continue }
    for (const { x } of drawing) {
      shots.splice(shots.indexOf(x), 1)
      changes.push(`removed stand-in ${x.name} (beat ${r.index + 1})`)
    }
    // a card key several beats play is never repointed: this beat gets its own key, so the others keep their render
    const shared = beats.filter(b => b?.src === beat.src).length > 1
    let key = beat.src
    if (shared) {
      key = name
      for (let n = 2; media[key] !== undefined || newBeats.some(b => b.src === key); n++) key = `${name}-${n}`
      beat.src = key
      changes.push(`beat ${r.index + 1} ${show(beat)}: card key ${beats[r.index].src} is played by ${beats.filter(b => b?.src === beats[r.index].src).length} beats, so this one gets its own key ${key}`)
    }
    const next = { ...s, beat: key }
    const at = shots.findIndex(x => x.name === name)
    if (at >= 0) { shots[at] = next; changes.push(`replaced shot ${name} (beat ${r.index + 1} ${show(beat)})`) } else { shots.push(next); changes.push(`added shot ${name} (beat ${r.index + 1} ${show(beat)})`) }
    // the card key plays the shot's render: same folder and draft/final suffix as the key's file now, else the list's out folder
    const old = shared ? undefined : media[key]
    const suffix = typeof old === 'string' && old.endsWith('.draft.mp4') ? '.draft.mp4' : typeof old === 'string' && old.endsWith('.mp4') ? '.mp4' : '.draft.mp4'
    const dest = path.join(typeof old === 'string' ? path.dirname(old) : outDir, `${name}${suffix}`)
    if (shared) { media[key] = dest; changes.push(`${key} plays ${dest}`) } else if (old !== dest) { media[key] = dest; changes.push(`${key} now plays ${dest}${old ? ` (was ${old})` : ''}`) }
    if (beat.standin) { delete beat.standin; changes.push(`beat ${r.index + 1}: cleared its standin mark`) }
  }
  if (problems.length) return { problems }
  return { motion: { ...motion, shots }, cut: { ...cut, beats: newBeats, media }, changes }
}

export function main(argv, { out = console.log } = {}) {
  const dry = argv.includes('--dry-run')
  const li = argv.indexOf('--list')
  const sideArg = argv.find((a, i) => !a.startsWith('--') && argv[i - 1] !== '--list')
  if (!sideArg) throw new Error('usage: yt motion merge <side file> [--dry-run] [--list motion.json]')
  const sideFile = path.resolve(sideArg)
  const root = li >= 0 ? null : resolveProjectRoot({ cwd: process.cwd(), env: process.env })
  const motionFile = path.resolve(li >= 0 ? argv[li + 1] : path.join(root ?? '', 'motion.json'))
  if (!fs.existsSync(sideFile)) throw new Error(`no side file ${sideFile}`)
  if (!fs.existsSync(motionFile)) throw new Error(`no motion list ${motionFile}`)
  const { list: motion, out: outDir, cutFile } = openList(motionFile)
  if (!cutFile) throw new Error(`${motionFile} names no cut ("cut": "cut.json")`)
  const side = readJson(sideFile)
  const run = () => {
    const cut = readJson(cutFile)
    const plan = planMerge({ side, motion: readJson(motionFile), cut, outDir })
    if (plan.problems) throw new Error(`nothing merged:\n${plan.problems.map(p => `  ${p}`).join('\n')}`)
    if (dry) { out('dry run, nothing written:'); for (const c of plan.changes) out(`  ${c}`); return plan }
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-')
    for (const f of [motionFile, cutFile]) fs.copyFileSync(f, f.replace(/\.json$/, `.before-merge-${stamp}.json`))
    fs.writeFileSync(motionFile, `${JSON.stringify(plan.motion, null, 2)}\n`)
    warnIfHeld(cutFile)
    fs.writeFileSync(cutFile, `${JSON.stringify(plan.cut, null, 2)}\n`)
    out(`merged ${path.basename(sideFile)} (backups: *.before-merge-${stamp}.json):`)
    for (const c of plan.changes) out(`  ${c}`)
    return plan
  }
  return dry ? run() : withMotionLock(motionFile, run)
}
