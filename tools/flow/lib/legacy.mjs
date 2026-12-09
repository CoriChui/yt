// Stage ids that changed. The thumbnail and the title were one stage, "candidates", until 2026-12-09 (owner: "I also want
// thumbnail to be second important in the order after idea, then title"). A flow state or baseline written before then names
// the old id; both new stages read it, with the old stage's hash (the hook pick it was made from) as legacyHash.
export const LEGACY = { thumbnail: 'candidates', title: 'candidates' }

/** Settled in the baseline (exported before the flow was on), under its own id or, for a renamed stage, the old one. */
export function settledBefore(stage, baseline) {
  const settled = baseline?.settled ?? {}
  if (stage.hash && settled[stage.id] === stage.hash) return true
  const was = LEGACY[stage.id]
  return Boolean(was && stage.legacyHash && settled[was] === stage.legacyHash)
}
