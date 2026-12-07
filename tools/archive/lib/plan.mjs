// The archive plan of one video: every file of its output folder with what happens to it, and the files elsewhere that its
// timelines use. Paths of `entries` are in the output folder; `extras` are relative to the home folder, like object keys.
import { execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import { classify, clean, hidden, keyLike } from './classify.mjs'
import { OWN, same, scan, within } from './scan.mjs'
import { listValues, references, timelineSources } from './sources.mjs'

export const PRICE = 0.01 // dollars per GB-month at the infrequent access rate; the class is the bucket's own default, no upload sets it

const gone = (e) => e.code === 'ENOENT' || e.code === 'ENOTDIR'
// the disk's own spelling of a path, or null when there is nothing
export const real = (p) => { try { return fs.realpathSync.native(p) } catch (e) { if (gone(e)) return null; throw e } }
const read = (p) => { try { return fs.readFileSync(p, 'utf8') } catch (e) { if (gone(e)) return null; throw new Error(`can't read ${p} (${e.code}), so what the video uses is not known`) } }
const namesIn = (p) => { try { return fs.readdirSync(p).filter((n) => !n.startsWith('.')).sort() } catch (e) { if (gone(e)) return []; throw e } }
const dirsIn = (p) => namesIn(p).filter((n) => fs.statSync(path.join(p, n), { throwIfNoEntry: false })?.isDirectory())
const filesIn = (p, re) => namesIn(p).filter((n) => re.test(n) && fs.lstatSync(path.join(p, n)).isDirectory() === false)
// folders of outputBase that belong to no video
const SHARED = new Set(['music', 'sfx', 'memes', 'brand', 'ideas', 'channels', 'research', 'bakeoff', 'build', 'scratch', 'showcase', 'sample', 'spike', 'archive'])

/** The folders of a video, checked: the output folder is a real folder inside outputBase and shares nothing with the repo. */
export function places({ root, config, home }) {
  const given = config.paths?.output
  if (!given || !fs.existsSync(given)) throw new Error(`no output folder at ${given ?? '(paths.output is not set)'}`)
  const output = real(given)
  const base = real(config.paths.outputBase)
  const h = real(home)
  const repo = real(root)
  if (!base || output === base || !within(output, base)) throw new Error(`the output folder is not a folder inside ${config.paths.outputBase}: ${output}`)
  if (SHARED.has(same(path.basename(output))) || path.basename(output).startsWith('_')) throw new Error(`the output folder is a shared one: ${output}`)
  if (path.dirname(output) !== base) throw new Error(`the output folder is not a video's own folder right under ${config.paths.outputBase}: ${output}`)
  if (!within(base, h) || base === h) throw new Error('the output folder is not inside the home folder')
  if (within(repo, output) || within(output, repo)) throw new Error('the output folder and the video folder are inside one another')
  const other = sharedWith(repo, output, h, config.slug)
  if (other) throw new Error(`the output folder is also the output folder of ${other}`)
  return { root: repo, output, base, home: h, key: path.relative(h, output), own: path.join(output, OWN) }
}

/** Another video's folder beside this one with the same output folder, or null. A worktree of this video has its slug. */
function sharedWith(repo, output, home, slug) {
  for (const n of dirsIn(path.dirname(repo))) {
    const dir = path.join(path.dirname(repo), n)
    if (real(dir) === repo) continue
    let v
    try { v = JSON.parse(read(path.join(dir, 'video.json')) ?? 'null') } catch { continue }
    if (!v || v.slug === slug) continue
    const given = String(v.paths?.output ?? path.join(String(v.paths?.outputBase ?? path.dirname(output)), String(v.slug)))
    const abs = given.startsWith('~/') ? path.join(home, given.slice(2)) : path.resolve(dir, given)
    if (real(abs) === output) return dir
  }
  return null
}

export const settingsOf = (config) => {
  const a = config.archive ?? {}
  return { keep: (a.keep ?? []).map(clean), keepShorts: [...(a.keepShorts ?? [])], ...(a.finalsOnly ? { finalsOnly: true } : {}) }
}

export function headOf(root) {
  try { return execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() } catch { return null }
}

/** Every list and timeline of the video: [{ name, short, files: abs paths, dirs, missing }] split into timelines and lists. */
function usedBy({ root, output, home }) {
  const shorts = [...new Set([...dirsIn(path.join(root, 'shorts')), ...dirsIn(path.join(output, 'shorts'))])].sort()
  const out = { shorts, timelines: [], lists: [], bad: [] }
  for (const short of [null, ...shorts]) {
    const sub = short ? path.join('shorts', short) : ''
    for (const f of filesIn(path.join(output, sub), /\.fcpxml$/i)) {
      const xml = read(path.join(output, sub, f))
      if (xml !== null) out.timelines.push({ short, file: path.join(sub, f), sources: timelineSources(xml) })
    }
    for (const list of filesIn(path.join(root, sub), /\.json$/i)) {
      const text = read(path.join(root, sub, list))
      let values = text === null ? null : listValues(text, /^(cut|motion|video)/i.test(list))
      if (values === null) { out.bad.push(path.join(sub, list)); continue }
      if (!short && list === 'video.json') values = { ...values, archive: null, paths: null } // what the owner keeps is not a use of it
      const bases = [path.join(root, sub), root, path.join(output, sub), output]
      out.lists.push({ name: path.join(sub, list), short, ...references(values, bases, home) })
    }
  }
  return out
}

/** The labels of every file right now. */
export function survey({ root, config, home }) {
  const p = places({ root, config, home })
  const cfg = settingsOf(config)
  const files = scan(p.output)
  const disk = new Map(files.map((f) => [same(f.rel), f]))
  const used = usedBy(p)
  if (used.bad.length) throw new Error(`can't read ${used.bad.join(', ')}, so what the video uses is not known`)
  const insideOf = (abs) => {
    const r = real(abs) ?? abs
    if (r === p.output) return null
    if (within(r, p.output)) return path.relative(p.output, r)
    return within(same(r), same(p.output)) && same(r) !== same(p.output) ? path.relative(same(p.output), same(r)) : null
  }

  const timeline = new Map()
  const usesShort = new Map() // same(rel) or home path -> Set of Short names
  const note = (k, short) => { if (!short) return; if (!usesShort.has(k)) usesShort.set(k, new Set()); usesShort.get(k).add(short) }
  const extras = new Map()
  const warnings = []
  const known = readManifest(p.output)?.files ?? {}
  let archived = 0
  const absent = (key, who, src) => { if (Object.hasOwn(known, key)) archived++; else warnings.push(`${who} uses a file that is neither on the disk nor in the bucket: ${src}`) }
  for (const { short, file, sources } of used.timelines) {
    timeline.set(same(file), 'timeline file')
    const who = file === 'cut.fcpxml' ? 'the timeline' : `the timeline ${file}`
    for (const src of sources) {
      const rel = insideOf(src)
      if (rel !== null) {
        note(same(rel), short)
        if (disk.has(same(rel))) timeline.set(same(rel), 'used by the timeline')
        else absent(path.join(p.key, rel), who, src)
        continue
      }
      const r = real(src)
      const st = r ? fs.statSync(r) : null
      if (!st?.isFile()) { absent(path.relative(p.home, src), who, src); continue }
      const key = path.relative(p.home, r)
      if (!within(r, p.home)) warnings.push(`${who} uses a file outside the home folder, not uploaded: ${src}`)
      else if (hidden(key) || keyLike(key) || /[\n\r]/.test(key)) warnings.push(`${who} uses a file that is never uploaded (hidden, or looks like a key): ${src}`)
      else { extras.set(key, { path: key, size: st.size, mtimeMs: st.mtimeMs, why: 'used by the timeline, outside the output folder' }); note(key, short) }
    }
  }
  for (const short of [null, ...used.shorts]) {
    const sub = short ? `shorts/${short}/` : ''
    for (const f of ['resolve-report.txt', 'resolve-readback/now.drp']) timeline.set(same(sub + f), 'timeline file')
  }
  for (const f of files) if (/^export\/[^/]*-final\.mp4$/.test(f.rel) || /^shorts\/([^/]+)\/export\/\1\.mp4$/.test(f.rel)) timeline.set(same(f.rel), 'final')

  if (archived) warnings.push(`${archived} files the timelines use are only in the bucket (yt archive restore)`)

  const refs = { files: new Set(), dirs: new Set() }
  const keptByShort = new Set()
  for (const l of used.lists) {
    for (const k of ['files', 'dirs']) for (const abs of l[k]) {
      const rel = insideOf(abs)
      if (rel === null) continue
      refs[k].add(same(rel))
      if (k === 'files') note(same(rel), l.short)
    }
  }
  for (const n of used.shorts) if (!used.lists.some((l) => l.name === path.join('shorts', n, 'cut.json'))) warnings.push(`shorts/${n} has no cut.json in this video folder, so what it uses is not known`)
  const missingKeep = [
    ...cfg.keep.filter((k) => !disk.has(same(k)) && !files.some((f) => within(same(f.rel), same(k)))),
    ...cfg.keepShorts.filter((n) => !used.shorts.includes(n)).map((n) => `shorts/${n}`),
    ...cfg.keepShorts.filter((n) => used.shorts.includes(n) && !used.lists.some((l) => l.name === path.join('shorts', n, 'cut.json'))).map((n) => `shorts/${n}/cut.json in the video folder`),
  ]
  for (const [k, names] of usesShort) if (cfg.keepShorts.some((n) => names.has(n))) keptByShort.add(k)
  for (const l of used.lists) if (cfg.keepShorts.includes(l.short)) for (const abs of l.dirs) {
    const rel = insideOf(abs)
    if (rel !== null && rel !== `shorts/${l.short}`) for (const f of files) if (within(same(f.rel), same(rel))) keptByShort.add(same(f.rel))
  }

  const held = new Set(Object.keys(known).filter((k) => within(k, p.key)).map((k) => same(path.relative(p.key, k))))
  const entries = classify({ files, timeline, refs, cfg, known: held, keptByShort })
    .map((e) => {
      const own = /^shorts\/([^/]+)\//.exec(e.rel)?.[1]
      const names = new Set([...(usesShort.get(same(e.rel)) ?? []), ...(own ? [own] : [])])
      return { ...e, ...(names.size ? { shorts: [...names].sort() } : {}) }
    })
  const leaving = new Set(entries.filter((e) => e.remove).map((e) => same(e.rel)))
  const lists = used.lists.map((l) => {
    const n = [...l.files].filter((abs) => { const rel = insideOf(abs); return rel !== null && leaving.has(same(rel)) }).length
    return { name: l.name, short: l.short, files: n, shipped: fs.existsSync(path.join(p.root, l.short ? `shorts/${l.short}` : '', 'measure', 'shipped.json')) }
  }).filter((l) => l.files)
  if (cfg.finalsOnly) extras.clear() // a finals-only archive uploads nothing from outside the output folder
  return { ...p, cfg, entries, extras: [...extras.values()].map((x) => ({ ...x, ...(usesShort.has(x.path) ? { shorts: [...usesShort.get(x.path)].sort() } : {}) })).sort((a, b) => (a.path < b.path ? -1 : 1)), warnings: [...new Set(warnings)], missingKeep, lists }
}

const tally = (list) => ({ files: list.length, bytes: list.reduce((n, f) => n + f.size, 0) })

export function countsOf({ entries, extras }) {
  return {
    all: tally(entries),
    keep: tally(entries.filter((e) => e.keep)),
    remove: tally(entries.filter((e) => e.remove)),
    stay: tally(entries.filter((e) => !e.keep && !e.remove)),
    rebuildable: tally(entries.filter((e) => e.remove && !e.upload)),
    upload: tally([...entries.filter((e) => e.upload), ...extras]),
  }
}

export function planHash({ hash, ...plan }) {
  return crypto.createHash('sha256').update(JSON.stringify(plan)).digest('hex')
}

export function buildPlan({ root, config, home, now = Date.now() }) {
  const s = survey({ root, config, home })
  const plan = {
    version: 1, slug: config.slug ?? path.basename(s.output), output: s.key, at: new Date(now).toISOString(), commit: headOf(s.root), settings: s.cfg,
    entries: s.entries, extras: s.extras, warnings: s.warnings, missingKeep: s.missingKeep, lists: s.lists, counts: countsOf(s),
  }
  plan.hash = planHash(plan)
  return plan
}

export const manifestFile = (output) => path.join(output, OWN, 'manifest.json')

/** The manifest on the disk, or null. One that doesn't read throws: it must not be taken for an empty one. */
export function readManifest(output) {
  const text = read(manifestFile(output))
  return text === null ? null : parseManifest(text, manifestFile(output))
}

export function parseManifest(text, where) {
  let m
  try { m = JSON.parse(text) } catch { m = null }
  const ok = m?.version === 1 && m.files && typeof m.files === 'object' && Object.entries(m.files).every(([p, f]) => !path.isAbsolute(p) && !p.split('/').some((s) => s === '..' || s === '') && Number.isInteger(f?.size) && /^[0-9a-f]{32}$/.test(f.md5 ?? ''))
  if (!ok) throw new Error(`the archive's manifest does not read: ${where}`)
  return m
}

export const planFile = (output) => path.join(output, OWN, 'plan.json')

export function writePlan(output, plan) {
  writeWhole(planFile(output), JSON.stringify(plan))
}

export function writeWhole(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, text)
  fs.renameSync(tmp, file)
}

