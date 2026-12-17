// Small stats helpers for the refs report and coder calibration. Pure, no I/O.

// Linear interpolation between order statistics (R type 7).
export function quantile(xs, q) {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const h = (s.length - 1) * q
  const lo = Math.floor(h)
  const hi = Math.ceil(h)
  return s[lo] + (s[hi] - s[lo]) * (h - lo)
}

export const summary = (xs) => ({ n: xs.length, median: quantile(xs, 0.5), p25: quantile(xs, 0.25), p75: quantile(xs, 0.75) })

// Seeded PRNG so an interval repeats run to run.
function mulberry32(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Resample whole clusters (e.g. channels) with replacement, so many videos from one channel
// don't fake a tight interval. Returns the 95% percentile interval of the median.
export function clusterBootstrap(rows, { draws = 2000, seed = 1, log = false } = {}) {
  const byCluster = new Map()
  for (const r of rows) {
    const v = log ? Math.log(r.value) : r.value
    if (!byCluster.has(r.cluster)) byCluster.set(r.cluster, [])
    byCluster.get(r.cluster).push(v)
  }
  const groups = [...byCluster.values()]
  if (groups.length < 3) return null
  const rand = mulberry32(seed)
  const meds = []
  for (let d = 0; d < draws; d++) {
    const pool = []
    for (let i = 0; i < groups.length; i++) pool.push(...groups[Math.floor(rand() * groups.length)])
    meds.push(quantile(pool, 0.5))
  }
  const lo = quantile(meds, 0.025)
  const hi = quantile(meds, 0.975)
  return log ? { lo: Math.exp(lo), hi: Math.exp(hi) } : { lo, hi }
}

export function shares(values) {
  const counts = {}
  for (const v of values) counts[v] = (counts[v] || 0) + 1
  const out = {}
  for (const [option, n] of Object.entries(counts)) out[option] = { n, share: n / values.length }
  return out
}

// Top option, or null when it falls short of the threshold or ties for first.
export function consensus(values, threshold) {
  const entries = Object.entries(shares(values)).sort((a, b) => b[1].n - a[1].n)
  if (!entries.length) return null
  const [option, top] = entries[0]
  if (top.share < threshold) return null
  if (entries[1] && entries[1][1].n === top.n) return null
  return { option, share: top.share }
}

export function cohenKappa(a, b) {
  const n = a.length
  if (!n || n !== b.length) return { kappa: null, agreement: null, n }
  let same = 0
  const ca = {}
  const cb = {}
  for (let i = 0; i < n; i++) {
    if (a[i] === b[i]) same++
    ca[a[i]] = (ca[a[i]] || 0) + 1
    cb[b[i]] = (cb[b[i]] || 0) + 1
  }
  const agreement = same / n
  let chance = 0
  for (const k of Object.keys(ca)) chance += (ca[k] / n) * ((cb[k] || 0) / n)
  // Both coders used one identical label: no chance baseline to correct, treat as full agreement.
  const kappa = chance === 1 ? 1 : (agreement - chance) / (1 - chance)
  return { kappa, agreement, n }
}
