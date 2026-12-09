// The demand label, from fixed rules. Relative signals only, never counts.
//   1. Start from the autocomplete tier: strong -> high, medium -> medium, weak -> low, none -> none.
//   2. Trends compared with other keywords (shared scale): a keyword whose 12-month mean is under 10% of the
//      strongest keyword's mean steps down one level (high -> medium -> low; low and none stay).
//   3. No autocomplete signal but Trends mean of 2 or more: low.
//   4. Trends direction is reported next to the label and never moves it.
const STEPS = ['none', 'low', 'medium', 'high']

export function demandLabel(tier, trend, leaderMean) {
  let level = { strong: 'high', medium: 'medium', weak: 'low', none: 'none' }[tier]
  const reasons = [`autocomplete ${tier}`]
  if (trend) {
    if (level === 'none' && trend.mean >= 2) {
      level = 'low'
      reasons.push('Trends shows some interest')
    }
    if (leaderMean > 0 && trend.mean < leaderMean * 0.1 && STEPS.indexOf(level) > 1) {
      level = STEPS[STEPS.indexOf(level) - 1]
      reasons.push('under 10% of the strongest keyword on Trends')
    }
  }
  return { label: level, reasons }
}

export const CAVEAT = 'These are relative signals, not search counts. Autocomplete shows how soon YouTube offers a search as you type. Trends is 0-100 against the highest point of the keywords compared in one request.'