export function readPlan(output) {
  const text = read(planFile(output))
  if (text === null) throw new Error('no plan yet: run yt archive plan')
  let plan
  try { plan = JSON.parse(text) } catch { throw new Error('the plan file does not read: run yt archive plan again') }
  if (plan.version !== 1 || plan.hash !== planHash(plan)) throw new Error('the plan file was changed by hand: run yt archive plan again')
  return plan
}

/** Why a plan no longer fits the folder, or null. `fresh` is a survey made right now. */
export function drift(plan, fresh) {
  if (plan.output !== fresh.key) return `the plan is for another folder (${plan.output})`
  if (JSON.stringify(plan.settings) !== JSON.stringify(fresh.cfg)) return 'keep changed since the plan'
  const then = new Map(plan.entries.map((e) => [e.rel, e]))
  for (const e of fresh.entries) {
    const was = then.get(e.rel)
    if (!was) return `${e.rel} is new since the plan`
    if (was.size !== e.size || was.mtimeMs !== e.mtimeMs || was.link !== e.link) return `${e.rel} changed since the plan`
    if (was.upload !== e.upload || was.remove !== e.remove || was.keep !== e.keep) return `${e.rel} has another label now (${e.why})`
    then.delete(e.rel)
  }
  if (then.size) return `${then.keys().next().value} is gone since the plan`
  if (JSON.stringify(plan.extras) !== JSON.stringify(fresh.extras)) return 'what the timelines use outside the output folder changed since the plan'
  return null
}

