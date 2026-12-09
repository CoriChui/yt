// The storyboard sheet, two ways: an HTML page and a PNG contact sheet of the same tiles. A tile is one
// beat: its frame (or a card), the timeline time large, the beat number, label and scene, the voice line
// in full, and what the frame is. Both name the cut's fingerprint, the one the owner's approval records.
// Everything from the cut list is escaped in the HTML; in the PNG, text reaches ffmpeg only through files
// with expansion off, and ffmpeg runs inside the work folder with bare file names, so no character in the
// text or in a path can break a filter. The HTML is the full-fidelity copy: the PNG draws with one font,
// and how well it shapes scripts like Arabic depends on the ffmpeg build.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';

import { expandHome } from '../../core/lib/project.mjs';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const KIND = { footage: 'source frame', focus: 'push-in render', motion: 'graphic', placeholder: 'placeholder', missing: 'missing', 'standin-tile': 'new shot, stand-in tile' };

// a relative link with each segment URL-encoded, so # ? % and spaces in a path still load
const href = (from, to) => relative(from, to).split(sep).map((s) => (s === '..' ? s : encodeURIComponent(s))).join('/');

/**
 * tiles: [{ beat, time, len, label, scene, voice, evidence, kind, image, card, note }]. htmlDir: where the page
 * is written (images are linked relative to it). hash: the cut's fingerprint. timeline: { css, body, script }
 * from timelineHtml, or null for the page as it always was.
 */
