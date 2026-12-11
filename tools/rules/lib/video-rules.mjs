// Per-video rules the checks can run. The owner's complaint is kept as a quote with its date, and the rule next to it is a
// small declarative check over the video's own motion.json and cut.json (`yt cut qa` runs them, `yt doctor` counts the manual
// ones). The rules live in <video>/rules/video-rules.json; nothing about one game or one video is in this code.
//
// What a rule can see (an "item", times in seconds from the start of its shot or beat):
//   events:<k,...>   props.events[] of a motion shot, kind = the event's `k`; from = `t`, to = `end` (else the shot's length)
//   shots:<name,...> the shot itself as a card, kind = its composition, name or props.kind; from = props.at (else 0),
//                    to = props.out (else props.seconds)
//   overlay          the beat's `overlay` in cut.json; from = `at`, to = the beat's length
// A selector may be narrowed with `part` (the shot's `part`, else the beat's `section`).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export const KINDS = ['min-hold', 'ends-before-cut', 'no-overlap', 'max-count', 'side-colour', 'manual']
export const RULE = 'video-rule'
const SOURCES = ['events', 'shots', 'overlay']
const TOL = 0.05

const num = (v) => typeof v === 'number' && Number.isFinite(v)
const pad = (n) => String(n).padStart(2, '0')

