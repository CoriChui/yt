// The voice service behind yt voice clone (ElevenLabs): the settings from voice.clone, the key from the Keychain at call
// time, and three calls (the voice's record, text to speech, speech to speech). fetch and the Keychain read are injected,
// so tests never reach the network or the real key. The key lives only in this module's closure: it is never printed,
// logged or written, and no error message carries it.
import { keychainSecret } from '../../core/lib/keychain.mjs'
import { expandHome } from '../../core/lib/project.mjs'
import { mergePronunciation } from './clone-pronunciation.mjs'

const API = 'https://api.elevenlabs.io/v1'

/** voice.clone with its defaults filled in and the cache folder expanded. */
export function cloneConfig(config) {
  const c = config.voice?.clone ?? {}
  return {
    vendor: c.vendor ?? 'elevenlabs',
    voiceId: c.voiceId ?? null,
    keychain: { service: c.keychain?.service ?? 'elevenlabs-api-key', account: c.keychain?.account ?? null },
    read: { model: c.read?.model, settings: c.read?.settings ?? {} },
    revoice: { model: c.revoice?.model, settings: c.revoice?.settings ?? {}, maxGainDb: c.revoice?.maxGainDb ?? 12, seeds: c.revoice?.seeds ?? {} },
    cache: expandHome(c.cache ?? '~/Library/Caches/yt/voice/clone'),
    format: c.format ?? 'wav_48000',
    pronunciation: mergePronunciation(c.pronunciation, c.pronunciationAdd),
    pronunciationName: `yt-${config.channel?.id ?? 'default'}`,
  }
}

/** The one line for a missing key: where it is looked for and the command that stores it, with no value in it. */
export function keyMissingMessage({ service, account }) {
  return `no voice service key in the Keychain (service ${service}, account ${account ?? '(any)'}); store it with: security add-generic-password -s ${service} -a ${account ?? '<account>'} -w`
}

/** A sanitised one-line message: the start of the reply body, the key cut out if it were ever echoed. */
const clip = (s, key) => String(s).replace(/\s+/g, ' ').split(key || '\u0000').join('<key>').slice(0, 200)

/**
 * A client for the service. keychain: { service, account }; fetch and secret are injectable. The key is read on the first
 * call and kept in the closure. Each method throws a plain Error with the HTTP status and the start of the reply; a reply
 * that is not 200 also has the status as the error's `status`.
 */
export function vendorClient({ keychain, fetch = globalThis.fetch, secret = keychainSecret }) {
  let key = null
  const getKey = () => {
    if (key === null) {
      try {
        key = secret(keychain)
      } catch {
        throw new Error(keyMissingMessage(keychain))
      }
      if (!key) throw new Error(keyMissingMessage(keychain))
    }
    return key
  }
  async function call(path, init) {
    const k = getKey()
    let r
    try {
      r = await fetch(`${API}${path}`, { ...init, headers: { ...(init.headers ?? {}), 'xi-api-key': k } })
    } catch (e) {
      throw new Error(`could not reach the voice service: ${clip(e?.message ?? e, k)}`)
    }
    if (r.status !== 200) {
      let text = ''
      try { text = await r.text() } catch { /* no body */ }
      throw Object.assign(new Error(`the voice service said HTTP ${r.status}: ${clip(text, k)}`), { status: r.status })
    }
    return r
  }
  return {
    /** The voice's record: { voice_id, name, category, ... }. */
    async voice(id) {
      const r = await call(`/voices/${encodeURIComponent(id)}`, { method: 'GET' })
      return r.json()
    },
    /** Text to speech: the body as the service takes it (text, model_id, voice_settings, previous_text, next_text). */
    async speak(id, body, format) {
      const r = await call(`/text-to-speech/${encodeURIComponent(id)}?output_format=${format}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      })
      return Buffer.from(await r.arrayBuffer())
    },
    /** A new pronunciation dictionary from rules (as the service takes them): { id, version_id, version_rules_num }. */
    async createDictionary(name, rules) {
      const r = await call('/pronunciation-dictionaries/add-from-rules', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, rules }),
      })
      return r.json()
    },
    /** Replaces all rules of a dictionary and makes a new version: { id, version_id, version_rules_num }. */
    async setRules(id, rules) {
      const r = await call(`/pronunciation-dictionaries/${encodeURIComponent(id)}/set-rules`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rules }),
      })
      return r.json()
    },
    /** Speech to speech on one piece of the owner's reading (a WAV file's bytes). A seed asks for another take of it. */
    async revoice(id, wav, { model, settings, seed }, format) {
      const form = new FormData()
      form.append('audio', new Blob([wav], { type: 'audio/wav' }), 'piece.wav')
      form.append('model_id', model)
      form.append('voice_settings', JSON.stringify(settings))
      form.append('remove_background_noise', 'false')
      if (Number.isInteger(seed)) form.append('seed', String(seed))
      const r = await call(`/voice-changer/${encodeURIComponent(id)}?output_format=${format}`, { method: 'POST', body: form })
      return Buffer.from(await r.arrayBuffer())
    },
  }
}

const OWN = new Set(['cloned', 'professional'])

/**
 * Only the owner's voice: reads the voice's record and refuses anything but a clone (a stock voice is category "premade").
 * A professional voice is trained per model (fine_tuning.state), so with a model given, one the record says is not
 * trained yet is refused before any line is sent. voiceId comes only from config. Returns { name, category }.
 */
export async function checkOwnVoice(client, voiceId, model = null) {
  if (!voiceId) throw new Error('voice.clone.voiceId is not set: put the id of your cloned voice in video.json (voice.clone.voiceId)')
  const v = await client.voice(voiceId)
  const category = String(v?.category ?? 'unknown')
  if (!OWN.has(category)) {
    const what = category === 'premade' ? `a stock voice (category premade)` : `a voice of category ${category}`
    throw new Error(`voice ${voiceId} is ${what}; yt voice clone uses only the owner's own clone (category cloned or professional)`)
  }
  const state = v?.fine_tuning?.state
  if (model && state && typeof state === 'object' && state[model] !== undefined && state[model] !== 'fine_tuned') {
    const ready = Object.keys(state).filter((m) => state[m] === 'fine_tuned')
    throw new Error(`voice ${voiceId} is not trained for ${model} yet (${state[model]}). Ready: ${ready.join(', ') || 'none'}. Wait, or set the model in voice.clone to a ready one`)
  }
  return { name: String(v.name ?? ''), category }
}
