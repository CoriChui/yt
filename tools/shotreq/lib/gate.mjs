// The gate yt build and yt cut preview hold before a preview goes to the owner: every shot-requirements line is mapped, and the
// judged ones have a fresh verdict with no unwaived fail. A video with no shot-requirements.md has no gate.
import { cutStampOf } from '../../roughcut/lib/stamp.mjs'
import { mapMessage, mapStatus } from './map.mjs'
import { verdictStatus } from './verdict.mjs'

/** { ok, message }. cutHash may be given (tests); else it is worked out from raw and file. */
export function shotReqGate({ root, raw, file, cutHash = null, status = null }) {
  const s = status ?? mapStatus(root)
  if (!s.present) return { ok: true, message: null }
  const m = mapMessage(s)
  if (m) return { ok: false, message: m }
  let hash = cutHash
  if (!hash) { try { hash = cutStampOf({ raw, file, root }) } catch { hash = null } }
  const v = verdictStatus(root, { judged: s.judged, cutHash: hash })
  return v.ok ? { ok: true, message: null } : { ok: false, message: v.problems.join('. ') }
}
