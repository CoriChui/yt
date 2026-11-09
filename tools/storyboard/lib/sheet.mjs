// The storyboard sheet, two ways: an HTML page and a PNG contact sheet of the same tiles. A tile is one
// beat: its frame (or a card), the timeline time large, the beat number, label and scene, the voice line
// in full, and what the frame is. Everything from the cut list is escaped in the HTML; in the PNG, text
// reaches ffmpeg only through files with expansion off, so no character can break a filter.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const KIND = { footage: 'source frame', focus: 'push-in render', motion: 'graphic', placeholder: 'placeholder', missing: 'missing' };

/** tiles: [{ beat, time, len, label, scene, voice, evidence, kind, image, card, note }]. htmlDir: where the page is written (images are linked relative to it). */
export function sheetHtml(tiles, { title, htmlDir }) {
  const cards = tiles.map((t) => {
    const picture = t.image
      ? `<img src="${esc(relative(htmlDir, t.image))}" alt="beat ${t.beat}">`
      : `<div class="card ${t.kind}">${esc(t.card ?? t.note ?? '')}</div>`;
    const voice = String(t.voice ?? '').trim() ? esc(t.voice) : '<span class="none">no voice line</span>';
    const foot = [t.evidence, KIND[t.kind] ?? t.kind, t.note].filter(Boolean).map(esc).join(' · ');
    return `<article>
  ${picture}
  <div class="meta"><span class="time">${esc(t.time)}</span><span>beat ${t.beat}</span><span class="label">${esc(t.label)}</span><span class="scene">${esc(t.scene ?? '')}</span><span class="len">${Number(t.len).toFixed(1)} s</span></div>
  <p class="voice">${voice}</p>
  <p class="foot">${foot}</p>
</article>`;
  });
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
  :root { --bg: #111118; --tile: #1b1b24; --text: #e6e6ef; --dim: #8a8aa0; --accent: #f5c26b; }
  body { margin: 0; padding: 16px; background: var(--bg); color: var(--text); font: 15px/1.45 -apple-system, "Helvetica Neue", Arial, sans-serif; }
  h1 { font-size: 18px; margin: 0 0 4px; } .sub { color: var(--dim); margin: 0 0 16px; }
  main { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 16px; }
  article { background: var(--tile); border-radius: 8px; overflow: hidden; }
  img, .card { display: block; width: 100%; aspect-ratio: 16 / 9; object-fit: contain; background: #000; }
  .card { display: flex; align-items: center; justify-content: center; text-align: center; padding: 12px; box-sizing: border-box; color: var(--dim); font-style: italic; }
  .card.missing { color: #ff8a80; }
  .meta { display: flex; flex-wrap: wrap; gap: 4px 10px; align-items: baseline; padding: 10px 12px 0; color: var(--dim); }
  .time { color: var(--accent); font-size: 20px; font-weight: 600; font-variant-numeric: tabular-nums; }
  .label { color: var(--text); font-weight: 600; }
  .voice { margin: 6px 12px; } .none { color: var(--dim); font-style: italic; }
  .foot { margin: 0 12px 12px; color: var(--dim); font-size: 13px; }
</style>
</head>
<body>
<h1>${esc(title)}</h1>
<p class="sub">${tiles.length} beats. Times are timeline times: give notes by them.</p>
<main>
${cards.join('\n')}
</main>
</body>
</html>
`;
}

/** Splits text into lines of at most `max` characters, at spaces (a longer word gets a line of its own). */
export function wrapLine(text, max) {
  const lines = [];
  let cur = '';
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    if (cur && (cur + ' ' + word).length > max) {
      lines.push(cur);
      cur = word;
    } else cur = cur ? `${cur} ${word}` : word;
  }
  if (cur) lines.push(cur);
  return lines;
}

/** The caption under a tile in the PNG: time, beat and label, then the voice line wrapped, then the note. */
export function captionLines(t, max) {
  const voice = String(t.voice ?? '').trim();
  return [
    `${t.time}  beat ${t.beat}  ${t.label ?? ''}`.slice(0, max),
    ...(voice ? wrapLine(voice, max) : ['(no voice line)']),
    ...(t.note ? wrapLine(t.note, max) : []),
  ];
}

const ff = (args) => {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', ...args], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`ffmpeg: ${(r.stderr || '').trim().split('\n').pop()}`);
};

/** The PNG contact sheet: tiles of tileWidth in `columns` columns, each with its caption band. */
export function sheetPng(tiles, file, { columns = 3, tileWidth = 640, work }) {
  if (!tiles.length) throw new Error('the cut list has no beats');
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work, { recursive: true });
  const w = tileWidth;
  const h = Math.round((w * 9) / 16 / 2) * 2;
  const font = Math.max(12, Math.round(w / 30));
  const lineH = font + 6;
  const max = Math.floor(w / (font * 0.56));
  const captions = tiles.map((t) => captionLines(t, max));
  const capH = Math.max(...captions.map((c) => c.length)) * lineH + 16;
  const text = (f, x, y, size, color) => `drawtext=textfile='${f}':expansion=none:fontsize=${size}:fontcolor=${color}:x=${x}:y=${y}`;
  // one drawtext per line: drawtext draws a newline inside a text file as a missing-glyph box
  const lines = (stem, list, x, y0, size, color) => list.map((l, k) => {
    const f = `${stem}_${k}.txt`;
    writeFileSync(f, l);
    return text(f, x, typeof y0 === 'number' ? y0 + k * (size + 6) : `${y0}+${k * (size + 6)}`, size, color);
  }).join(',');
  tiles.forEach((t, i) => {
    const band = `pad=${w}:${h + capH}:0:0:color=0x1b1b24,${lines(join(work, `cap_${i}`), captions[i], 10, h + 8, font, 'white')}`;
    const out = join(work, `tile_${String(i).padStart(4, '0')}.png`);
    if (t.image) {
      ff(['-i', t.image, '-frames:v', '1', '-vf', `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:color=black,${band}`, out]);
    } else {
      const card = wrapLine(t.card ?? t.note ?? '', Math.floor(max * 0.8));
      const top = Math.round(h / 2 - (card.length * (font + 8)) / 2);
      ff(['-f', 'lavfi', '-i', `color=c=${t.kind === 'missing' ? '0x3a1c1c' : '0x2a2a36'}:s=${w}x${h}`, '-frames:v', '1', '-vf', `${lines(join(work, `card_${i}`), card, '(w-text_w)/2', top, font + 2, '0xb8b8c8')},${band}`, out]);
    }
  });
  const rows = Math.ceil(tiles.length / columns);
  // the tile filter only writes a full grid, so blank tiles fill the last row
  for (let i = tiles.length; i < rows * columns; i++) ff(['-f', 'lavfi', '-i', `color=c=0x111118:s=${w}x${h + capH}`, '-frames:v', '1', join(work, `tile_${String(i).padStart(4, '0')}.png`)]);
  const count = readdirSync(work).filter((f) => f.startsWith('tile_')).length;
  if (count !== rows * columns) throw new Error(`expected ${rows * columns} tiles, made ${count}`);
  ff(['-framerate', '1', '-i', join(work, 'tile_%04d.png'), '-vf', `tile=${columns}x${rows}:padding=8:margin=8:color=0x111118`, '-frames:v', '1', file]);
}
