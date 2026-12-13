// yt voice clone takes: more takes of one line, to pick by ear, and --use to put one in the reading. A take is the line's
// own request with another seed. Takes are only added, never deleted or made again, and take 0 is the line as the reading
// had it, so a pick can always be taken back.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import { writeWav } from './assemble.mjs'
import { cleanReadLine, decodeFile, putCache, readItems } from './clone.mjs'
import { checkOwnVoice } from './clone-vendor.mjs'
import { locatorsFor, syncDictionary } from './clone-pronunciation.mjs'

const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()
const hash = (b) => createHash('sha1').update(b).digest('hex').slice(0, 16)

export const takesDir = (outDir, beat) => path.join(outDir, 'takes', `beat-${String(beat).padStart(2, '0')}`)
const stateFile = (dir) => path.join(dir, 'takes.json')
const readState = (dir) => {
  try {
    const j = JSON.parse(fs.readFileSync(stateFile(dir), 'utf8'))
    return Array.isArray(j?.takes) ? j : { takes: [] }
  } catch {
    return { takes: [] }
  }
}
const writeState = (dir, state) => {
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(stateFile(dir), `${JSON.stringify(state, null, 1)}\n`)
}

/** The item of one beat's line, or a plain error. */
function itemOf({ lines, beat, cfg, voiceId, pron }) {
  const it = readItems({ lines, cfg, voiceId, pron }).find((x) => x.line.beat === beat)
  if (!it) throw new Error(`beat ${beat} has no voice line`)
  return it
}

/** The take file the saved reading plays for a beat, or null. */
function savedFile(outDir, it) {
  try {
    const side = JSON.parse(fs.readFileSync(path.join(outDir, 'voice-clone.json'), 'utf8'))
    const l = side.mode === 'read' && side.lines.find((x) => x.beat === it.line.beat)
    if (l && oneLine(l.line) === oneLine(it.line.text) && (l.delivery ?? null) === it.delivery && fs.existsSync(l.file)) return l.file
  } catch { /* no reading yet */ }
  return fs.existsSync(it.file) ? it.file : null
}

/** A copy of a take's bytes in the cache under its own name, so a pick that moves the line's file never loses it. */
const keep = (cfg, bytes, seed) => {
  const file = path.join(cfg.cache, `take-${hash(bytes)}${seed === null ? '' : `-s${seed}`}.wav`)
  if (!fs.existsSync(file)) putCache(file, bytes)
  return file
}

/** A take's way of being said: a take made for another text or other rules is not this line any more. */
const sayOf = (it) => hash(JSON.stringify([it.body.text, it.body.model_id, it.body.voice_settings, it.rules ?? null]))

/**
 * Makes n more takes of a beat's line. Returns { dir, takes: [{ n, seed, file, listen }], made } (on a dry run:
 * { toMake, chars }).
 */
export async function makeTakes({ lines, beat, n, cfg, voiceId, pron = {}, outDir, dryRun = false, client, decode = decodeFile, log = () => {} }) {
  const it = itemOf({ lines, beat, cfg, voiceId, pron })
  const dir = takesDir(outDir, beat)
  const state = readState(dir)
  if (dryRun) return { toMake: n, chars: n * it.body.text.length, dir }
  const say = sayOf(it)
  const add = (bytes, seed) => {
    const file = keep(cfg, bytes, seed)
    const num = state.takes.reduce((m, t) => Math.max(m, t.n), -1) + 1
    const listen = path.join(dir, `take-${num}.wav`)
    fs.mkdirSync(dir, { recursive: true })
    writeWav(listen, cleanReadLine(decode(file)))
    state.takes.push({ n: num, beat, text: it.line.text, say, seed, file, listen })
    writeState(dir, state)
    return num
  }
  const now = savedFile(outDir, it)
  if (now) {
    const bytes = fs.readFileSync(now)
    if (!state.takes.some((t) => t.say === say && fs.existsSync(t.file) && fs.readFileSync(t.file).equals(bytes))) log(`take ${add(bytes, null)}: the line as the reading has it`)
  }
  await checkOwnVoice(client, voiceId, cfg.read.model)
  const dict = await syncDictionary({ client, cfg, log })
  let made = 0
  for (let k = 0; k < n; k++) {
    const seed = state.takes.reduce((m, t) => Math.max(m, t.seed ?? 0), 0) + 1
    const body = { ...it.body, seed, ...(dict ? { pronunciation_dictionary_locators: locatorsFor(dict) } : {}) }
    let bytes
    try {
      bytes = await client.speak(voiceId, body, cfg.format)
    } catch (e) {
      throw new Error(`beat ${beat}, seed ${seed}: ${e.message}`)
    }
    log(`take ${add(bytes, seed)}: seed ${seed}`)
    made++
  }
  return { dir, made, takes: state.takes.filter((t) => t.say === say) }
}

/**
 * Puts a take where the read looks for this line (its cache file). The file that was there stays beside it under another
 * name. Returns { file, take }. The reading itself is cut again by runRead with the beat in `only` and in `recut`.
 */
export function useTake({ lines, beat, n, cfg, voiceId, pron = {}, outDir }) {
  const it = itemOf({ lines, beat, cfg, voiceId, pron })
  const dir = takesDir(outDir, beat)
  const state = readState(dir)
  const take = state.takes.find((t) => t.n === n)
  if (!take) throw new Error(`beat ${beat} has no take ${n}${state.takes.length ? `: it has ${state.takes.map((t) => t.n).join(', ')}` : `; make some with yt voice clone takes --beat ${beat} -n 3`}`)
  if (take.say !== sayOf(it)) throw new Error(`take ${n} of beat ${beat} is of another text or other rules ("${take.text}"); the line is now "${it.line.text}". Make new takes`)
  if (!fs.existsSync(take.file)) throw new Error(`the file of take ${n} is gone (${take.file})`)
  const bytes = fs.readFileSync(take.file)
  if (fs.existsSync(it.file)) {
    const had = fs.readFileSync(it.file)
    if (!had.equals(bytes)) putCache(path.join(cfg.cache, `was-${it.key}-${hash(had)}.wav`), had)
  }
  putCache(it.file, bytes)
  writeState(dir, { ...state, used: n })
  return { file: it.file, take }
}
