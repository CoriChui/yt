// Where a voice line came from. An agent-written line has one source: the voice draft, picked or edited by the owner. The
// owner's own words have theirs: a fact of kind owner, their words in the voice changes, what they said in a free take. The
// hook sentence they picked is theirs too.
// Compared word by word, so spaces, case, quotes and punctuation do not matter and one changed word does.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { readFreeMap } from '../../core/lib/free-voice.mjs'

const arr = (v) => (Array.isArray(v) ? v : [])
const words = (t) => (String(t ?? '').toLowerCase().replace(/['’‘`]/g, '').match(/[\p{L}\p{N}]+/gu) ?? []).join(' ')

function json(file) {
  if (!existsSync(file)) return null
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch (e) {
    throw new Error(`${file} cannot be read (${e.message})`)
  }
}

/** The owner's own words on record: facts of kind owner, words in the voice changes, the free take's phrases joined. */
export function ownerLines(root, config) {
  const facts = json(join(root, 'voice-facts.json'))
  const changes = json(join(root, String(config?.voice?.changes ?? 'voice-changes.json')))
  const map = config?.paths?.output ? readFreeMap(config) : null
  return [
    ...Object.values(facts && typeof facts === 'object' ? facts : {}).flatMap(arr).filter((f) => f?.kind === 'owner').map((f) => f.text),
    ...arr(changes).map((c) => c?.words),
    ...(map ? [map.phrases.map((p) => p.text).join(' ')] : []),
  ].map((t) => String(t ?? '')).filter((t) => t.trim())
}

/** The lines the owner picked or edited in the voice draft. */
export const pickedLines = (draft) =>
  arr(draft?.beats).map((b) => b?.edited ?? arr(b?.versions).find((v) => v?.id === b?.picked)?.text).filter((t) => typeof t === 'string' && t.trim())

/** The lines an overnight build took for beats the owner had not picked (a beat's `night`). An owner pick on the beat wins. */
export const nightLines = (draft) =>
  arr(draft?.beats).filter((b) => b?.picked === undefined && b?.night).map((b) => arr(b?.versions).find((v) => v?.id === b.night.picked)?.text).filter((t) => typeof t === 'string' && t.trim())

/** The beats of a cut whose line has no source: [{ label, line, beat }] (beat is the index). baseline: lines already there when the flow was switched on. night: the night picks count too. */
export function unsourcedLines({ raw, draft = null, owner = [], baseline = [], night = false }) {
  const exact = new Set([...pickedLines(draft), ...(night ? nightLines(draft) : []), ...arr(baseline).map((b) => b?.line ?? b)].map(words))
  const said = owner.map((t) => ` ${words(t)} `)
  return arr(raw?.beats).flatMap((b, i) => {
    const w = words(b?.voice)
    if (!w || exact.has(w) || said.some((s) => s.includes(` ${w} `))) return []
    return [{ label: String(b.label ?? ''), line: String(b.voice).replace(/\s+/g, ' ').trim(), beat: i }]
  })
}

const hookLine = (root) => [json(join(root, 'hook', 'pick.json'))?.sentence].filter((t) => typeof t === 'string' && t.trim())

/** unsourcedLines for a video folder, with its draft and its owner lines read from disk. */
export const unsourcedIn = ({ root, config, raw, baseline, night = false }) =>
  unsourcedLines({ raw, draft: json(join(root, 'voice-draft.json')), owner: [...ownerLines(root, config), ...hookLine(root)], baseline, night })
