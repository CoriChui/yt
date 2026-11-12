// The storyboard timeline page parts: lanes, index list and side panel, drawn from a Timeline (timeline.mjs).
// timelineHtml is pure and returns three strings: css (for the page's <style>), body (goes before <main>) and
// script (a full <script> element, goes before </body>). The lanes are static SVG drawn here, so they show even
// when the page script fails. Everything from the cut list is HTML-escaped in the markup. The page script gets
// the text only as one JSON data block with every `<` written as <, and writes it with textContent.
// Every x on every lane goes through timeToX (timeline-nav.mjs), never a plain seconds-to-pixels scale, so the
// lanes stay in line when a minimum block width makes the lane wider than the page.
import { relative, sep } from 'node:path';
import { fmtTimeline } from '../../roughcut/lib/timeline.mjs';
import { beatAtX, laneLayout, navSource, timeToX } from './timeline-nav.mjs';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
// a relative link with each segment URL-encoded, so # ? % and spaces in a path still load (same as sheet.mjs)
export const hrefTo = (from, to) => relative(from, to).split(sep).map((x) => (x === '..' ? x : encodeURIComponent(x))).join('/');
const num = (v) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : 0);
// JSON for a <script type="application/json"> block: no raw `<` (so no </script> or <!--), no line separators
const jsonForScript = (v) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/[\u2028\u2029]/g, (c) => '\\u' + c.charCodeAt(0).toString(16));


const MEME = '#b0578d';
const UNTAGGED = '#b7bec5';
const LANES = { ruler: 30, scenes: 22, beats: 44, voice: 40, share: 18, decisions: 22 };
const LABELS = { ruler: 'Time', scenes: 'Scenes', beats: 'Beats', voice: 'Voice', share: 'Picture share', decisions: 'Decisions' };

// One place that says how a status looks: outline style and a glyph, so it reads in greyscale.
const STATUS = {
  final: { glyph: 'F', dash: '', width: 2.5, word: 'final' },
  'stand-in': { glyph: 'S', dash: '4 2', width: 2, word: 'stand-in' },
  card: { glyph: 'C', dash: '1 2', width: 2, word: 'card' },
};
function statusMark(status) {
  const s = STATUS[status];
  // the outline itself is drawn by the stylesheet ([data-status] rules), because a stylesheet rule beats a presentation attribute
  return s ? { attr: ` data-status="${status}"`, glyph: s.glyph, word: s.word } : null;
}