/** The uploads of a plan, as object keys: [{ path, size, mtimeMs, shorts }]. */
export function uploadsOf(plan) {
  return [...plan.entries.filter((e) => e.upload).map((e) => ({ path: path.join(plan.output, e.rel), size: e.size, mtimeMs: e.mtimeMs, shorts: e.shorts })), ...plan.extras.map((x) => ({ path: x.path, size: x.size, mtimeMs: x.mtimeMs, shorts: x.shorts }))]
}

export const sizeText = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${(n / 1e6).toFixed(0)} MB` : `${Math.ceil(n / 1e3)} KB`)
const line = (c) => `${c.files} files, ${sizeText(c.bytes)}`
export const costText = (bytes) => `$${((bytes / 1e9) * PRICE).toFixed(2)} a month at the infrequent access rate`

const actionOf = (e) => (e.keep ? (e.upload ? 'keep, and upload a copy' : 'keep') : e.remove ? (e.upload ? 'upload, then remove' : 'delete, no upload') : 'leave alone')
const groupOf = (rel) => { const p = rel.split('/'); return p[0] === 'shorts' && p.length > 2 ? p.slice(0, Math.min(3, p.length - 1)).join('/') : p.length > 1 ? p[0] : '(top)' }

export function planText(plan) {
  const c = plan.counts
  const out = [`yt archive plan: ${plan.slug}, ${line(c.all)}${plan.settings.finalsOnly ? ', finals only' : ''}`]
  out.push(`  to the bucket: ${line(c.upload)} (${costText(c.upload.bytes)})`)
  out.push(`  off the disk:  ${line(c.remove)}, of it ${line(c.rebuildable)} deleted with no upload`)
  out.push(`  kept on disk:  ${line(c.keep)}`)
  out.push(`  left alone:    ${line(c.stay)}`)
  const groups = new Map()
  for (const e of plan.entries) {
    const k = `${groupOf(e.rel)}\0${actionOf(e)}\0${e.why}`
    const g = groups.get(k) ?? { files: 0, bytes: 0 }
    groups.set(k, { files: g.files + 1, bytes: g.bytes + e.size })
  }
  out.push('', 'By folder:')
  for (const [k, g] of [...groups].sort((a, b) => b[1].bytes - a[1].bytes)) {
    const [folder, action, why] = k.split('\0')
    out.push(`  ${folder}: ${action} (${why}), ${line(g)}`)
  }
  if (plan.extras.length) out.push('', `Outside the output folder, uploaded and never removed: ${line(tally(plan.extras))}`)
  const left = plan.entries.filter((e) => !e.keep && !e.remove)
  if (left.length) {
    out.push('', 'Left alone, not uploaded and not removed:')
    for (const e of left.slice(0, 40)) out.push(`  ${JSON.stringify(e.rel).slice(1, -1)} (${e.why})`)
    if (left.length > 40) out.push(`  and ${left.length - 40} more (archive/plan.json has them all)`)
  }
  if (plan.lists.length) {
    out.push('', 'These lists point at files that would leave the disk. Resolve or a new render needs a restore first:')
    for (const l of plan.lists) out.push(`  ${l.name}: ${l.files} files${l.shipped ? '' : ', NOT SHIPPED'}`)
  }
  const locked = plan.entries.filter((e) => e.locked)
  if (locked.length) out.push('', `LOCKED (uchg), never removed: ${line(tally(locked))}. Ask the owner; don't unlock them.`)
  for (const k of plan.missingKeep) out.push('', `KEEP PATH NOT FOUND: ${k}. clean refuses until it is right.`)
  if (plan.warnings.length) out.push('', ...plan.warnings.map((w) => `warning: ${w}`))
  return out.join('\n')
}