export function sheetHtml(tiles, { title, htmlDir, hash = null, timeline = null }) {
  const cards = tiles.map((t) => {
    const picture = t.image
      ? `<img src="${esc(href(htmlDir, t.image))}" alt="beat ${t.beat}">`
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
${timeline ? timeline.css + '\n' : ''}</style>
</head>
<body>
<h1>${esc(title)}</h1>
<p class="sub">${tiles.length} beats.${hash ? ` Cut ${esc(String(hash).slice(0, 8))}.` : ''} Times are timeline times: give notes by them.</p>
${timeline ? timeline.body + '\n' : ''}<main>
${cards.join('\n')}
</main>
${timeline ? timeline.script + '\n' : ''}</body>
</html>
`;
}

// East Asian wide and fullwidth characters (and most emoji) take two columns
const WIDE = /[ᄀ-ᅟ⺀-〾ぁ-㏿㐀-䶿一-鿿ꀀ-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦\u{1F300}-\u{1F64F}\u{1F900}-\u{1F9FF}\u{20000}-\u{3FFFD}]/u;

/** The width of a text in columns: a wide character counts 2. */
export const textWidth = (s) => [...String(s)].reduce((n, c) => n + (WIDE.test(c) ? 2 : 1), 0);

/** The longest start of a text that fits in `max` columns. */
function fit(text, max) {
  let out = '';
  for (const c of text) {
    if (textWidth(out + c) > max) break;
    out += c;
  }
  return out;
}

/** A word wider than `max` in pieces that fit (text with no spaces, like CJK, is one long word). */
function pieces(word, max) {
  const out = [];
  let rest = word;
  while (textWidth(rest) > max) {
    const p = fit(rest, max) || [...rest][0];
    out.push(p);
    rest = rest.slice(p.length);
  }
  return rest ? [...out, rest] : out;
}

/** Splits text into lines at most `max` columns wide, at spaces; a wider word is broken into pieces. */
export function wrapLine(text, max) {
  const lines = [];
  let cur = '';
  for (const word of String(text).split(/\s+/).filter(Boolean).flatMap((w) => pieces(w, max))) {
    if (cur && textWidth(`${cur} ${word}`) > max) {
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
  // a contact sheet of a built cut: the beat number and the time only
  if (t.compact) return [fit(`${t.time}  beat ${t.beat}  ${t.label ?? ''}`.trimEnd(), max)];
  return [
    fit(`${t.time}  beat ${t.beat}  ${t.label ?? ''}`, max),
    ...(voice ? wrapLine(voice, max) : ['(no voice line)']),
    ...(t.note ? wrapLine(t.note, max) : []),
  ];
}

// fonts with wide coverage that ship with macOS, tried after the configured ones
const FALLBACK_FONTS = ['/System/Library/Fonts/Supplemental/Arial Unicode.ttf', '/System/Library/Fonts/Supplemental/Arial.ttf'];

/** The font file the PNG draws with: storyboard.font, then look.slateFont, then a macOS font with wide coverage. Null: ffmpeg's default. */
export function pickFont(config) {
  return [config.storyboard?.font, config.look?.slateFont, ...FALLBACK_FONTS].filter(Boolean).map((f) => expandHome(f)).find((f) => existsSync(f)) ?? null;
}

const even = (n) => Math.ceil(n / 2) * 2;

const ff = (args, cwd) => {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', ...args], { encoding: 'utf8', cwd });
  if (r.status !== 0) throw new Error(`ffmpeg: ${(r.stderr || '').trim().split('\n').pop()}`);
};

/** Throws, naming the tile, unless every tile file is w x h (the tile filter drops frames when the size changes). */
export function checkTiles(files, w, h) {
  for (const f of files) {
    const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', f], { encoding: 'utf8' });
    const [fw, fh] = r.stdout.trim().split(',').map(Number);
    if (fw !== w || fh !== h) throw new Error(`storyboard tile ${f.split(sep).pop()} is ${fw}x${fh}, the others are ${w}x${h}`);
  }
}

/**
 * The PNG contact sheet: tiles of tileWidth in `columns` columns, each with its caption band, under a header
 * line when one is given. font: a font file (pickFont). Every tile has the same even size and pixel format.
 * Returns the layout: { tileW, tileH, top, columns, rows, fontSize, maxChars }.
 */
export function sheetPng(tiles, file, { columns = 3, tileWidth = 640, work, header = null, font = null }) {
  if (!tiles.length) throw new Error('the cut list has no beats');
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work, { recursive: true });
  // ffmpeg runs in work and every file a filter names is a bare name there, so the path never reaches a filter
  const fontArg = font ? `fontfile=font${extname(font)}:` : '';
  if (font) symlinkSync(font, join(work, `font${extname(font)}`));
  const w = even(tileWidth);
  const h = even((w * 9) / 16);
  const size = Math.max(12, Math.round(w / 30));
  const lineH = size + 6;
  const max = Math.floor((w - 20) / (size * 0.56));
  const captions = tiles.map((t) => captionLines(t, max));
  const capH = even(Math.max(...captions.map((c) => c.length)) * lineH + 16);
  const tileH = h + capH;
  const text = (f, x, y, sz, color) => `drawtext=${fontArg}textfile=${f}:expansion=none:fontsize=${sz}:fontcolor=${color}:x=${x}:y=${y}`;
  // one drawtext per line: drawtext draws a newline inside a text file as a missing-glyph box
  const lines = (stem, list, x, y0, sz, color) => list.map((l, k) => {
    const f = `${stem}_${k}.txt`;
    writeFileSync(join(work, f), l);
    return text(f, x, y0 + k * (sz + 6), sz, color);
  }).join(',');
  const tileName = (i) => `tile_${String(i).padStart(4, '0')}.png`;
  tiles.forEach((t, i) => {
    const band = `pad=${w}:${tileH}:0:0:color=0x1b1b24,${lines(`cap_${i}`, captions[i], 10, h + 8, size, 'white')},format=rgb24`;
    if (t.image) {
      ff(['-f', 'image2', '-pattern_type', 'none', '-i', t.image, '-frames:v', '1', '-vf', `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:color=black,${band}`, tileName(i)], work);
    } else {
      const card = wrapLine(t.card ?? t.note ?? '', Math.floor(max * 0.8));
      const top = Math.round(h / 2 - (card.length * (size + 8)) / 2);
      ff(['-f', 'lavfi', '-i', `color=c=${t.kind === 'missing' ? '0x3a1c1c' : '0x2a2a36'}:s=${w}x${h}`, '-frames:v', '1', '-vf', `${lines(`card_${i}`, card, '(w-text_w)/2', top, size + 2, '0xb8b8c8')},${band}`, tileName(i)], work);
    }
  });
  const rows = Math.ceil(tiles.length / columns);
  // the tile filter only writes a full grid, so blank tiles fill the last row
  for (let i = tiles.length; i < rows * columns; i++) ff(['-f', 'lavfi', '-i', `color=c=0x111118:s=${w}x${tileH}`, '-frames:v', '1', '-vf', 'format=rgb24', tileName(i)], work);
  const made = readdirSync(work).filter((f) => f.startsWith('tile_')).sort();
  if (made.length !== rows * columns) throw new Error(`expected ${rows * columns} tiles, made ${made.length}`);
  checkTiles(made.map((f) => join(work, f)), w, tileH);
  const band = header ? even(size + 20) : 0;
  let vf = `tile=${columns}x${rows}:padding=8:margin=8:color=0x111118`;
  if (header) {
    writeFileSync(join(work, 'header.txt'), fit(header, Math.floor((columns * w) / (size * 0.56))));
    vf += `,pad=iw:ih+${band}:0:${band}:color=0x111118,${text('header.txt', 8, Math.round(band / 2), size, '0xf5c26b')}`;
  }
  // -update: one picture, so a % in the sheet's own path is never read as a frame number
  ff(['-framerate', '1', '-i', 'tile_%04d.png', '-vf', vf, '-frames:v', '1', '-update', '1', file], work);
  return { tileW: w, tileH, top: band + 8, columns, rows, fontSize: size, maxChars: max };
}