/** The local calendar date, YYYY-MM-DD (never the UTC one). */
export function localDate(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export const rulesFile = (root) => join(root, 'rules', 'video-rules.json')

/** "events:ping,ring" -> { source: 'events', kinds: ['ping', 'ring'] }. Throws on a bad selector. */
export function parseSelector(text, what = 'selector') {
  if (typeof text !== 'string' || !text.trim()) throw new Error(`${what} is empty (like events:ping,ring or shots:Card or overlay)`)
  const [source, rest = ''] = text.trim().split(/:(.*)/s)
  if (!SOURCES.includes(source)) throw new Error(`${what} "${text}": source must be one of ${SOURCES.join(', ')}`)
  const kinds = rest.split(',').map((s) => s.trim()).filter(Boolean)
  if (source === 'overlay') return { source, kinds: [] }
  return { source, kinds }
}

function parseColours(v) {
  if (v && typeof v === 'object') return v
  if (typeof v !== 'string' || !v.trim()) return null
  const t = v.trim()
  if (t.startsWith('{')) return JSON.parse(t)
  const out = {}
  for (const pair of t.split(',')) {
    const [side, colour] = pair.split('=').map((s) => s.trim())
    if (!side || !colour) throw new Error(`colours "${v}": write side=#hex pairs like a=#ffd84a,b=#e8483a, or a JSON map`)
    out[side] = colour
  }
  return out
}

/** Builds one rule from the CLI's pieces. params: select, a, b, min, max, per, mode, cutProps, colours, part, why, severity. */
export function makeRule(kind, params, { quote, date, id }) {
  if (!KINDS.includes(kind)) throw new Error(`unknown kind "${kind}" (kinds: ${KINDS.join(', ')})`)
  if (!quote || !String(quote).trim()) throw new Error("the owner's words are needed: yt rules add-video \"<owner words>\" --kind ...")
  const rule = { id, quote: String(quote).trim(), date, kind, severity: params.severity ?? 'warn' }
  if (!['warn', 'error'].includes(rule.severity)) throw new Error('--severity is warn or error')
  if (params.part) rule.part = params.part
  const need = (v, name) => { if (v === undefined || v === '') throw new Error(`${kind} needs ${name}`) }
  const positive = (v, name) => { const n = Number(v); if (!(n >= 0) || !Number.isFinite(n)) throw new Error(`${name} must be a number from 0`); return n }
  if (kind === 'min-hold') {
    need(params.select, '--select'); need(params.min, '--min <seconds>')
    rule.select = parseSelector(params.select, '--select'); rule.min = positive(params.min, '--min')
  } else if (kind === 'ends-before-cut') {
    need(params.select, '--select')
    rule.select = parseSelector(params.select, '--select')
    rule.cutProps = (params.cutProps ?? '').split(',').map((s) => s.trim()).filter(Boolean)
  } else if (kind === 'no-overlap') {
    need(params.a, '--a'); need(params.b, '--b')
    rule.a = parseSelector(params.a, '--a'); rule.b = parseSelector(params.b, '--b')
  } else if (kind === 'max-count') {
    need(params.select, '--select'); need(params.max, '--max <n>')
    rule.select = parseSelector(params.select, '--select'); rule.max = Math.floor(positive(params.max, '--max'))
    rule.per = params.per ?? 'part'; rule.mode = params.mode ?? 'total'
    if (!['part', 'beat', 'video'].includes(rule.per)) throw new Error('--per is part, beat or video')
    if (!['total', 'alive'].includes(rule.mode)) throw new Error('--mode is total or alive')
  } else if (kind === 'side-colour') {
    need(params.select, '--select')
    rule.select = parseSelector(params.select, '--select')
    const c = parseColours(params.colours)
    if (c) rule.colours = c
  } else if (kind === 'manual') {
    need(params.why, '--why "<what a person must check>"')
    rule.check = String(params.why).trim()
  }
  return rule
}

/** The rules file as { rules, problems }. A missing file is no rules. */
export function loadVideoRules(root) {
  const file = rulesFile(root)
  if (!existsSync(file)) return { rules: [], problems: [] }
  let doc
  try { doc = JSON.parse(readFileSync(file, 'utf8')) } catch (e) { return { rules: [], problems: [`${file} cannot be read: ${e.message}`] } }
  const problems = []
  const rules = Array.isArray(doc?.rules) ? doc.rules : []
  if (!Array.isArray(doc?.rules)) problems.push(`${file}: "rules" must be a list`)
  const seen = new Set()
  rules.forEach((r, i) => {
    if (!r?.id || seen.has(r.id)) problems.push(`${file}: rule ${i + 1} has no id or a repeated one`)
    seen.add(r?.id)
    if (!KINDS.includes(r?.kind)) problems.push(`${file}: rule ${r?.id ?? i + 1} has an unknown kind "${r?.kind}"`)
    if (!r?.quote) problems.push(`${file}: rule ${r?.id ?? i + 1} has no owner quote`)
  })
  return { rules, problems }
}

/** Appends a rule; the id is v1, v2, ... unless one is given. Returns the rule. */
export function addVideoRule(root, kind, params, { quote, date = localDate(), id } = {}) {
  const { rules, problems } = loadVideoRules(root)
  if (problems.length) throw new Error(problems.join('; '))
  const nextId = id ?? `v${rules.reduce((m, r) => Math.max(m, Number(/^v(\d+)$/.exec(r.id)?.[1] ?? 0)), 0) + 1}`
  if (rules.some((r) => r.id === nextId)) throw new Error(`a rule ${nextId} exists already`)
  const rule = makeRule(kind, params, { quote, date, id: nextId })
  const file = rulesFile(root)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify({ rules: [...rules, rule] }, null, 2)}\n`)
  return rule
}

/** One line for a rule, for list-video. */
export function ruleLine(r) {
  const sel = (s) => (s ? `${s.source}${s.kinds?.length ? `:${s.kinds.join(',')}` : ''}` : '')
  const how = {
    'min-hold': () => `${sel(r.select)} stays up at least ${r.min} s`,
    'ends-before-cut': () => `${sel(r.select)} ends before its shot's cut${r.cutProps?.length ? ` (cuts in props ${r.cutProps.join(', ')})` : ''}`,
    'no-overlap': () => `${sel(r.a)} never shares a frame with ${sel(r.b)}`,
    'max-count': () => `at most ${r.max} ${sel(r.select)} per ${r.per}${r.mode === 'alive' ? ' alive at once' : ''}`,
    'side-colour': () => `${sel(r.select)} keeps one colour per side${r.colours ? ' (from the map)' : ''}`,
    manual: () => `not checkable: ${r.check}`,
  }[r.kind]?.() ?? ''
  return `${r.id} ${r.kind}${r.severity === 'error' ? ' (error)' : ''} ${r.date}: ${how}  [owner: "${r.quote}"]`
}

