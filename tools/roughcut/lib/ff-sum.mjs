// Sums of time ranges for ffmpeg expressions (a select, an enable). ffmpeg 8.1 refuses a sum of more than 100
// terms ("Cannot allocate memory", bug 7ab2); brackets reset that count, so a long sum is nested in groups.

/** Ranges [[from, to]] sorted, with touching or overlapping ones joined (the same times pass either way). */
export function mergeRanges(ranges) {
  const out = [];
  for (const [a, b] of [...ranges].sort((x, y) => x[0] - y[0])) {
    const last = out[out.length - 1];
    if (last && a <= last[1] + 1e-6) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

/** terms joined with +, nested in brackets of at most `group` terms at every depth. */
export function nestedSum(terms, group = 50) {
  let t = terms;
  while (t.length > group) {
    const next = [];
    for (let i = 0; i < t.length; i += group) next.push(`(${t.slice(i, i + group).join('+')})`);
    t = next;
  }
  return t.join('+');
}
