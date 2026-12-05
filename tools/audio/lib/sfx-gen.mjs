// yt audio sfx gen: one sound effect from the ElevenLabs sound generation API, filed into the library inbox
// (inbox/elevenlabs/) with a manifest record, then indexed like any other sound. The key is read from the Keychain at call
// time and lives only in this call: never printed, logged or written, and no error carries it. fetch and the Keychain read
// are injected, so tests never reach the network or the real key.
import fs from 'node:fs'
import path from 'node:path'

import { keychainSecret } from '../../core/lib/keychain.mjs'
import { freeName } from './sfx-inbox.mjs'

export const SFX_GEN = {
  url: 'https://api.elevenlabs.io/v1/sound-generation',
  model: 'eleven_text_to_sound_v3',
  // the best mp3 first; a plan that does not allow it gets the next one
  formats: ['mp3_44100_192', 'mp3_44100_128'],
  licence: 'ElevenLabs paid plan: commercial use of generated sound effects (ElevenLabs Terms of Service)',
  licenceUrl: 'https://elevenlabs.io/terms-of-use',
  keychain: { service: 'elevenlabs-api-key', account: null },
  minSec: 0.5,
  maxSec: 30,
}

const localDate = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** a file name from the prompt's first words: lower case, letters and digits joined by "-" */
export function nameFromPrompt(prompt) {
  const w = String(prompt).toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}\s-]/gu, ' ').split(/\s+/).filter(Boolean).slice(0, 6)
  return w.join('-').slice(0, 60) || 'sound'
}

/** the checked options, or an Error naming the bad one */
export function genOptions({ prompt, seconds = null, loop = false, influence = 0.5, name = null, plan = null }) {
  if (!String(prompt ?? '').trim()) throw new Error('the prompt is empty: describe the sound, like "a ceramic egg cup set down on a stone sill, one light clink"')
  if (seconds !== null && !(Number.isFinite(seconds) && seconds >= SFX_GEN.minSec && seconds <= SFX_GEN.maxSec)) throw new Error(`--seconds must be ${SFX_GEN.minSec} to ${SFX_GEN.maxSec}`)
  if (!(Number.isFinite(influence) && influence >= 0 && influence <= 1)) throw new Error('--influence must be 0 to 1 (how closely the sound follows the prompt)')
  if (name !== null && !/^[a-z0-9][a-z0-9-]{0,59}$/.test(name)) throw new Error('--name takes lower case letters, digits and "-", like egg-cup-clink')
  if (plan !== null && (!String(plan).trim() || /[|\n]/.test(plan))) throw new Error('--plan takes the ElevenLabs plan name, like Creator (no "|")')
  return { prompt: String(prompt).trim(), seconds, loop: !!loop, influence, name: name ?? nameFromPrompt(prompt), plan: plan === null ? null : String(plan).trim() }
}

/** the request body the API takes */
export const requestBody = (o) => ({ text: o.prompt, model_id: SFX_GEN.model, prompt_influence: o.influence, ...(o.seconds !== null ? { duration_seconds: o.seconds } : {}), ...(o.loop ? { loop: true } : {}) })

/** a reply's start as one safe line: whitespace folded, the key cut out if it were ever echoed */
const clip = (s, key) => String(s).replace(/\s+/g, ' ').split(key || '\u0000').join('<key>').slice(0, 200)

/**
 * Generates one sound. Tries each format in SFX_GEN.formats; a 400, 403 or 422 on one moves to the next (a plan without the
 * 192k mp3 refuses it). Returns { bytes: Buffer, format }. Throws with the status and the start of the reply.
 */
export async function generate(o, { fetch: f = globalThis.fetch, secret = () => keychainSecret(SFX_GEN.keychain) } = {}) {
  let key
  try {
    key = secret()
  } catch {
    throw new Error(`no ElevenLabs key in the Keychain (service ${SFX_GEN.keychain.service}); store it with: security add-generic-password -s ${SFX_GEN.keychain.service} -a <account> -w`)
  }
  let last = null
  for (const format of SFX_GEN.formats) {
    const r = await f(`${SFX_GEN.url}?output_format=${format}`, { method: 'POST', headers: { 'xi-api-key': key, 'content-type': 'application/json', accept: 'audio/mpeg' }, body: JSON.stringify(requestBody(o)) })
    if (r.ok) {
      const bytes = Buffer.from(await r.arrayBuffer())
      if (bytes.length < 256) throw new Error(`the sound came back nearly empty (${bytes.length} bytes)`)
      return { bytes, format }
    }
    const text = await r.text().catch(() => '')
    last = Object.assign(new Error(`sound generation failed: HTTP ${r.status} ${clip(text, key)}`), { status: r.status })
    if (![400, 403, 422].includes(r.status)) break
  }
  throw last
}

/**
 * Writes the sound into <libraryDir>/inbox/elevenlabs/<name>.mp3 (a free name: "name (2).mp3" when taken) and appends its
 * record to inbox/manifest.json (atomically). Refuses a manifest that is not a list before anything is written.
 * Returns { file, record }.
 */
export function manifestList(libraryDir) {
  const manifestFile = path.join(libraryDir, 'inbox', 'manifest.json')
  if (!fs.existsSync(manifestFile)) return []
  let list
  try {
    list = JSON.parse(fs.readFileSync(manifestFile, 'utf8'))
  } catch (e) {
    throw new Error(`${manifestFile} is not valid JSON (${e.message}); nothing was written`)
  }
  if (!Array.isArray(list)) throw new Error(`${manifestFile} must be a list of records; nothing was written`)
  return list
}

export function fileGenerated({ libraryDir, bytes, format, o, now = new Date() }) {
  const inbox = path.join(libraryDir, 'inbox')
  const manifestFile = path.join(inbox, 'manifest.json')
  const list = manifestList(libraryDir)
  const dir = path.join(inbox, 'elevenlabs')
  fs.mkdirSync(dir, { recursive: true })
  const final = freeName(dir, `${o.name}.mp3`)
  const file = path.join(dir, final)
  fs.writeFileSync(file, bytes, { flag: 'wx' })
  const date = localDate(now)
  const record = {
    file: `elevenlabs/${final}`,
    source: 'elevenlabs',
    pack_or_category: 'elevenlabs',
    title: o.prompt,
    prompt: o.prompt,
    model: SFX_GEN.model,
    output_format: format,
    duration_seconds: o.seconds,
    loop: o.loop,
    prompt_influence: o.influence,
    licence: SFX_GEN.licence,
    licence_url: SFX_GEN.licenceUrl,
    page_url: null,
    plan: o.plan ?? null,
    // the licence holds only if the plan was paid on the day the sound was made: the date and the plan stay in the record
    licence_proof: `generated on ${date} with ${SFX_GEN.model} on the owner's paid ElevenLabs plan${o.plan ? ` (${o.plan})` : ''}`,
    fetched: date,
  }
  const tmp = `${manifestFile}.part`
  fs.writeFileSync(tmp, `${JSON.stringify([...list, record], null, 2)}\n`)
  fs.renameSync(tmp, manifestFile)
  return { file, record }
}
