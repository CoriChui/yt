// The shot-requirements verdict: judge/shot-requirements.json, written by a critic agent that looked at the cut and its frames,
// stamped with the cut's hash. { cutHash, verdicts: [{ id, verdict: "pass"|"fail"|"na", evidence }] }. Every judged line needs one.
// A fail stands until the owner waives it in their own words (judge/shot-requirements.waivers.json: [{ id, why }]).
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const verdictFile = (root) => join(root, 'judge', 'shot-requirements.json')
export const waiverFile = (root) => join(root, 'judge', 'shot-requirements.waivers.json')
const readJson = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')) } catch { return null } }
const hasOwnerWords = (why) => /["“][^"”]{2,}["”]/.test(String(why ?? ''))

/** { ok, problems }: the verdict is for this cut (cutHash), answers every judged line and has no unwaived fail. */
export function verdictStatus(root, { judged, cutHash }) {
  if (!judged.length) return { ok: true, problems: [] }
  const doc = existsSync(verdictFile(root)) ? readJson(verdictFile(root)) : null
  const how = 'the yt:critic agent reads the cut and its frames and writes judge/shot-requirements.json (yt shotreq checklist lists the lines), then yt shotreq stamp'
  if (!doc || !Array.isArray(doc.verdicts)) return { ok: false, problems: [`no shot-requirements verdict: ${how}`] }
  if (!cutHash || doc.cutHash !== cutHash) return { ok: false, problems: [`the shot-requirements verdict is for an earlier cut: ${how}`] }
  const have = new Map(doc.verdicts.map((v) => [v.id, v]))
  const problems = []
  const missing = judged.filter((l) => !have.has(l.id))
  if (missing.length) problems.push(`the shot-requirements verdict skips ${missing.length} line${missing.length > 1 ? 's' : ''}: ${missing.slice(0, 3).map((l) => `${l.id} "${l.text.slice(0, 50)}"`).join('; ')}`)
  const waivers = new Map((readJson(waiverFile(root)) ?? []).map((w) => [w.id, w]))
  const unwaived = judged.filter((l) => have.get(l.id)?.verdict === 'fail' && !(waivers.has(l.id) && hasOwnerWords(waivers.get(l.id).why)))
  if (unwaived.length) problems.push(`${unwaived.length} shot requirement${unwaived.length > 1 ? 's' : ''} failed: ${unwaived.slice(0, 3).map((l) => `${l.id} "${l.text.slice(0, 50)}" (${have.get(l.id).evidence ?? 'no evidence'})`).join('; ')}. Fix the cut or get the owner's waiver in their words`)
  const bare = judged.filter((l) => ['pass', 'na'].includes(have.get(l.id)?.verdict) && !String(have.get(l.id).evidence ?? '').trim())
  if (bare.length) problems.push(`${bare.length} verdict${bare.length > 1 ? 's name' : ' names'} no evidence (a beat and a frame): ${bare.slice(0, 3).map((l) => l.id).join(', ')}`)
  return { ok: !problems.length, problems }
}

/** Writes the cut's hash into the verdict file once the critic has written it. */
export function stampVerdict(root, cutHash) {
  const doc = readJson(verdictFile(root))
  if (!doc || !Array.isArray(doc.verdicts)) throw new Error('judge/shot-requirements.json is missing or has no verdicts')
  writeFileSync(verdictFile(root), `${JSON.stringify({ ...doc, cutHash, stampedAt: new Date().toISOString() }, null, 2)}\n`)
}