/** { total, manual } for the doctor. */
export function manualCount(rules) {
  return { total: rules.length, manual: rules.filter((r) => r.kind === 'manual').length }
}

// ---- items ----

const kindMatch = (kinds, ...names) => !kinds.length || names.some((n) => n !== undefined && kinds.includes(String(n)))

/**
 * The items of one unit ({ beat, label, part, len, shot, defaults, raw }) a selector names: [{ kind, from, to, open, side, colour, beat, ... }].
 * shot.props are merged over the motion list's defaults for its composition.
 */
export function itemsOf(unit, sel) {
  const out = []
  const shot = unit.shot
  const props = shot ? { ...(unit.defaults?.[shot.composition] ?? {}), ...(shot.props ?? {}) } : {}
  const seconds = num(props.seconds) ? props.seconds : unit.len
  const base = { beat: unit.beat, label: unit.label, part: unit.part, shotName: shot?.name ?? shot?.composition }
  if (sel.source === 'events') {
    ;(Array.isArray(props.events) ? props.events : []).forEach((e, i) => {
      if (!e || !num(e.t) || !kindMatch(sel.kinds, e.k, e.kind)) return
      const open = !num(e.end)
      out.push({ ...base, kind: String(e.k ?? e.kind ?? 'event'), from: e.t, to: open ? seconds : e.end, open, where: `events[${i}]`, side: e.side, colour: e.colour ?? e.color ?? e.c, seconds })
    })
  } else if (sel.source === 'shots' && shot) {
    if (kindMatch(sel.kinds, shot.composition, shot.name, props.kind)) {
      const open = !num(props.out)
      const colours = []
      if (props.side !== undefined) colours.push({ side: props.side, colour: props.colour ?? props.color })
      if (props.sides && typeof props.sides === 'object') for (const [side, v] of Object.entries(props.sides)) colours.push({ side, colour: typeof v === 'string' ? v : v?.colour ?? v?.color ?? v?.c })
      out.push({ ...base, kind: shot.composition, from: num(props.at) ? props.at : 0, to: open ? seconds : props.out, open, where: 'shot', seconds, sides: colours })
    }
  } else if (sel.source === 'overlay' && unit.raw?.overlay) {
    const at = num(unit.raw.overlay.at) ? unit.raw.overlay.at : 0
    out.push({ ...base, kind: 'overlay', from: at, to: unit.len, open: true, where: 'overlay', seconds: unit.len })
  }
  return out
}

const cutsOf = (unit, rule) => {
  const shot = unit.shot
  if (!shot) return []
  const props = { ...(unit.defaults?.[shot.composition] ?? {}), ...(shot.props ?? {}) }
  const names = ['cuts', ...(rule.cutProps ?? [])]
  const t = []
  for (const n of names) for (const v of [].concat(props[n] ?? [])) if (num(v)) t.push(v)
  return t
}

const inPart = (rule, u) => !rule.part || u.part === rule.part
const f2 = (n) => Number(n.toFixed(2))
const at = (it) => `${it.shotName ? `${it.shotName} ` : ''}${f2(it.from)}-${f2(it.to)} s`

// ---- checks ----

/**
 * Runs the rules over the units. Returns flags { beat, rule: 'video-rule', ruleId, severity, evidence }. Manual rules give none.
 */