// the page's own dark palette (sheet.mjs :root): --bg #111118, --tile #1b1b24, --text #e6e6ef, --dim #8a8aa0, --accent #f5c26b.
// Every text colour here holds 4.5 to 1 against every background it can sit on (timeline-look.test.mjs).
const CSS = `
.tl{font:13px/1.4 -apple-system,"Helvetica Neue",Arial,sans-serif;color:#e6e6ef;margin:0 0 24px;padding:12px 0;border-bottom:1px solid #2c2c3a}
.tl h2{margin:0 0 4px;font-size:20px;color:#e6e6ef}
.tl .tl-sub{margin:0 0 8px;color:#8a8aa0}
.tl .tl-numbers{margin:8px 0;display:flex;flex-wrap:wrap;gap:4px 16px}
.tl .tl-numbers span strong{font-weight:600;color:#f5c26b}
.tl .tl-finds{margin:4px 0 8px;padding-left:18px}
.tl .tl-finds .error{color:#ff8a80}.tl .tl-finds .warn{color:#f0a050}
.tl .tl-approval{margin:0 0 8px;color:#8a8aa0}
.tl .tl-approval strong{color:#e6e6ef;font-weight:600}
.tl .tl-approval-stale{color:#f0a050}
.tl .tl-approval-broken{color:#ff8a80}
.tl .tl-approval-approved{color:#e6e6ef}
.tl .tl-open{margin:4px 0 8px;padding-left:18px;color:#f0a050}
.tl .tl-nodraft{color:#8a8aa0}
.tl code{color:#e6e6ef}
.tl .tl-player{margin:8px 0}
.tl .tl-player video{display:block;max-width:640px;width:100%;background:#000}
.tl .tl-draftline{margin:4px 0;color:#8a8aa0}
.tl .tl-readout{margin:4px 0;font-variant-numeric:tabular-nums}
.tl .tl-lanes{display:flex;align-items:flex-start;margin:8px 0}
.tl .tl-labels{flex:0 0 150px;font-size:11px;color:#8a8aa0}
.tl .tl-lbl{box-sizing:border-box;overflow:hidden;padding:2px 6px 0 0;border-bottom:1px solid #2c2c3a}
.tl .tl-lbl small{display:block;font-size:10px;line-height:1.2}
.tl .tl-scroll{flex:1 1 auto;min-width:0;overflow-x:auto;position:relative}
.tl .tl-lane{display:block;border-bottom:1px solid #2c2c3a}
.tl .tl-empty{font-size:11px;fill:#8a8aa0}
.tl .tl-beat{cursor:pointer;stroke:#111118;stroke-width:1}
.tl .tl-beat[data-status="final"]{stroke:#e6e6ef;stroke-width:2.5}
.tl .tl-beat[data-status="stand-in"]{stroke:#e6e6ef;stroke-width:2;stroke-dasharray:4 2}
.tl .tl-beat[data-status="card"]{stroke:#e6e6ef;stroke-width:2;stroke-dasharray:1 2}
.tl .tl-beat.tl-sel{outline:3px solid #e6e6ef;outline-offset:-4px}
.tl .tl-beat:focus{outline:3px solid #f5c26b;outline-offset:2px}
.tl .tl-panel img{display:block;max-width:100%;max-height:260px;margin:0 0 8px}
.tl .tl-panel img[hidden]{display:none}
.tl .tl-num{font-size:11px;text-anchor:middle;pointer-events:none}
.tl .tl-mark{font-size:11px;text-anchor:end;pointer-events:none}
.tl .tl-peak{stroke:#e6e6ef;stroke-width:1;pointer-events:none}
.tl .tl-scene{stroke:#111118;stroke-width:1}
.tl .tl-scene-name{font-size:11px;fill:#e6e6ef;pointer-events:none}
.tl .tl-tick{stroke:#8a8aa0;stroke-width:1}
.tl .tl-tick-label{font-size:10px;fill:#8a8aa0}
.tl .tl-find{stroke:#111118;stroke-width:1}
.tl .tl-dec{stroke:#b99be0;stroke-width:2}
.tl .tl-dec-label{font-size:10px;fill:#e6e6ef}
.tl .tl-ph{stroke:#ff8a80;stroke-width:2;pointer-events:none}
.tl .tl-legend,.tl .tl-status-legend{display:flex;flex-wrap:wrap;gap:4px 14px;margin:4px 0;font-size:11px;color:#8a8aa0}
.tl .tl-key{display:inline-flex;align-items:center;gap:4px}
.tl .tl-key i{display:inline-block;width:12px;height:12px;border:1px solid #111118;box-shadow:0 0 0 1px #8a8aa0}
.tl .tl-key i.tl-warnkey{background:#d97a2b}
.tl .tl-split{display:flex;align-items:flex-start;gap:16px;margin:12px 0}
.tl .tl-list{flex:1 1 auto;min-width:0;position:relative;max-height:60vh;overflow-y:auto}
.tl .tl-split .tl-index{margin:0}
.tl .tl-index{border-collapse:collapse;width:100%;margin:12px 0;font-size:12px}
.tl .tl-index th,.tl .tl-index td{text-align:left;padding:2px 8px 2px 0;border-bottom:1px solid #2c2c3a;font-weight:normal;color:#e6e6ef}
.tl .tl-index thead th{color:#8a8aa0}
.tl .tl-index .tl-scene-row th{font-weight:600;padding-top:8px;background:#1b1b24;color:#f5c26b}
.tl .tl-row{cursor:pointer}
.tl .tl-row:hover{background:#20202c}
.tl .tl-row:focus{outline:2px solid #f5c26b;outline-offset:-2px}
.tl .tl-row.tl-sel{background:#202036;box-shadow:inset 3px 0 0 #f5c26b}
.tl .tl-sw{display:inline-block;width:10px;height:10px;margin-right:4px;vertical-align:baseline}
.tl .tl-over-flag{color:#f0a050;font-weight:600}
.tl .tl-panel{flex:0 0 360px;box-sizing:border-box;position:sticky;top:8px;max-height:calc(100vh - 16px);overflow-y:auto;border:1px solid #2c2c3a;background:#1b1b24;padding:8px 12px;margin:0}
.tl .tl-panel dl{margin:0;display:grid;grid-template-columns:90px 1fr;gap:2px 8px}
.tl .tl-panel dt{color:#8a8aa0}
.tl .tl-panel dd{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}
.tl .tl-panel [hidden]{display:none}
`;

