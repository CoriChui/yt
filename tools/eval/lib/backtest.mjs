// Scoring a critic's cold read of a shipped video against the retention dips that came later.
// A `critic` eval case passes when any one expected beat is found, so it cannot say how much better than a random pick
// the read was. This gives the share of dips caught by the N weakest beats beside the share a random pick of N would catch.
//
// answer: { video, viewers, beats: [{ n, label, eligible }], dips: [{ at, beat, beats: [n], points }] }
//   eligible is false for a beat the dip rule never looks at (the first 3%, the end run, anything not in the upload).
// output: the critic's { beats: [{ n, label, score }], leaves: [{ beat }] }.

export const WEAKEST = 10

/** Below these counts a result says nothing either way, however good the shares look. */
export const MIN_DIPS = 20
export const MIN_VIEWERS = 100

/** Chance that none of k marked items is among r drawn from total. */
function noneDrawn(total, k, r) {
  if (k <= 0 || r <= 0) return 1
  if (r > total - k) return 0
  let p = 1
  for (let i = 0; i < r; i++) p *= (total - k - i) / (total - i)
  return p
}

const r3 = (x) => Math.round(x * 1000) / 1000
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)

/** Scores by beat number. A row counts when its label is that beat's; a row with a wrong number is placed by its label if that is unique. */
function scoresByBeat(beats, rows) {
  const label = new Map(beats.map((b) => [b.n, b.label]))
  const count = new Map()
  for (const b of beats) count.set(b.label, (count.get(b.label) ?? 0) + 1)
  const numberOf = new Map(beats.filter((b) => count.get(b.label) === 1).map((b) => [b.label, b.n]))
  const out = new Map()
  for (const row of rows) {
    if (row === null || typeof row !== 'object' || !Number.isFinite(row.score)) continue
    const n = label.get(row.n) === row.label ? row.n : numberOf.get(row.label)
    if (n !== undefined && !out.has(n)) out.set(n, row.score)
  }
  return out
}

/**
 * { dips, weakest: { n, hits, chance }, leaves: { n, hits, chance }, rank, unscored } or null when the output has no usable beats.
 * hits and chance are sums over dips, so videos add up. Beats tied at the cutoff share the places left, so the order of the cut list
 * never decides a hit. rank is the mean place of the dip's own beat, 0 the weakest and 0.5 a random beat. A beat with no score is never weak.
 */
export function scoreBacktest(answer, output, { n = WEAKEST } = {}) {
  if (!Array.isArray(output?.beats)) return null
  const scores = scoresByBeat(answer.beats, output.beats)
  const pool = answer.beats.filter((b) => b.eligible).map((b) => ({ n: b.n, score: scores.get(b.n) ?? Infinity }))
  if (!pool.some((b) => b.score !== Infinity)) return null
  const N = Math.min(n, pool.length)
  const cutoff = pool.map((b) => b.score).sort((a, b) => a - b)[N - 1]
  const under = new Set(pool.filter((b) => b.score < cutoff).map((b) => b.n))
  const tied = new Set(pool.filter((b) => b.score === cutoff && cutoff !== Infinity).map((b) => b.n))
  const inPool = new Set(pool.map((b) => b.n))
  const places = Math.min(N - under.size, tied.size)

  const leaveLabels = new Set((Array.isArray(output.leaves) ? output.leaves : []).map((l) => l?.beat))
  const leaves = new Set(answer.beats.filter((b) => b.eligible && leaveLabels.has(b.label)).map((b) => b.n))

  const rows = answer.dips.map((d) => {
    const own = d.beats.filter((x) => inPool.has(x))
    const hit = own.some((x) => under.has(x)) ? 1 : 1 - noneDrawn(tied.size, own.filter((x) => tied.has(x)).length, places)
    const me = pool.find((b) => b.n === d.beat)
    const rank = me ? (pool.filter((b) => b.score < me.score).length + pool.filter((b) => b.score === me.score && b.n !== me.n).length / 2) / Math.max(1, pool.length - 1) : null
    return {
      at: d.at, beats: own, hit, chance: 1 - noneDrawn(pool.length, own.length, N), rank,
      left: own.some((x) => leaves.has(x)) ? 1 : 0, leftChance: 1 - noneDrawn(pool.length, own.length, leaves.size),
    }
  })
  const sum = (k) => r3(rows.reduce((a, r) => a + r[k], 0))
  const rank = mean(rows.map((r) => r.rank).filter((x) => x !== null))
  return {
    video: answer.video, viewers: answer.viewers ?? null, dips: rows.length,
    weakest: { n: N, hits: sum('hit'), chance: sum('chance') },
    leaves: { n: leaves.size, hits: sum('left'), chance: sum('leftChance') },
    rank: rank === null ? null : r3(rank),
    unscored: answer.beats.filter((b) => !scores.has(b.n)).length,
    rows,
  }
}

/** Sums over videos, and whether there is enough data to read anything into them. */
export function totalBacktest(results) {
  const sum = (f) => r3(results.reduce((a, r) => a + f(r), 0))
  const dips = sum((r) => r.dips)
  const thin = results.filter((r) => !(r.viewers >= MIN_VIEWERS)).map((r) => r.video)
  return {
    videos: results.length, dips,
    weakest: { hits: sum((r) => r.weakest.hits), chance: sum((r) => r.weakest.chance) },
    leaves: { hits: sum((r) => r.leaves.hits), chance: sum((r) => r.leaves.chance) },
    enough: dips >= MIN_DIPS && thin.length === 0,
    why: [
      ...(dips < MIN_DIPS ? [`${dips} dips, ${MIN_DIPS} needed`] : []),
      ...(thin.length ? [`under ${MIN_VIEWERS} viewers on the curve: ${thin.join(', ')}`] : []),
    ],
  }
}
