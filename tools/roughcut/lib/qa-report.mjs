// The HTML page of a QA run: one card per flag with a frame, the waivers that were used, and the waivers
// whose beat's source changed since the last gate. Times are timeline times (m:ss.s).

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * result: { meta, flags, waived, waiversChanged }; kept: the flags before they were cleaned, with `.frame`
 * (the thumbnail index); thumbs: Map(frame index -> data URI) or null; now: a Date.
 */
export function renderHtml(result, kept, thumbs, now) {
  const byRule = {};
  for (const f of result.flags) byRule[f.rule] = (byRule[f.rule] ?? 0) + 1;
  const card = (f, i) => {
    const k = kept[i]?.frame;
    const img = thumbs && k !== undefined && thumbs.get(k) ? `<img src="${thumbs.get(k)}" alt="frame at ${esc(f.at)}">` : '';
    return `<article class="${f.severity}">${img}<div><h3><span class="sev">${f.severity}</span> ${esc(f.rule)}</h3><p class="where">${esc(f.where)}</p><p>${esc(f.evidence)}</p></div></article>`;
  };
  const waivedRows = result.waived.map((f) => `<li>${esc(f.where)} ${esc(f.rule)}: ${esc(f.evidence)} <em>(waived: ${esc(f.why)})</em></li>`).join('');
  const changedRows = (result.waiversChanged ?? []).map((w) => `<li>${esc(w.where)}: ${esc(w.allow.join(', '))} <em>(${esc(w.why)})</em>: ${esc(w.reason)}</li>`).join('');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${result.meta.cutHash ? `<meta name="yt-cut-hash" content="${esc(result.meta.cutHash)}">` : ''}
<title>Cut check ${esc(result.meta.cut)}</title>
<style>
:root{--bg:#fafafa;--fg:#1c1e2b;--mut:#6b6f80;--card:#fff;--line:#e2e4ec;--err:#c0262d;--warn:#b86e00;--info:#4a6fa5}
@media (prefers-color-scheme:dark){:root{--bg:#14151f;--fg:#e8e9f0;--mut:#9a9eb2;--card:#1e1e2e;--line:#33354a;--err:#ff6b72;--warn:#f0b050;--info:#7fa6dc}}
body{margin:0;padding:24px 16px;background:var(--bg);color:var(--fg);font:15px/1.45 system-ui,sans-serif;max-width:980px;margin-inline:auto}
h1{font-size:22px;margin:0 0 4px}.sub{color:var(--mut);margin:0 0 20px}
article{display:flex;gap:14px;background:var(--card);border:1px solid var(--line);border-left:4px solid var(--info);border-radius:8px;padding:12px;margin:10px 0}
article.error{border-left-color:var(--err)}article.warn{border-left-color:var(--warn)}
article img{width:240px;max-width:40%;height:auto;border-radius:4px;align-self:flex-start}
h3{margin:0 0 2px;font-size:15px}.sev{text-transform:uppercase;font-size:12px;letter-spacing:.04em;color:var(--mut)}
.error .sev{color:var(--err)}.warn .sev{color:var(--warn)}.where{margin:0 0 4px;color:var(--mut)}
p{margin:0 0 4px}ul{padding-left:20px;color:var(--mut)}.sum span{margin-right:14px}
@media (max-width:560px){article{flex-direction:column}article img{max-width:100%;width:100%}}
</style></head><body>
<h1>Cut check: ${esc(result.meta.cut)}</h1>
<p class="sub">Generated ${esc(now.toISOString().slice(0, 16).replace('T', ' '))} UTC. ${result.meta.beats} beats, ${esc(fmt(result.meta.timelineSec))} long.${result.meta.previewSec ? '' : ' No preview, pixel checks skipped.'}</p>
<p class="sum"><span><b>${result.meta.counts.error}</b> errors</span><span><b>${result.meta.counts.warn}</b> warnings</span><span><b>${result.meta.counts.info}</b> notes</span><span>${result.meta.waived} waived</span></p>
<p class="sub">${Object.entries(byRule).sort().map(([r, n]) => `${esc(r)} ${n}`).join(', ') || 'No flags.'}</p>
${result.flags.map(card).join('\n')}
${changedRows ? `<h2>Waivers to look at again: the beat's source changed since the last gate</h2><ul>${changedRows}</ul>` : ''}
${waivedRows ? `<h2>Waived in the cut list</h2><ul>${waivedRows}</ul>` : ''}
</body></html>
`;
}

const fmt = (sec) => {
  const tenths = Math.round(sec * 10);
  const m = Math.floor(tenths / 600);
  return `${m}:${((tenths - m * 600) / 10).toFixed(1).padStart(4, '0')}`;
};