// WCAG contrast, to pick dark or light text for a block colour
const lum = (hex) => {
  const h = /^#[0-9a-f]{6}$/i.test(hex) ? hex : '#888888';
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
const inkOn = (bg) => (contrast('#0b0b10', bg) >= contrast('#ffffff', bg) ? '#0b0b10' : '#ffffff');
const SCENE_FILLS = ['#2a2a3c', '#363650'];

const colorOf = (config, shows) => {
  if (shows === 'meme') return MEME;
  return config?.look?.sketch?.kinds?.[shows] ?? UNTAGGED;
};
const peakColor = (config, peak) => {
  const sk = config?.look?.sketch ?? {};
  const name = sk.peaks?.[peak] ?? sk.peaks?.default;
  return sk.colors?.[name] ?? '#2f7fd1';
};

function svgLane(lane, width, inner, label) {
  const h = LANES[lane];
  return `<svg class="tl-lane" data-lane="${lane}" role="group" aria-label="${esc(label)}" width="${width}" height="${h}" viewBox="0 0 ${width} ${h}"><title>${esc(label)}</title>${inner}<line class="tl-ph" x1="0" x2="0" y1="0" y2="${h}"/></svg>`;
}
const emptyNote = (lane, text) => `<text class="tl-empty" x="6" y="${Math.round(LANES[lane] / 2) + 4}">${esc(text)}</text>`;

/**
 * timeline: the model from buildTimeline. config: the loaded config (look.sketch, story.thresholds, storyboard.timeline).
 * htmlDir: the folder the page is written to; frame images are linked relative to it.
 * draft: { ok: true, videoHref, beats: [{ start, end, previewStart, previewLen }] } or { ok: false, why } or absent.
 * Returns { css, body, script }.
 */
export function timelineHtml(timeline, { config, draft = null, htmlDir = null } = {}) {
  const beats = timeline.beats ?? [];
  const cfg = config?.storyboard?.timeline ?? {};
  const layout = laneLayout(beats, { pagePx: cfg.lanePx ?? 1100, minBlockPx: cfg.minBlockPx ?? 6 });
  const W = Math.max(1, num(layout.widthPx));
  const X = (t) => num(timeToX(layout, beats, t));
  const warn = config?.look?.sketch?.colors?.warm ?? '#d97a2b';
  const fail = config?.look?.sketch?.colors?.fail ?? '#d0433a';
  const segs = timeline.voice?.segments ?? [];
  const overBy = new Map();
  for (const s of segs) if (s.over > 0) overBy.set(s.n, Math.max(overBy.get(s.n) ?? 0, s.over));

  // ruler: ticks, then finding markers
  const finds = (timeline.findings ?? []).filter((f) => f.beats?.length);
  let ruler = '';
  // a label that would touch the one before it (6 px a character at 10 px) is dropped; its tick stays
  let labelEnd = -Infinity;
  for (const k of timeline.ticks ?? []) {
    const x = X(k.sec);
    const w = String(k.label).length * 6;
    const atEnd = x + 3 + w > W;
    const from = atEnd ? x - 3 - w : x + 3;
    ruler += `<line class="tl-tick" x1="${x}" x2="${x}" y1="14" y2="${LANES.ruler}"/>`;
    if (from < labelEnd + 4 || from < 0) continue;
    labelEnd = from + w;
    ruler += `<text class="tl-tick-label" x="${atEnd ? x - 3 : x + 3}" y="11"${atEnd ? ' text-anchor="end"' : ''}>${esc(k.label)}</text>`;
  }
  // one marker at the start of every beat a finding names; each marker's tooltip lists all of them
  for (const f of finds) {
    const c = f.level === 'error' ? fail : warn;
    const y = LANES.ruler;
    const where = f.beats.length > 1 ? `beats ${f.beats.map((b) => b.n).join(', ')}` : `beat ${f.beats[0].n}`;
    for (const b of f.beats) {
      const x = X(b.start ?? 0);
      ruler += `<path class="tl-find ${esc(f.level)}" d="M${x - 4} ${y} L${x + 4} ${y} L${x} ${y - 9} Z" fill="${esc(c)}"><title>${esc(f.level)} ${esc(f.rule)}: ${esc(f.detail)} (${esc(where)})</title></path>`;
    }
  }
  if (!beats.length) ruler += emptyNote('ruler', 'no beats');
  else if (!finds.length) ruler += emptyNote('ruler', 'no findings').replace('x="6"', `x="${Math.max(6, Math.min(W - 70, 6))}"`).replace(/y="\d+"/, `y="${LANES.ruler - 3}"`);

  // scenes
  let scenes = '';
  (timeline.scenes ?? []).forEach((s, i) => {
    const x = X(s.start);
    const x2 = X(s.end);
    const w = Math.max(1, x2 - x);
    scenes += `<rect class="tl-scene" x="${x}" y="1" width="${num(w)}" height="${LANES.scenes - 2}" fill="${SCENE_FILLS[i % 2]}"><title>${esc(s.scene)}, beats ${s.from} to ${s.to}, ${esc(fmtTimeline(s.start))}</title></rect><text class="tl-scene-name" x="${x + 4}" y="15" data-x0="${x}" data-x1="${x2}" data-w="${Math.ceil(String(s.scene).length * 6.5)}">${esc(s.scene)}</text>`;
  });
  if (!scenes) scenes = emptyNote('scenes', 'no scenes');

  // beats
  let beatLane = '';
  let anyStatus = false;
  beats.forEach((b, i) => {
    const k = layout.blocks[i];
    const mark = statusMark(b.status);
    if (mark) anyStatus = true;
    const label = `beat ${b.n}, ${b.time}, ${num(b.len)} s: ${b.label ?? ''}${b.status ? `, ${b.status}` : ''}`;
    beatLane += `<rect class="tl-beat" data-n="${b.n}" tabindex="0" x="${num(k.x)}" y="2" width="${num(k.w)}" height="${LANES.beats - 4}" fill="${esc(colorOf(config, b.shows))}"${mark ? mark.attr : ''} role="button" aria-label="${esc(label)}"><title>${esc(label)}</title></rect>`;
    const fillHex = colorOf(config, b.shows);
    // the number needs about 6 px a digit and 4 px of air; the text colour is picked for the block colour
    if (k.w >= String(b.n).length * 6 + 4) beatLane += `<text class="tl-num" x="${num(k.x + k.w / 2)}" y="30" fill="${inkOn(fillHex)}">${b.n}</text>`;
    if (mark && k.w >= 12) beatLane += `<text class="tl-mark ${esc(b.status)}" x="${num(k.x + k.w - 3)}" y="${LANES.beats - 6}" fill="${inkOn(fillHex)}">${mark.glyph}</text>`;
    if (b.peak) {
      const cx = num(k.x + k.w / 2);
      beatLane += `<path class="tl-peak" data-peak="${esc(b.peak)}" d="M${cx} 3 L${num(cx + 6)} 9 L${cx} 15 L${num(cx - 6)} 9 Z" fill="${esc(peakColor(config, b.peak))}"><title>peak: ${esc(b.peak)}, beat ${b.n}</title></path>`;
    }
  });
  if (!beats.length) beatLane = emptyNote('beats', 'no beats');

  // voice
  let voice = '';
  for (const s of segs) {
    const x = X(s.start);
    const x2 = X(s.end);
    const w = Math.max(0.5, Math.min(x2 - x, W - x));
    const over = s.over > 0;
    const tip = `line ${s.n}: ${fmtTimeline(s.start)} to ${fmtTimeline(s.rawEnd ?? s.end)}${over ? `, ${num(s.over)} s past its beat${s.clamped ? ' (drawn to the end of the lane)' : ''}` : ''}`;
    voice += `<rect class="tl-voice${over ? ' tl-over' : ''}" data-n="${s.n}" x="${x}" y="6" width="${num(w)}" height="${LANES.voice - 16}" fill="${over ? esc(warn) : '#5b6670'}"><title>${esc(tip)}</title></rect>`;
  }
  if (!segs.length) voice = emptyNote('voice', 'no voice lines');

  // picture share
  let share = '';
  for (const s of timeline.share ?? []) {
    const x = X(s.start);
    const x2 = X(s.start + s.len);
    share += `<rect class="tl-share" x="${x}" y="1" width="${num(Math.max(1, x2 - x))}" height="${LANES.share - 2}" fill="${esc(colorOf(config, s.shows))}"/>`;
  }
  if (!share) share = emptyNote('share', 'no beats');

  // decisions
  // the lane exists only when the scratchpad has a Decisions list (timeline.decisions is null otherwise)
  const decModel = timeline.decisions ?? null;
  let decisions = '';
  for (const tick of decModel?.ticks ?? []) {
    const b = beats.find((q) => q.n === tick.n);
    if (!b) continue;
    const x = X(b.start);
    const ids = tick.ids.join(', ');
    const tip = tick.ids.map((id) => (decModel.texts?.[id] ? `${id}: ${decModel.texts[id]}` : id)).join('; ');
    decisions += `<line class="tl-dec" x1="${x}" x2="${x}" y1="2" y2="9"/><text class="tl-dec-label" x="${x + 3}" y="17">${esc(ids)}<title>${esc(tip)} (beat ${b.n})</title></text>`;
  }
  if (decModel && !decisions) decisions = emptyNote('decisions', 'no decision sits on a beat');

  const lanes = {
    ruler: svgLane('ruler', W, ruler, 'Time ruler with findings'),
    scenes: svgLane('scenes', W, scenes, 'Scenes'),
    beats: svgLane('beats', W, beatLane, 'Beats'),
    voice: svgLane('voice', W, voice, `Voice: ${timeline.voice?.title ?? ''}`),
    share: svgLane('share', W, share, 'Picture share'),
    ...(decModel ? { decisions: svgLane('decisions', W, decisions, 'Decisions') } : {}),
  };
  const labels = Object.keys(LANES).filter((l) => decModel || l !== 'decisions').map((l) => `<div class="tl-lbl" style="height:${LANES[l] + 1}px" title="${esc(l === 'voice' ? timeline.voice?.title : LABELS[l])}">${esc(LABELS[l])}${l === 'voice' ? `<small>${esc(timeline.voice?.title ?? '')}</small>` : ''}</div>`).join('');

  // legend
  const kinds = [...Object.keys(config?.look?.sketch?.kinds ?? {}), 'meme'];
  const key = (color, name, cls = '') => `<span class="tl-key"><i class="${cls}" style="background:${esc(color)}"></i><span>${esc(name)}</span></span>`;
  let legend = `<div class="tl-legend">${kinds.map((k) => key(colorOf(config, k), k)).join('')}${key(UNTAGGED, 'untagged')}${key(warn, 'voice line runs past its beat', 'tl-warnkey')}<span class="tl-key"><span>diamond: a peak</span></span></div>`;
  if (anyStatus) legend += `<div class="tl-status-legend">${Object.entries(STATUS).map(([k, s]) => `<span class="tl-key"><span>${s.glyph}</span><span>${esc(k)}</span></span>`).join('')}</div>`;

  // header and numbers
  const st = config?.story?.thresholds ?? {};
  const n = timeline.numbers ?? {};
  const c = timeline.counts ?? {};
  const counted = (c.final ?? 0) + (c.standin ?? 0) + (c.card ?? 0);
  const pct = (name, v, target) => `<span><strong>${esc(name)}</strong> ${v == null ? 'n/a' : `${esc(v)}%`}${target ? ` (${esc(target)})` : ''}</span>`;
  const at = (v) => (v == null ? 'none' : fmtTimeline(v));
  const peaks = n.peaks ?? [];
  const types = new Set(peaks.map((p) => p.peak)).size;
  const numbers = `<div class="tl-numbers">${[
    pct('artifact', n.artifactPct, st.artifactShareWarn != null ? `at least ${st.artifactShareWarn}%` : ''),
    pct('process', n.processPct),
    pct('explain', n.explainPct),
    pct('card', n.cardPct),
    pct('person', n.personPct),
    `<span><strong>first artifact</strong> ${esc(at(n.firstArtifactSec))}${st.artifactFirstBy != null ? ` (by ${st.artifactFirstBy} s)` : ''}</span>`,
    `<span><strong>goal</strong> ${esc(at(n.goalSec))}${st.goalBy != null ? ` (by ${st.goalBy} s)` : ''}</span>`,
    `<span><strong>peaks</strong> ${peaks.length}, ${types} type${types === 1 ? '' : 's'}${st.minPeaks != null ? ` (at least ${st.minPeaks}, ${st.minPeakTypes ?? 0} types)` : ''}</span>`,
  ].join('')}</div>`;
  const loose = (timeline.findings ?? []).filter((f) => !f.beats?.length);
  const looseHtml = loose.length ? `<ul class="tl-finds">${loose.map((f) => `<li class="${esc(f.level)}">${esc(f.level)} ${esc(f.rule)}: ${esc(f.detail)}</li>`).join('')}</ul>` : '';
  const ap = timeline.approval ?? { state: 'none', line: 'not approved yet' };
  const approvalHtml = `<p class="tl-approval tl-approval-${esc(ap.state)}"><strong>Approval</strong> (as of when this page was made): ${esc(ap.line)}</p>`;
  const head = `<h2>${esc(timeline.title)}</h2><p class="tl-sub">${esc(timeline.totalLabel)}, ${esc(timeline.beatCount)} beats, cut ${esc(timeline.hash8)}${counted ? `, ${c.final ?? 0} final, ${c.standin ?? 0} stand-in, ${c.card ?? 0} card` : ''}</p>${approvalHtml}`;
  const openList = decModel?.open?.length ? `<ul class="tl-open">${decModel.open.map((d) => `<li><strong>${esc(d.id)}</strong> is on no beat and in no cut: ${esc(d.text)}</li>`).join('')}</ul>` : '';

  // player
  // a draft whose parts do not line up with the beats is never played: the page falls back with one line
  const fits = draft?.ok === true && draft.videoHref && Array.isArray(draft.beats) && beats.length > 0 && draft.beats.length === beats.length;
  if (draft?.ok === true && !fits) draft = { ok: false, why: 'the draft does not match this cut, run yt storyboard --draft' };
  const videoOk = fits;
  const player = videoOk
    ? `<div class="tl-player"><video id="tl-video" src="${esc(draft.videoHref)}" controls preload="metadata"></video><p class="tl-draftline">Draft video: matches this cut.${draft.notes?.length ? ` Notes: ${draft.notes.map(esc).join('; ')}.` : ''}</p></div>`
    : `<div class="tl-player"><p class="tl-nodraft">${draft?.ok === false && draft.why ? `No usable draft video: ${esc(draft.why)}. ` : 'No draft video yet. '}Run <code>yt storyboard --draft</code> to make one. The lanes and keys still work.</p></div>`;
  const readout = `<p class="tl-readout"><span id="tl-time">0:00.0</span> <span id="tl-name"></span></p>`;

  // index list, grouped by scene
  const groups = (timeline.scenes ?? []).length
    ? timeline.scenes.map((s) => ({ name: `${s.scene} (beats ${s.from} to ${s.to})`, from: s.from, to: s.to }))
    : [{ name: 'All beats', from: 1, to: Infinity }];
  let rows = '';
  for (const g of groups) {
    const inGroup = beats.filter((b) => b.n >= g.from && b.n <= g.to);
    if (!inGroup.length) continue;
    rows += `<tr class="tl-scene-row"><th colspan="8">${esc(g.name)}</th></tr>`;
    for (const b of inGroup) {
      const mark = statusMark(b.status);
      rows += `<tr class="tl-row" data-n="${b.n}" tabindex="0"><td>${esc(b.time)}</td><td>${b.n}</td><td>${esc(b.label)}</td><td>${num(b.len)} s</td><td><span class="tl-sw" style="background:${esc(colorOf(config, b.shows))}"></span>${esc(b.shows ?? 'untagged')}</td><td>${mark ? esc(mark.word) : ''}</td><td>${esc(b.peak ?? '')}</td><td>${overBy.has(b.n) ? '<span class="tl-over-flag">voice over</span>' : ''}</td></tr>`;
    }
  }
  const index = `<div class="tl-list">\n<table class="tl-index"><thead><tr><th>time</th><th>beat</th><th>label</th><th>length</th><th>shows</th><th>status</th><th>peak</th><th></th></tr></thead><tbody>${rows || '<tr><td colspan="8">no beats</td></tr>'}</tbody></table></div>`;

  // side panel: static frame, filled by the page script with textContent
  const fields = [['label', 'Beat'], ['time', 'Time'], ['scene', 'Scene'], ['voice', 'Voice line'], ['goal', 'Goal'], ['evidence', 'Evidence'], ['note', 'Note'], ['decisions', 'Decisions'], ['shows', 'Shows'], ['peak', 'Peak'], ['status', 'Status'], ['why', 'Why'], ['verify', 'Verify'], ['frame', 'Picture'], ['hash', 'Beat hash']];
  const panel = `<aside class="tl-panel" id="tl-panel" aria-live="polite"><p id="tl-panel-empty">Select a beat to read it in full.</p><img id="tl-f-img" alt="" hidden><dl id="tl-panel-fields" hidden>${fields.map(([id, name]) => `<dt>${name}</dt><dd id="tl-f-${id}"></dd>`).join('')}</dl></aside>`;

  // data block
  const draftBeats = beats.map((b) => ({
    n: b.n, label: b.label, scene: b.scene, start: b.start, end: b.end, time: b.time, len: b.len, shows: b.shows, peak: b.peak,
    goal: b.goal, evidence: b.evidence, note: b.note, voice: b.voice, decisions: b.decisions, decisionTexts: (b.decisions ?? []).map((id) => (decModel?.texts?.[id] ? `${id}: ${decModel.texts[id]}` : id)), hash8: b.hash8,
    status: b.status ?? null, why: b.why ?? null, verify: b.verify ?? null, over: overBy.get(b.n) ?? 0,
    frame: b.frame ? { kind: b.frame.kind ?? null, card: b.frame.card ?? null, note: b.frame.note ?? null, src: b.frame.image && htmlDir ? hrefTo(htmlDir, b.frame.image) : null } : null,
  }));
  const data = { title: timeline.title, totalSec: timeline.totalSec, beats: draftBeats, layout, draft: videoOk ? { videoHref: draft.videoHref, beats: draft.beats } : null };

  const body = `<section class="tl" id="timeline">${head}${numbers}${looseHtml}${openList}${player}${readout}
<div class="tl-lanes"><div class="tl-labels">${labels}</div><div class="tl-scroll" id="tl-scroll">${Object.values(lanes).join('')}</div></div>
${legend}<div class="tl-split">${index}${panel}</div>
<script type="application/json" id="tl-data">${jsonForScript(data)}</script></section>`;

  return { css: CSS, body, script: `<script>${PAGE_JS.replace('/*NAV*/', navSource())}</script>` };
}

// The page script. It reads the data block, writes text with textContent, and uses the nav functions
// from timeline-nav.mjs (pasted in at /*NAV*/). Clicks use beatAtX on the beats lane; every x uses timeToX.
const PAGE_JS = `(function () {
var D = JSON.parse(document.getElementById('tl-data').textContent);
/*NAV*/
var beats = D.beats, layout = D.layout, draft = D.draft, cur = 0;
var video = document.getElementById('tl-video');
var scroll = document.getElementById('tl-scroll');
function fmt(t) {
  var tt = Math.floor(t * 10 + 1e-6), m = Math.floor(tt / 600), s = (tt - m * 600) / 10;
  return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1);
}
function setText(id, v) { var e = document.getElementById(id); if (e) e.textContent = v; }
function movePlayhead(t) {
  var x = timeToX(layout, beats, t), p = document.querySelectorAll('.tl-ph');
  for (var i = 0; i < p.length; i++) { p[i].setAttribute('x1', x); p[i].setAttribute('x2', x); }
  setText('tl-time', fmt(t));
  return x;
}
function fill(i) {
  var b = beats[i];
  document.getElementById('tl-panel-empty').hidden = true;
  document.getElementById('tl-panel-fields').hidden = false;
  setText('tl-f-label', 'beat ' + b.n + ': ' + (b.label || ''));
  setText('tl-f-time', b.time + ', ' + b.len.toFixed(1) + ' s');
  setText('tl-f-scene', b.scene || '');
  setText('tl-f-voice', (b.voice || 'no voice line') + (b.over > 0 ? ' (runs ' + b.over.toFixed(1) + ' s past the beat)' : ''));
  setText('tl-f-goal', b.goal ? 'yes' : 'no');
  setText('tl-f-evidence', b.evidence || '');
  setText('tl-f-note', b.note || '');
  setText('tl-f-decisions', (b.decisionTexts && b.decisionTexts.length) ? b.decisionTexts.join('\\n') : ((b.decisions && b.decisions.length) ? b.decisions.join(', ') : 'none'));
  setText('tl-f-shows', b.shows || 'untagged');
  setText('tl-f-peak', b.peak || 'none');
  setText('tl-f-status', b.status || 'not set');
  setText('tl-f-why', b.why || '');
  setText('tl-f-verify', b.verify || 'not checked');
  setText('tl-f-frame', b.frame ? [b.frame.kind, b.frame.card, b.frame.note].filter(Boolean).join(', ') : '');
  var img = document.getElementById('tl-f-img');
  if (b.frame && b.frame.src) { img.setAttribute('src', b.frame.src); img.setAttribute('alt', 'frame of beat ' + b.n); img.hidden = false; }
  else { img.removeAttribute('src'); img.setAttribute('alt', ''); img.hidden = true; }
  setText('tl-f-hash', b.hash8 || '');
  setText('tl-name', 'beat ' + b.n + ': ' + (b.label || ''));
}
// scene names follow the left edge of the view, so a scrolled lane never leaves a scene unnamed
function placeLabels() {
  var names = document.querySelectorAll('.tl-scene-name'), left = scroll ? scroll.scrollLeft : 0;
  for (var q = 0; q < names.length; q++) {
    var n = names[q];
    n.setAttribute('x', labelX(Number(n.getAttribute('data-x0')), Number(n.getAttribute('data-x1')), Number(n.getAttribute('data-w')), left));
  }
}
function select(i, seekTo, source) {
  if (!beats.length) return;
  cur = i;
  var els = document.querySelectorAll('#timeline [data-n]');
  for (var k = 0; k < els.length; k++) {
    var on = els[k].getAttribute('data-n') === String(beats[i].n) && (els[k].classList.contains('tl-beat') || els[k].classList.contains('tl-row'));
    els[k].classList.toggle('tl-sel', on);
  }
  fill(i);
  // the list follows the selection inside its own box (no page jump)
  var list = document.querySelector('.tl-list'), row = list && list.querySelector('.tl-row.tl-sel');
  if (row) {
    var rr = row.getBoundingClientRect(), lr = list.getBoundingClientRect();
    list.scrollTop = scrollToRow(list.scrollTop, list.clientHeight, rowTopIn(rr.top, lr.top, list.scrollTop), rr.height);
    // the box can still run past the window's bottom: on a user pick move the page, the least that shows the row
    // (never on load or playback, so the page does not jump on its own)
    if (movesPage(source)) row.scrollIntoView({ block: 'nearest' });
  }
  if (seekTo != null) {
    if (video && draft) video.currentTime = timelineToVideo(draft.beats, beats, seekTo);
    var x = movePlayhead(seekTo);
    if (scroll && (x < scroll.scrollLeft || x > scroll.scrollLeft + scroll.clientWidth)) scroll.scrollLeft = Math.max(0, x - 40);
  }
}
function follow() {
  if (!video || !draft) return;
  var t = videoToTimeline(draft.beats, video.currentTime);
  movePlayhead(t);
  var i = beatAt(beats, t);
  if (i !== cur && !video.paused) select(i, null, 'play');
  if (!video.paused) requestAnimationFrame(follow);
}
if (video && draft) {
  video.addEventListener('play', function () { requestAnimationFrame(follow); });
  video.addEventListener('pause', follow);
  video.addEventListener('seeked', follow);
}
scroll.addEventListener('click', function (e) {
  if (!beats.length) return;
  var svg = e.target.closest('svg');
  if (!svg) return;
  var x = e.clientX - svg.getBoundingClientRect().left;
  if (svg.getAttribute('data-lane') === 'beats') {
    var i = beatAtX(layout, x);
    select(i, beats[i].start, 'user');
  } else {
    var t = xToTime(layout, beats, x);
    select(beatAt(beats, t), t, 'user');
  }
});
document.getElementById('timeline').addEventListener('click', function (e) {
  var row = e.target.closest('.tl-row');
  if (!row) return;
  var n = Number(row.getAttribute('data-n'));
  for (var i = 0; i < beats.length; i++) if (beats[i].n === n) { select(i, beats[i].start, 'user'); return; }
});
document.addEventListener('keydown', function (e) {
  if (!beats.length) return;
  var tag = e.target && e.target.tagName;
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    if (tag === 'VIDEO' || tag === 'INPUT') return;
    e.preventDefault();
    var j = stepBeat(cur, e.key === 'ArrowLeft' ? -1 : 1, beats.length);
    select(j, beats[j].start, 'user');
  } else if (e.key === 'Enter' && e.target && e.target.getAttribute && e.target.getAttribute('data-n')) {
    var n = Number(e.target.getAttribute('data-n'));
    for (var i = 0; i < beats.length; i++) if (beats[i].n === n) { select(i, beats[i].start, 'user'); return; }
  } else if (e.key === ' ' && video && draft) {
    if (tag === 'VIDEO' || tag === 'BUTTON' || tag === 'INPUT') return;
    e.preventDefault();
    if (video.paused) video.play(); else video.pause();
  }
});
scroll.addEventListener('scroll', placeLabels);
placeLabels();
if (beats.length) { fill(0); select(0, 0, 'load'); }
})();`;
