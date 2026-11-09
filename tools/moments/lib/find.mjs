// Turns a session's logs into a list of moments for the edit. Pure functions; sources.mjs does the I/O.
// A moment: { at: ms since epoch, side (an agent pane's name, 'repo' or 'obs'), kind, text }.

const CORRECTION = /\b(mistakes?|wrong|was off|caught (it|that|a|an|my|two|one)|turns? out|turned out|re-?recorded|oops|my own error|I fixed|fixed it)\b/i;
const firstLine = (s, n = 160) => {
  const line = String(s).trim().split('\n').find((l) => l.trim()) ?? '';
  return line.length > n ? `${line.slice(0, n - 1)}…` : line;
};
const sentenceWith = (text, re) => {
  // Lines first (lists and headings end without a full stop), then sentences within a line
  const sentences = String(text).split(/\n+/).flatMap((line) => line.trim().split(/(?<=[.!?])\s+/));
  return firstLine(sentences.find((s) => re.test(s)) ?? '');
};

/**
 * entries: parsed transcript lines of one interactive session, in file order. side: the pane's name.
 * Only the main conversation: the agent's own helpers (sidechains) are left out.
 */
export function transcriptMoments(entries, side, { longToolMs = 120_000, turnGapMs = 60_000 } = {}) {
  const out = [];
  const main = entries.filter((e) => !e.isSidechain && e.timestamp && (e.type === 'user' || e.type === 'assistant'));
  const toolStart = new Map();
  let lastErrorAt = -Infinity;
  // A tool call whose prompt a person answered (permissionDecision.source "user_...") waited for that
  // answer, and so did every call in flight at the same time. Their gap is a permission wait, not a run.
  const starts = new Map();
  const waits = [];
  for (const e of main) {
    for (const b of Array.isArray(e.message?.content) ? e.message.content : []) {
      if (e.type === 'assistant' && b?.type === 'tool_use') starts.set(b.id, Date.parse(e.timestamp));
      if (e.type === 'user' && b?.type === 'tool_result' && /^user/.test(e.permissionDecision?.source ?? '') && starts.has(b.tool_use_id)) waits.push([starts.get(b.tool_use_id), Date.parse(e.timestamp)]);
    }
  }
  const waited = (from, to) => waits.some(([a, b]) => a < to && from < b && Math.min(b, to) - Math.max(a, from) >= (to - from) / 2);
  main.forEach((e, i) => {
    const at = Date.parse(e.timestamp);
    const content = e.message?.content;
    if (e.type === 'user' && typeof content === 'string' && !content.startsWith('<')) {
      out.push({ at, side, kind: 'prompt', text: firstLine(content) });
    }
    if (e.type === 'user' && Array.isArray(content)) {
      for (const b of content) {
        if (b?.type !== 'tool_result') continue;
        const started = toolStart.get(b.tool_use_id);
        if (started && at - started.at >= longToolMs) {
          const min = Math.round((at - started.at) / 60000);
          if (waited(started.at, at)) out.push({ at: started.at, side, kind: 'permission-wait', text: `${started.name} waited ${min} min for a permission answer: ${started.what}` });
          else out.push({ at: started.at, side, kind: 'long-run', text: `${started.name} ran ${min} min: ${started.what}` });
        }
        if (b.is_error && at - lastErrorAt > 120_000) {
          const msg = typeof b.content === 'string' ? b.content : (b.content ?? []).map((c) => c.text ?? '').join(' ');
          out.push({ at, side, kind: 'tool-error', text: firstLine(msg) });
          lastErrorAt = at;
        }
      }
    }
    if (e.type === 'assistant' && Array.isArray(content)) {
      for (const b of content) {
        if (!b) continue;
        if (b.type === 'tool_use') toolStart.set(b.id, { at, name: b.name, what: firstLine(b.input?.description ?? b.input?.command ?? JSON.stringify(b.input ?? {}), 90) });
        if (b.type === 'text' && CORRECTION.test(b.text)) out.push({ at, side, kind: 'correction', text: sentenceWith(b.text, CORRECTION) });
      }
      const texts = content.filter((b) => b?.type === 'text').map((b) => b.text).join('\n');
      const next = main[i + 1];
      const endsTurn = texts && (!next || (next.type === 'user' && typeof next.message?.content === 'string') || Date.parse(next.timestamp) - at > turnGapMs);
      if (endsTurn) out.push({ at, side, kind: 'turn-done', text: firstLine(texts) });
    }
  });
  return out;
}

export function markerMoments(lines) {
  return lines.map((m) => ({
    at: Date.parse(m.at),
    side: 'obs',
    kind: /^Unnamed|^marker$/.test(m.name) ? 'hand-marker' : 'marker',
    // the marker's id, so a later undo can drop it from moments.json; without a chapter, the logged
    // reason (OBS may well have been recording and only out of reach)
    marker: m.id,
    text: `${m.name}${m.chapter ? '' : m.chapter === null ? ' (OBS chapter unknown)' : ` (logged only, no OBS chapter${m.error ? `: ${m.error}` : ''})`}`,
  }));
}

/** rec.log lines "<iso> <message>": stalls, render lag and starts/stops worth knowing in the edit. */
export function recMoments(text) {
  return text.split('\n').filter(Boolean).flatMap((line) => {
    const [iso, ...rest] = line.split(' ');
    const msg = rest.join(' ');
    if (!/recreated|repointed|render lag|falling behind|recording (started|stopped)|OBS is gone/.test(msg)) return [];
    return [{ at: Date.parse(iso), side: 'obs', kind: 'recording', text: msg.replace(/^(watch|rec|check): /, '') }];
  });
}

/** Where a moment is on disk: the OBS files and casts that cover it, with offsets. */
export function locate(at, footage) {
  return footage
    .filter((f) => at >= f.start && at <= f.start + f.wallMs)
    .map((f) => {
      const off = (at - f.start) / 1000;
      const mm = `${Math.floor(off / 3600)}:${String(Math.floor((off % 3600) / 60)).padStart(2, '0')}:${String(Math.floor(off % 60)).padStart(2, '0')}`;
      return `${f.name} @ ${mm}${f.approx ? ' (approx)' : ''}`;
    });
}

export function sortMoments(moments) {
  return moments.filter((m) => Number.isFinite(m.at)).sort((a, b) => a.at - b.at);
}
