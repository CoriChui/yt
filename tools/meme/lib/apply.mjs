// yt meme apply: store each live meme in the owner's vault, rebuild the cut copy with the real vault ids,
// and record the use. The owner's --apply is the yes for every meme, so nothing here asks.
import { insertMemes } from './insert.mjs'

const lastLine = (r) => String(r.stderr || r.stdout || '').trim().split('\n').filter(Boolean).at(-1) || `exit ${r.status}`
const sectionArg = (s) => (s && typeof s === 'object' ? `${s.start}-${s.end}` : s)

// Runs vault add for one meme. Returns { id } or { why }.
function addToVault(m, beat, run) {
  const entry = {
    name: m.name,
    aliases: [],
    kind: m.kind,
    source_url: m.candidates[m.pick].url,
    source_query: m.name,
    situations: beat?.voice ? [beat.voice] : [],
    emotions: [],
    tags: [],
  }
  // The raw download is what the section was cut from; without it the processed file is stored whole.
  const file = m.raw || m.file
  const args = ['add', '--entry', JSON.stringify(entry), '--file', file]
  if (m.raw && m.kind === 'clip' && m.section) args.push('--section', String(sectionArg(m.section)))
  const r = run('vault', args)
  if (r.status !== 0) return { why: `vault add failed: ${lastLine(r)}` }
  try {
    const id = JSON.parse(r.stdout).id
    if (typeof id === 'string' && id) return { id }
  } catch { /* falls through */ }
  return { why: 'vault add printed no id' }
}

/**
 * applyMemes(proposal, raw, motion, { memeDir, run, slug, beats, videoDir, motionDir })
 *   -> { proposal, cut, motion, map, ids, dropped, warnings }.
 * proposal comes back with vaultId set and dropped: { why } on a meme the vault refused (it is left out of the cut).
 * ids: meme number -> vault id for each placed meme. beats (memeBeats), videoDir and motionDir go to insertMemes.
 * decision: a scratchpad decision id (D4). It is added to `decisions` on every meme beat and on the beat each sound reacts to.
 * run(sub, args) -> { status, stdout, stderr } runs a python script, as in getMemes.
 * A meme that already has a vaultId is not added again; vault used still runs once for each placed meme.
 */
export function applyMemes(proposal, raw, motion, { memeDir, run, slug, beats, videoDir = null, motionDir = videoDir, decision = null }) {
  if (decision != null && !/^D\d+$/.test(decision)) throw new Error(`--decision "${decision}" is not a decision id like D4`)
  const out = structuredClone(proposal)
  const dropped = []
  const warnings = []
  for (const m of out.memes ?? []) {
    if (m.struck || m.dropped || !m.file || m.vaultId) continue
    const r = addToVault(m, beats[m.after - 1], run)
    if (r.id) {
      m.vaultId = r.id
    } else {
      m.dropped = { why: r.why }
      dropped.push({ n: m.n, name: m.name, why: r.why })
    }
  }
  // insertMemes names a meme by its id, so it gets the vault id (the vault may have added -2 to the name).
  const live = { ...out, memes: out.memes.filter((m) => m.vaultId).map((m) => ({ ...m, id: m.vaultId })) }
  const r = insertMemes(raw, motion, live, { memeDir, videoDir, motionDir, beats })
  if (decision) {
    // Every meme beat, and the beat each sound reacts to (its new number), names the decision, so coverage maps it.
    const placed = live.memes.filter((m) => !m.struck && !m.dropped && m.file)
    const clips = placed.filter((m) => m.kind === 'clip')
    const targets = new Set(placed.filter((m) => m.kind === 'sound').map((m) => m.after + clips.filter((c) => c.after < m.after).length))
    r.cut.beats.forEach((b, i) => {
      if (!b.meme && !targets.has(i + 1)) return
      if (!(b.decisions ?? []).includes(decision)) b.decisions = [...(b.decisions ?? []), decision]
    })
  }
  const ids = {}
  for (const m of live.memes) {
    if (m.struck || m.dropped || !m.file) continue
    ids[m.n] = m.vaultId
    const u = run('vault', ['used', m.vaultId, '--video', slug])
    if (u.status !== 0) warnings.push(`meme ${m.n} "${m.name}": vault used failed: ${lastLine(u)}`)
  }
  // insertMemes points the motion list at the preview copy. The video's own motion.json keeps its cut, and its video if it had one.
  let outMotion = r.motion
  if (outMotion && motion) {
    outMotion = { ...outMotion, cut: motion.cut }
    if (motion.video == null) delete outMotion.video
    if (outMotion.cut === undefined) delete outMotion.cut
  }
  return { proposal: out, cut: r.cut, motion: outMotion, map: r.map, ids, dropped, warnings }
}
