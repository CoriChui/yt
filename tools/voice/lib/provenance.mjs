// Where a version in voice-draft.json came from, and whether it is in the video's voice style (owner, 2026-12-14: "update yt to
// always generate lines from the style programmatically enforce it"). In lines mode every line an agent writes is made by
// `yt voice live` in the video's own style: such a version carries `method: "live"` and `style: <id>`. A version written
// before stamps has neither; `template: "live"` still marks it as live, with its style unknown. The owner's own words are never
// held to a style (a version with `bank` or `template` "owner", a pick the owner edited, a beat with the owner's exact line).
// A video can ask for the bank method (video.json voice.method "bank"): then bank versions pass too, but they must carry `style`.

const arr = (v) => (Array.isArray(v) ? v : [])
const words = (t) => (String(t ?? '').toLowerCase().replace(/['’‘`]/g, '').match(/[\p{L}\p{N}]+/gu) ?? []).join(' ')

export const LIVE_METHOD = 'live'
export const BANK_METHOD = 'bank'

/** The fix a writer runs for a beat whose line is not in style. */
export const redoCommand = (labels) => `yt voice live --redo${labels?.length ? ` --beats ${labels.map((l) => (/[\s,]/.test(l) ? `"${l}"` : l)).join(',')}` : ''}`

/** The video's style rule: { style, method } from video.json's voice ({ style: null } when no style is picked). */
export const styleRuleOf = (video) => ({ style: video?.voice?.style ?? null, method: video?.voice?.method === BANK_METHOD ? BANK_METHOD : LIVE_METHOD })

/** A version that is the owner's own words. */
export const isOwnerVersion = (v) => v?.bank === 'owner' || v?.template === 'owner' || v?.method === 'owner'

/** 'live', 'bank' or 'owner': a stamp wins, an unstamped live version reads as live, any other as bank. */
export function methodOf(v) {
  if (v?.method) return v.method
  if (isOwnerVersion(v)) return 'owner'
  if (v?.template === LIVE_METHOD || v?.bank === LIVE_METHOD) return LIVE_METHOD
  return BANK_METHOD
}

/**
 * Why a version is not in style, or null when it is (or is exempt). rule: styleRuleOf. With no style picked there is nothing to
 * hold it to, so every version passes.
 */
export function offStyle(v, rule) {
  if (!rule?.style || isOwnerVersion(v)) return null
  const m = methodOf(v)
  const style = v?.style ?? null
  if (rule.method === BANK_METHOD && m === BANK_METHOD) return style === rule.style ? null : style ? `a bank version in the style "${style}", not "${rule.style}"` : 'a bank version with no style'
  if (m !== LIVE_METHOD) return `written by the ${m} method, not by yt voice live`
  if (!style) return 'written by yt voice live before styles were stamped (its style is unknown)'
  return style === rule.style ? null : `written by yt voice live in the style "${style}", not "${rule.style}"`
}

/** A beat whose current line is the owner's own: an edited pick, or the owner's exact words. */
export const ownerBeat = (d) => d?.edited !== undefined || d?.none?.exact === true

/**
 * The owner's keep on a beat (owner, 2026-12-15, C387: "let's keep it then all"): `keep: { version, words, date }`. It exempts
 * the one version that is the current pick, and only while it stays the pick; any other pick drops it. Returns the keep, or null.
 */
export const keptPick = (d) => (d?.keep?.version && d.picked === d.keep.version ? d.keep : null)

/**
 * The owner's keep on a cut line no draft version holds (owner, 2026-12-16: "keep what is already in the timeline"):
 * `draft.cutKeeps: [{ label, text, words, date }]`. It exempts the beat only while the cut's line is word for word the same
 * as `text` (case and punctuation aside). Returns the keep, or null.
 */
export const keptCutLine = (draft, label, voice) => {
  const w = words(voice)
  return w ? arr(draft?.cutKeeps).find((k) => k.label === label && words(k.text) === w) ?? null : null
}

/** Every version of the draft not in style that is not exempt: [{ label, id, why, picked }]. A version on a beat whose pick the owner edited still counts; a kept pick does not. */
export function draftOffStyle(draft, rule) {
  if (!rule?.style) return []
  return arr(draft?.beats).flatMap((d) => arr(d.versions).flatMap((v) => {
    const why = keptPick(d) && d.picked === v.id ? null : offStyle(v, rule)
    return why ? [{ label: d.label, id: v.id, why, picked: d.picked === v.id }] : []
  }))
}

/**
 * The beats whose line as it stands is not in style: [{ label, line, why }]. The line is the pick (not an edited one), else the
 * cut's line. A cut line is read through the draft: the version on its beat with the same words, else the owner's own words
 * (owner: texts), else it has no known source and is out of style. beats: [{ label, voice, covered?, ownSound? }] in cut order.
 */
export function staleLines({ draft, beats, rule, owner = [] }) {
  if (!rule?.style) return []
  const byLabel = new Map(arr(draft?.beats).map((d) => [d.label, d]))
  const said = arr(owner).map((t) => ` ${words(t)} `)
  const out = []
  for (const b of arr(beats)) {
    const d = byLabel.get(b.label)
    if (ownerBeat(d)) continue
    const pick = d?.picked !== undefined ? arr(d.versions).find((v) => v.id === d.picked) : null
    if (pick) {
      const why = keptPick(d) ? null : offStyle(pick, rule)
      if (why) out.push({ label: b.label, line: pick.text, why: `the pick ${pick.id} is ${why}` })
      continue
    }
    const w = words(b.voice)
    if (!w || b.covered) continue
    if (said.some((s) => s.includes(` ${w} `))) continue
    const v = arr(d?.versions).find((x) => words(x.text) === w)
    const why = v ? offStyle(v, rule) : 'the cut\'s line, which no version in voice-draft.json holds'
    if (why && keptCutLine(draft, b.label, b.voice)) continue
    if (why) out.push({ label: b.label, line: String(b.voice), why: v ? `the cut's line (${v.id}) is ${why}` : why })
  }
  return out
}

/** The draft's archive file for a redo: voice-draft.archive-redo-<date>.json next to it. */
export const archiveFileOf = (draftFile, date) => draftFile.replace(/\.json$/, `.archive-redo-${date}.json`)

/** An archive's content with more versions added (by beat), in the voice-draft.archive-*.json shape: { note, beats: [{ label, versions }] }. */
export function withArchived(archive, moved, note) {
  const out = archive && typeof archive === 'object' ? structuredClone(archive) : { note, beats: [] }
  out.beats = arr(out.beats)
  for (const m of moved) {
    let b = out.beats.find((x) => x.label === m.label)
    if (!b) out.beats.push((b = { label: m.label, versions: [] }))
    b.versions.push(...m.versions)
  }
  return out
}

/**
 * Record the owner's keep on picked beats that are off style: [{ label, version }] for each. With cut (beats: [{ label, voice }]), named beats whose cut line is not in style and has no pick are kept by the line's text (version null). beats: labels, or null for every
 * picked beat. A beat with no pick, an owner beat or a pick already in style needs none. Mutates the draft; words are required.
 */
export function keepPicks(draft, rule, { beats = null, words, date, cut = null, owner = [] }) {
  if (!String(words ?? '').trim()) throw new Error('--words "<the owner\'s words>" is required: a keep is the owner\'s call')
  const out = []
  for (const d of arr(draft?.beats)) {
    if (beats && !beats.includes(d.label)) continue
    if (ownerBeat(d) || d.picked === undefined) continue
    const v = arr(d.versions).find((x) => x.id === d.picked)
    if (!v || !offStyle(v, rule)) continue
    d.keep = { version: v.id, words: String(words).trim(), date }
    out.push({ label: d.label, version: v.id })
  }
  // a cut line the owner typed into cut.json, which no version holds: kept by its exact text (named beats only)
  if (cut && beats) {
    const text = (t) => String(t ?? '').trim()
    for (const x of staleLines({ draft, beats: arr(cut).filter((b) => beats.includes(b.label)), rule, owner })) {
      if (out.some((o) => o.label === x.label)) continue
      draft.cutKeeps = arr(draft.cutKeeps).filter((k) => k.label !== x.label)
      draft.cutKeeps.push({ label: x.label, text: text(x.line), words: String(words).trim(), date })
      out.push({ label: x.label, version: null })
    }
  }
  return out
}
