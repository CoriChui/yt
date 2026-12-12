// In-line speaking rate: include word durations and only the short gaps between them.
export function inlineWpm(words) {
  if (!Array.isArray(words) || !words.length) throw new Error('no word timings')
  let seconds = 0
  let previous = null
  let previousStart = -Infinity
  for (const word of words) {
    const start = word.start ?? word.s
    const end = word.end ?? word.e
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < start || start < previousStart) {
      throw new Error('invalid word timings')
    }
    seconds += end - start
    // Word aligners overlap adjacent words; the signed gap removes that overlap.
    if (previous !== null && start - previous < 0.35) seconds += start - previous
    previous = end
    previousStart = start
  }
  if (seconds <= 0) throw new Error('word timings have no duration')
  return 60 * words.length / seconds
}

// The supported Kokoro speed range. Keep the ratio unrounded for cache identity.
export const MIN_GUIDE_SPEED = 0.5
export const MAX_GUIDE_SPEED = 2
export function matchedSpeed(cloneWpm, liamWpm) {
  if (![cloneWpm, liamWpm].every((v) => Number.isFinite(v) && v > 0)) throw new Error('rates must be positive')
  return Math.max(MIN_GUIDE_SPEED, Math.min(MAX_GUIDE_SPEED, cloneWpm / liamWpm))
}

export function median(values) {
  if (!values.length || values.some((v) => !Number.isFinite(v))) throw new Error('no valid rates')
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}
