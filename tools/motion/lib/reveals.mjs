// A list that reveals its items (a table's rows, a board's slots, a ladder's steps) should do it at a
// steady pace. A long hold followed by a burst reads as a mistake and never matches a voice that names the
// items one by one. This finds such lists in a shot's props: arrays of three or more objects with a numeric
// "at" whose gaps differ by more than `ratio` times (default 3) between the longest and the shortest.

/** Lists in props that reveal unevenly: [{ path, times, gaps, ratio }]. */
export function bunchedReveals(props, { ratio = 3 } = {}) {
  const found = [];
  const walk = (v, where) => {
    if (Array.isArray(v)) {
      const times = v.map((x) => (x && typeof x === 'object' && typeof x.at === 'number' ? x.at : null));
      if (v.length >= 3 && times.every((t) => t !== null)) {
        const sorted = [...times].sort((a, b) => a - b);
        const gaps = sorted.slice(1).map((t, i) => +(t - sorted[i]).toFixed(3)).filter((g) => g > 0);
        if (gaps.length >= 2) {
          const r = Math.max(...gaps) / Math.min(...gaps);
          if (r > ratio) found.push({ path: where, times: sorted, gaps, ratio: +r.toFixed(1) });
        }
      }
      v.forEach((x, i) => walk(x, `${where}[${i}]`));
    } else if (v && typeof v === 'object') {
      for (const [k, x] of Object.entries(v)) walk(x, where ? `${where}.${k}` : k);
    }
  };
  walk(props, '');
  return found;
}
