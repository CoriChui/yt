// A fingerprint of what the viewer sees and hears in a cut: per beat, in order, the source and its span,
// the speed, the voice line, the push-in, the graphic and the placeholder. Labels, notes, scene names and
// formatting are left out, so tidying the cut list never makes the owner's storyboard approval stale.
import crypto from 'node:crypto'

const SEEN = ['src', 'in', 'out', 'dur', 'speed', 'voice', 'fx', 'shot', 'type', 'placeholder', 'at', 'mute']

const stable = (v) => (Array.isArray(v) ? v.map(stable) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, stable(v[k])])) : v)

export function cutHash(cut) {
  const beats = (cut.beats ?? []).map((b) => Object.fromEntries(SEEN.filter((k) => b[k] !== undefined).map((k) => [k, stable(b[k])])))
  return crypto.createHash('sha256').update(JSON.stringify(beats)).digest('hex')
}
