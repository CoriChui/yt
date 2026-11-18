// The packaging ledger: one row per published video, joining what we shipped (the title angle and thumbnail words that were
// picked, the hook family) to how it did (impressions, click rate, average view percentage, views at 48 h and 7 d). It feeds
// the creator-rule hypotheses. Pure: the CLI reads the files and writes the ledger. A file that is not there is named in
// `missing` and its fields are null; nothing is guessed. (rank.mjs keeps its own ledgerRow, hence packagingRow.)

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/**
 * candidates: packaging/candidates.json or null. hookPick: hook/pick.json or null. readings: { '48h', '7d' }, each a
 * measure/<label>.json object or null. At least one reading must exist (the caller checks).
 */
export function packagingRow({ candidates, hookPick, readings }, { folder, channel = 'agent-devlog' }) {
  // a reading taken outside its window is not that label's value: its views stay out of views48h / views7d
  const onTime = (r) => (r && r.timing !== 'late' && r.timing !== 'early' ? r : null);
  // the live public count only; the analytics view count lags by days and is never used here
  const liveViews = (r) => num(r?.live?.views);
  const latest = readings['7d'] ?? readings['48h'];
  const pick = candidates?.pick ?? null;
  const titleAngle = candidates?.titles?.find((t) => t.text === latest.title)?.angle
    ?? (pick ? candidates?.titles?.[pick.title - 1]?.angle : null) ?? null;
  const thumbnailWords = pick ? candidates?.thumbnails?.[pick.thumbnail - 1]?.words ?? null : null;
  const missing = [];
  if (!candidates) missing.push('packaging/candidates.json');
  if (!hookPick) missing.push('hook/pick.json');
  for (const l of ['48h', '7d']) {
    if (!readings[l]) missing.push(`measure/${l}.json`);
    else if (!onTime(readings[l])) missing.push(`measure/${l}.json (taken at ${readings[l].ageHours ?? '?'} h, ${readings[l].timing}: views not used)`);
    else if (liveViews(readings[l]) === null) missing.push(`measure/${l}.json (no live view count: views not used; read it again with yt measure --label ${l})`);
  }
  if (candidates && titleAngle === null) missing.push('title angle');
  const partial = latest.impressions?.partial === true;
  return {
    videoId: latest.videoId,
    folder,
    channel,
    title: latest.title ?? null,
    titleAngle,
    thumbnailWords,
    hookFamily: hookPick?.family ?? null,
    lengthSec: num(latest.durationSec),
    impressions: partial ? null : num(latest.impressions?.value),
    ctr: partial ? null : num(latest.impressions?.ctr),
    averageViewPercentage: num(latest.averageViewPercentage),
    views48h: liveViews(onTime(readings['48h'])),
    views7d: liveViews(onTime(readings['7d'])),
    missing,
  };
}

/** The ledger text with the row added; the same videoId replaces its row, never adds a second. A bad line throws, naming it. */
export function mergePackagingRow(text, row) {
  const rows = [];
  String(text ?? '').split('\n').forEach((line, i) => {
    if (!line.trim()) return;
    try {
      rows.push(JSON.parse(line));
    } catch (e) {
      throw new Error(`packaging-ledger.jsonl line ${i + 1} is not valid JSON (${e.message})`);
    }
  });
  const at = rows.findIndex((r) => r.videoId === row.videoId);
  if (at >= 0) rows[at] = row;
  else rows.push(row);
  return rows.map((r) => JSON.stringify(r)).join('\n') + '\n';
}
