// Pronunciation for the clone: the rules from config (voice.clone.pronunciation, plus a video's pronunciationAdd), the
// dictionary at the voice service that holds them, and which lines a rule touches (only those get a new cache key).
// A dictionary is named by its rules and never changed: two videos with other rules have two dictionaries, so one video's
// words can't reach another. The HTTP client is injected, so tests never reach the network.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const sha16 = (s) => createHash('sha1').update(s).digest('hex').slice(0, 16)
const ALPHABETS = new Set(['ipa', 'cmu-arpabet'])

/** One config entry to a plain rule: { word, alias } or { word, phoneme, alphabet }, plus caseSensitive (default false). */
export function normalizeRule(r, where = 'voice.clone.pronunciation') {
  const word = typeof r?.word === 'string' ? r.word.trim() : ''
  if (!word) throw new Error(`${where}: every entry needs a "word"`)
  const hasAlias = typeof r.alias === 'string' && r.alias.trim() !== ''
  const hasPhoneme = typeof r.phoneme === 'string' && r.phoneme.trim() !== ''
  if (hasAlias === hasPhoneme) throw new Error(`${where}: "${word}" needs either a "phoneme" or an "alias", not both and not neither`)
  const caseSensitive = r.caseSensitive === true
  if (hasAlias) return { word, alias: r.alias.trim(), caseSensitive }
  const alphabet = r.alphabet ?? 'ipa'
  if (!ALPHABETS.has(alphabet)) throw new Error(`${where}: "${word}" alphabet must be ipa or cmu-arpabet`)
  return { word, phoneme: r.phoneme.trim(), alphabet, caseSensitive }
}

/** The channel's list with the video's additions on top; an addition for the same word replaces the channel's rule. */
export function mergePronunciation(base, add) {
  const out = new Map()
  for (const [list, where] of [[base, 'voice.clone.pronunciation'], [add, 'voice.clone.pronunciationAdd']]) {
    if (list === undefined || list === null) continue
    if (!Array.isArray(list)) throw new Error(`${where} must be a list`)
    for (const r of list) {
      const n = normalizeRule(r, where)
      out.set(n.word.toLowerCase(), n)
    }
  }
  return [...out.values()]
}

/** A rule as the service takes it. Whole words only; case-insensitive unless the rule says so. */
export function apiRule(r) {
  const common = { string_to_replace: r.word, case_sensitive: r.caseSensitive, word_boundaries: true }
  return r.alias !== undefined
    ? { ...common, type: 'alias', alias: r.alias }
    : { ...common, type: 'phoneme', phoneme: r.phoneme, alphabet: r.alphabet }
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** The rules whose word is in this text (as a whole word). */
export function rulesFor(text, rules) {
  return rules.filter((r) => new RegExp(`(?<![\\w-])${esc(r.word)}(?![\\w-])`, r.caseSensitive ? '' : 'i').test(String(text)))
}

/** A short hash of the rules a line uses, or null when it uses none (then its cache key stays what it was). */
export function lineRulesHash(text, rules) {
  const hit = rulesFor(text, rules)
  return hit.length ? sha16(JSON.stringify(hit.map(apiRule))) : null
}

const hashOf = (rules) => sha16(JSON.stringify(rules.map(apiRule)))

/** The dictionary's name: the channel and the rules. Other rules, another name. */
export const dictionaryName = (channelId, rules) => `yt-${channelId ?? 'default'}-${hashOf(rules).slice(0, 10)}`

/** Where a dictionary's id and version are kept: next to the clone cache, local, no secrets. */
export const stateFile = (cacheDir, name) => path.join(cacheDir, `pronunciation-${name.replace(/[^\w.-]/g, '_')}.json`)

function readState(file) {
  try {
    const s = JSON.parse(fs.readFileSync(file, 'utf8'))
    return s && typeof s.id === 'string' && typeof s.versionId === 'string' ? s : null
  } catch {
    return null
  }
}

function writeState(file, state) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(`${file}.part`, `${JSON.stringify(state, null, 1)}\n`)
  fs.renameSync(`${file}.part`, file)
}

/**
 * The dictionary for these rules: made once, then found again by its state file.
 * Returns { id, versionId, action: 'created' | 'unchanged', name } or null when there are no rules.
 */
export async function syncDictionary({ client, cfg, log = () => {} }) {
  const rules = cfg.pronunciation ?? []
  if (!rules.length) return null
  const name = cfg.pronunciationName
  const file = stateFile(cfg.cache, name)
  const rulesHash = hashOf(rules)
  const saved = readState(file)
  if (saved && saved.rulesHash === rulesHash) return { ...saved, action: 'unchanged' }
  const r = await client.createDictionary(name, rules.map(apiRule))
  if (typeof r?.id !== 'string' || typeof r?.version_id !== 'string') throw new Error('the voice service made a pronunciation dictionary but sent no id and version')
  const state = { name, id: r.id, versionId: r.version_id, rulesHash }
  writeState(file, state)
  log(`created the pronunciation dictionary ${name} (${rules.length} rule${rules.length === 1 ? '' : 's'})`)
  return { ...state, action: 'created' }
}

/** The field the text-to-speech call takes. */
export const locatorsFor = (d) => [{ pronunciation_dictionary_id: d.id, version_id: d.versionId }]