export function checkVideoRules(rules, units) {
  const flags = []
  for (const r of rules) {
    const flag = (u, evidence) => flags.push({ beat: u.beat, rule: RULE, ruleId: r.id, severity: r.severity ?? 'warn', evidence: `${r.id} (${r.kind}): ${evidence}. Owner, ${r.date}: "${r.quote}"` })
    const mine = units.filter((u) => inPart(r, u))
    if (r.kind === 'min-hold') {
      for (const u of mine) for (const it of itemsOf(u, r.select)) {
        if (it.to - it.from < r.min - 1e-9) flag(u, `${it.kind} ${at(it)} is up ${f2(it.to - it.from)} s, at least ${r.min} s is needed`)
      }
    } else if (r.kind === 'ends-before-cut') {
      for (const u of mine) {
        const cuts = cutsOf(u, r)
        for (const it of itemsOf(u, r.select)) {
          const end = it.seconds
          const crossed = cuts.find((c) => it.from < c - TOL && it.to > c + TOL)
          if (crossed !== undefined) flag(u, `${it.kind} ${at(it)} runs across the cut at ${f2(crossed)} s`)
          else if (!it.open && it.to > end + TOL) flag(u, `${it.kind} ${at(it)} runs past the end of its shot (${f2(end)} s)`)
        }
      }
    } else if (r.kind === 'no-overlap') {
      for (const u of mine) {
        const as = itemsOf(u, r.a), bs = itemsOf(u, r.b)
        for (const a of as) {
          const b = bs.find((x) => x !== a && Math.min(a.to, x.to) - Math.max(a.from, x.from) > TOL)
          if (b) { flag(u, `${a.kind} (${at(a)}) and ${b.kind} (${at(b)}) share the frame`); break }
        }
      }
    } else if (r.kind === 'max-count') {
      const groups = new Map()
      for (const u of mine) {
        const key = r.per === 'beat' ? `beat ${u.beat}` : r.per === 'video' ? 'the video' : `part ${u.part ?? '(none)'}`
        const g = groups.get(key) ?? { count: 0, items: [], first: u, flagged: false }
        groups.set(key, g)
        const its = itemsOf(u, r.select)
        if (r.mode === 'alive') {
          const peak = peakAlive(its)
          if (peak > g.count) { g.count = peak; g.at = u }
        } else {
          g.count += its.length
          if (!g.flagged && g.count > r.max) { g.flagged = true; g.at = u }
        }
      }
      for (const [key, g] of groups) if (g.count > r.max) flag(g.at ?? g.first, `${g.count} ${r.select.kinds.join('/') || r.select.source}${r.mode === 'alive' ? ' alive at once' : ''} in ${key}, at most ${r.max}`)
    } else if (r.kind === 'side-colour') {
      const seen = new Map()
      for (const u of mine) for (const it of itemsOf(u, r.select)) {
        const pairs = [...(it.sides ?? []), ...(it.side !== undefined ? [{ side: it.side, colour: it.colour }] : [])]
        for (const { side, colour } of pairs) {
          if (typeof colour !== 'string') continue
          const c = colour.trim().toLowerCase()
          const map = r.colours?.[u.part] ?? r.colours?.['*'] ?? r.colours
          const want = map && typeof map[side] === 'string' ? map[side].toLowerCase() : null
          if (want && c !== want) flag(u, `${it.kind} ${at(it)}: side "${side}" is ${colour}, the rule says ${map[side]}`)
          const key = `${u.part ?? ''}|${side}`
          const first = seen.get(key)
          if (!first) seen.set(key, { c, u })
          else if (!want && first.c !== c) flag(u, `${it.kind} ${at(it)}: side "${side}" is ${colour} here but ${first.c} earlier in ${u.part ? `part ${u.part}` : 'the video'} (beat ${first.u.beat})`)
        }
      }
    }
  }
  return flags
}

function peakAlive(items) {
  let best = 0
  for (const a of items) best = Math.max(best, items.filter((o) => o.from <= a.from + 1e-9 && o.to > a.from + 1e-9).length)
  return best
}

/** Units for the checks from the QA context: one per beat, with its motion shot and its raw cut-list beat. */
export function unitsFromQa(I) {
  return (I.beats ?? []).map((b) => {
    const shot = I.shotFor?.get(b.n) ?? null
    const raw = I.raw?.beats?.[b.i] ?? null
    return { beat: b.n, label: b.label, part: shot?.part ?? raw?.section ?? b.section ?? null, len: b.len, shot, raw, defaults: I.motion?.defaults ?? {} }
  })
}

/** What `yt cut qa` runs: the video's rules over the QA context. Returns flags, plus one warning when the rules file is broken. */
export function videoRuleFlags(I) {
  if (!I.root) return []
  const { rules, problems } = loadVideoRules(I.root)
  const flags = problems.map((evidence) => ({ beat: I.beats?.[0]?.n, rule: RULE, ruleId: null, severity: 'warn', evidence }))
  if (!rules.length) return flags
  return [...flags, ...checkVideoRules(rules, unitsFromQa(I))]
}
