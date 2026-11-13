// yt cut review [cut.json] [--port N]        phone review notes on a local page
// yt cut review --notes [--clear]             print the saved notes as one numbered batch (--clear moves them aside)
//
// Starts a small web server on this machine and prints a link. Open it on a phone on the same network: the cut's preview video,
// then one tile per beat. Tap a tile (or "Note at this frame" under the video), type a note, save. Each note is a timeline time
// plus the text, written to <output>/review-notes.json; yt cut review --notes reads them as one numbered batch for the editor.
//
// Local only: no hosted service, nothing leaves the network. The link carries a random token (new each run), the server takes
// notes only through it, and it stops after review.idleMinutes with no request. It refuses to start while OBS records (it cuts
// a still of every beat with ffmpeg) and when the preview is not this cut (same checks as the options page, lib/stamp.mjs).
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

import { isRecording } from '../../hooks/lib/context.mjs';
import { readCut } from './lib/cut.mjs';
import { ffmpeg } from './lib/ffpool.mjs';
import { addNote, archiveNotes, batchText, notesFile, readNotes } from './lib/review-notes.mjs';
import { PREVIEW_CLOCK, checkStamp, cutStampOf } from './lib/stamp.mjs';
import { fmtTimeline, previewSpans, timelineStarts } from './lib/timeline.mjs';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** The beats with their timeline place (tlStart, len) and their place in the preview video (pStart). */
export function reviewBeats(raw, cut) {
  const starts = timelineStarts(cut);
  const spans = previewSpans(cut);
  return cut.beats.map((b, i) => ({ n: i + 1, label: b.label ?? '', voice: String(raw.beats[i]?.voice ?? '').trim(), tlStart: starts[i].start, len: starts[i].end - starts[i].start, pStart: spans[i].start, pLen: spans[i].len }));
}

/** The preview time (seconds) as a timeline time, or null before the first beat. */
export function previewToTimeline(beats, t) {
  let hit = null;
  for (const b of beats) if (t >= b.pStart - 1e-6) hit = b;
  if (!hit) return null;
  return { at: Number((hit.tlStart + Math.min(Math.max(0, t - hit.pStart), hit.len)).toFixed(3)), beat: hit.n };
}

/** The page. Works at phone width: one column, 16 px gutters, tap targets of 48 px, 16 px text in inputs (no zoom on focus). */
export function reviewPage({ title, beats, notes, total, hasVideo }) {
  const data = JSON.stringify({ beats: beats.map(({ n, tlStart, len, pStart }) => ({ n, tlStart, len, pStart })), total }).replace(/</g, '\\u003c');
  const tiles = beats.map((b) => `<button class="tile" type="button" data-beat="${b.n}" data-at="${b.tlStart}"><img src="beat/${b.n}.jpg" alt="" loading="lazy" width="160" height="90"><span class="tx"><b>${b.n} · ${esc(fmtTimeline(b.tlStart))}</b><span>${esc(b.label)}</span>${b.voice ? `<i>${esc(b.voice)}</i>` : ''}</span></button>`).join('\n');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
<style>
:root{color-scheme:light dark;--bg:#f4f5f7;--card:#fff;--ink:#16181d;--mute:#5d6470;--line:#d8dce2;--accent:#2f6fdb;--ok:#2a8a4a}
@media (prefers-color-scheme:dark){:root{--bg:#14161a;--card:#1d2026;--ink:#eceef2;--mute:#9aa2ae;--line:#30343c;--accent:#6d9bf0;--ok:#5fc47f}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.45 system-ui,-apple-system,sans-serif;padding:0 16px calc(24px + env(safe-area-inset-bottom))}
main{max-width:720px;margin:0 auto;display:grid;gap:16px;padding-top:16px}
h1{font-size:22px;line-height:1.2;margin:0}h2{font-size:16px;margin:0}p{margin:0;color:var(--mute)}
video{width:100%;aspect-ratio:16/9;background:#000;border-radius:8px;display:block}
button{font:inherit;color:inherit;min-height:48px}
.pin,.save{background:var(--accent);color:#fff;border:0;border-radius:8px;padding:0 16px;font-weight:600}
.ghost{background:none;border:1px solid var(--line);border-radius:8px;padding:0 16px}
.tile{display:flex;gap:12px;align-items:center;text-align:left;width:100%;background:var(--card);border:1px solid var(--line);border-radius:10px;padding:8px;margin:0 0 8px}
.tile img{width:96px;height:54px;object-fit:cover;border-radius:4px;background:#000;flex:none}
.tx{display:grid;gap:2px;min-width:0}.tx b{font-size:14px}.tx i{font-size:13px;color:var(--mute);font-style:normal;overflow:hidden;text-overflow:ellipsis;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.notes{display:grid;gap:8px;padding:0;margin:0;list-style:none}.notes li{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:10px 12px}.notes b{color:var(--ok)}
#sheet{position:fixed;left:0;right:0;bottom:0;background:var(--card);border-top:1px solid var(--line);padding:16px 16px calc(16px + env(safe-area-inset-bottom));display:none;gap:10px;box-shadow:0 -8px 24px rgba(0,0,0,.18)}
#sheet.on{display:grid}#sheet .row{display:flex;gap:10px}#sheet .row>*{flex:1}
input,textarea{font:16px/1.4 inherit;font-family:inherit;width:100%;border:1px solid var(--line);border-radius:8px;padding:10px;background:var(--bg);color:var(--ink)}
textarea{min-height:96px;resize:vertical}#msg{min-height:20px;font-size:14px;color:var(--mute)}#msg.err{color:#d0433a}
@media (min-width:720px){.tile img{width:160px;height:90px}}
</style></head><body><main>
<header><h1>${esc(title)}</h1><p>Tap a beat or pin the frame you are watching, then type the note. Times are timeline times.</p></header>
${hasVideo ? '<video id="v" controls playsinline preload="metadata" src="preview.mp4"></video><button class="pin" id="pin" type="button">Note at this frame</button>' : '<p>No preview video yet: run yt build. The beat tiles still work.</p>'}
<section aria-label="Beats"><h2>Beats</h2>
${tiles}</section>
<section aria-label="Saved notes"><h2>Notes (<span id="count">${notes.length}</span>)</h2><ol class="notes" id="notes">${notes.map((n) => `<li><b>${n.n}. ${esc(fmtTimeline(n.at))}</b> ${esc(n.text)}</li>`).join('')}</ol></section>
</main>
<form id="sheet" autocomplete="off"><h2 id="stitle">Note</h2>
<input id="at" inputmode="decimal" aria-label="Timeline time" placeholder="m:ss.s">
<textarea id="text" aria-label="Note" placeholder="What should change here?"></textarea>
<div id="msg" role="status"></div>
<div class="row"><button class="ghost" type="button" id="cancel">Cancel</button><button class="save" type="submit">Save note</button></div></form>
<script>
(function(){
var D=${data},sheet=document.getElementById('sheet'),at=document.getElementById('at'),text=document.getElementById('text'),msg=document.getElementById('msg'),beat=null;
function fmt(s){var t=Math.round(s*10),m=Math.floor(t/600);return m+':'+((t-m*600)/10).toFixed(1).padStart(4,'0')}
function open(a,b){beat=b;at.value=fmt(a);document.getElementById('stitle').textContent='Note at '+fmt(a)+(b?' (beat '+b+')':'');msg.textContent='';msg.className='';sheet.classList.add('on');text.focus()}
function toTimeline(t){var h=null;D.beats.forEach(function(b){if(t>=b.pStart-1e-6)h=b});return h?{at:h.tlStart+Math.min(Math.max(0,t-h.pStart),h.len),beat:h.n}:{at:0,beat:null}}
document.querySelectorAll('.tile').forEach(function(t){t.addEventListener('click',function(){open(Number(t.dataset.at),Number(t.dataset.beat))})});
var v=document.getElementById('v'),pin=document.getElementById('pin');
if(pin)pin.addEventListener('click',function(){var m=toTimeline(v.currentTime);open(m.at,m.beat)});
document.getElementById('cancel').addEventListener('click',function(){sheet.classList.remove('on')});
sheet.addEventListener('submit',function(e){e.preventDefault();msg.className='';msg.textContent='Saving...';
 fetch('notes',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({at:at.value,text:text.value,beat:beat})})
 .then(function(r){return r.json().then(function(j){return{ok:r.ok,j:j}})})
 .then(function(x){if(!x.ok){msg.className='err';msg.textContent=x.j.error||'not saved';return}
  var ol=document.getElementById('notes');ol.innerHTML='';x.j.notes.forEach(function(n){var li=document.createElement('li'),b=document.createElement('b');b.textContent=n.n+'. '+fmt(n.at);li.appendChild(b);li.appendChild(document.createTextNode(' '+n.text));ol.appendChild(li)});
  document.getElementById('count').textContent=x.j.notes.length;text.value='';sheet.classList.remove('on')})
 .catch(function(){msg.className='err';msg.textContent='Could not reach the computer. Your text is still here, try again.'})});
})();
</script></body></html>
`;
}

/** The cut's preview video that carries this cut's stamp, or null when there is none. Throws the reason when one exists but is stale. */
export function findPreview({ root, config, file, raw }) {
  const base = path.join(config.paths.output, 'preview', path.basename(file, '.json'));
  const stamp = cutStampOf({ raw, file, root });
  const found = [`${base}-focus.mp4`, `${base}.mp4`].filter((f) => fs.existsSync(f));
  for (const f of found) if (!checkStamp(f, stamp, { fix: 'yt build', what: 'the preview', clock: PREVIEW_CLOCK })) return f;
  if (found.length) throw new Error(checkStamp(found[0], stamp, { fix: 'yt build', what: 'the preview', clock: PREVIEW_CLOCK }));
  return null;
}

/** The address a phone on the same network can use, or localhost when there is none. */
export function lanAddress(nets = os.networkInterfaces()) {
  for (const list of Object.values(nets)) for (const n of list ?? []) if (n.family === 'IPv4' && !n.internal) return n.address;
  return 'localhost';
}

const send = (res, code, type, body, extra = {}) => {
  res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...extra });
  res.end(body);
};

/** Sends a file, answering byte-range requests (a video element seeks with them). */
export function serveFile(req, res, file, type) {
  const size = fs.statSync(file).size;
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
  if (!m) {
    res.writeHead(200, { 'content-type': type, 'content-length': size, 'accept-ranges': 'bytes' });
    return fs.createReadStream(file).pipe(res);
  }
  const start = m[1] === '' ? Math.max(0, size - Number(m[2])) : Number(m[1]);
  const end = m[1] === '' || m[2] === '' ? size - 1 : Math.min(size - 1, Number(m[2]));
  if (!(start <= end) || start >= size) return send(res, 416, 'text/plain', 'range not satisfiable', { 'content-range': `bytes */${size}` });
  res.writeHead(206, { 'content-type': type, 'content-length': end - start + 1, 'content-range': `bytes ${start}-${end}/${size}`, 'accept-ranges': 'bytes' });
  return fs.createReadStream(file, { start, end }).pipe(res);
}

/** A still of each beat, from the middle of its stretch of the preview. Cached by the preview's size and time. */
async function stills(previewFile, beats, dir) {
  fs.mkdirSync(dir, { recursive: true });
  const st = fs.statSync(previewFile);
  const key = crypto.createHash('sha1').update(`${previewFile}|${st.size}|${st.mtimeMs}`).digest('hex').slice(0, 10);
  const queue = [...beats];
  const files = new Map();
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let b = queue.shift(); b; b = queue.shift()) {
      const f = path.join(dir, `beat-${key}-${b.n}.jpg`);
      if (!fs.existsSync(f)) await ffmpeg(['-v', 'error', '-y', '-ss', (b.pStart + b.pLen / 2).toFixed(3), '-i', previewFile, '-frames:v', '1', '-vf', 'scale=320:-2', '-q:v', '6', f]);
      if (fs.existsSync(f)) files.set(b.n, f);
    }
  }));
  return files;
}

/**
 * Starts the review server. Resolves { url, port, token, close, notesFile }. opts: port (0 = any), host, idleMinutes, log, previewFile
 * (tests give one; a run finds the cut's preview and checks its stamp), skipStills.
 */
export async function startReview(ctx, opts = {}) {
  const { root, config, file, raw } = ctx;
  const cfg = { host: '0.0.0.0', port: 0, idleMinutes: 60, ...(config.review ?? {}), ...Object.fromEntries(Object.entries(opts).filter(([, v]) => v !== undefined)) };
  const cut = readCut(raw, { config });
  const beats = reviewBeats(raw, cut);
  const total = beats.length ? beats[beats.length - 1].tlStart + beats[beats.length - 1].len : 0;
  const previewFile = cfg.previewFile ?? findPreview(ctx);
  const files = previewFile && !cfg.skipStills ? await stills(previewFile, beats, path.join(config.paths.output, 'review')) : new Map();
  const nfile = notesFile(config);
  const token = crypto.randomBytes(16).toString('hex');
  const title = cut.name ?? 'Review';
  let idle;
  const server = http.createServer((req, res) => {
    clearTimeout(idle);
    idle = setTimeout(() => server.close(), cfg.idleMinutes * 60000).unref();
    const url = new URL(req.url, 'http://x');
    const prefix = `/${token}/`;
    if (!url.pathname.startsWith(prefix) && url.pathname !== `/${token}`) return send(res, 404, 'text/plain', 'not found');
    const rest = url.pathname.slice(prefix.length);
    if (req.method === 'GET' && rest === '') return send(res, 200, 'text/html; charset=utf-8', reviewPage({ title, beats, notes: readNotes(nfile), total, hasVideo: !!previewFile }));
    if (req.method === 'GET' && rest === 'notes') return send(res, 200, 'application/json', JSON.stringify({ notes: readNotes(nfile) }));
    if (req.method === 'GET' && rest === 'preview.mp4' && previewFile) return serveFile(req, res, previewFile, 'video/mp4');
    const m = /^beat\/(\d+)\.jpg$/.exec(rest);
    if (req.method === 'GET' && m && files.has(Number(m[1]))) return serveFile(req, res, files.get(Number(m[1])), 'image/jpeg');
    if (req.method === 'POST' && rest === 'notes') {
      let body = '';
      req.on('data', (c) => {
        body += c;
        if (body.length > 16384) req.destroy();
      });
      req.on('end', () => {
        try {
          const notes = addNote(nfile, JSON.parse(body), { total });
          send(res, 200, 'application/json', JSON.stringify({ notes }));
        } catch (e) {
          send(res, 400, 'application/json', JSON.stringify({ error: e.message }));
        }
      });
      return undefined;
    }
    return send(res, 404, 'text/plain', 'not found');
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(cfg.port, cfg.host, resolve);
  });
  idle = setTimeout(() => server.close(), cfg.idleMinutes * 60000).unref();
  const port = server.address().port;
  const host = cfg.host === '0.0.0.0' ? lanAddress() : cfg.host;
  return { url: `http://${host}:${port}/${token}/`, port, token, notesFile: nfile, close: () => new Promise((r) => { clearTimeout(idle); server.close(() => r()); server.closeAllConnections?.(); }) };
}

/** The command. args: the words after `review`. Returns false when it refused or failed. */
export async function runReview(ctx, args = []) {
  const nfile = notesFile(ctx.config);
  if (args.includes('--notes')) {
    const notes = readNotes(nfile);
    if (!notes.length) console.log('yt cut review: no notes saved yet');
    else console.log(batchText(notes));
    if (args.includes('--clear') && notes.length) console.log(`yt cut review: moved the notes to ${archiveNotes(nfile)}`);
    return true;
  }
  if (isRecording(ctx.config, ctx.root)) {
    console.error('yt cut review: OBS is recording; this cuts pictures with ffmpeg and would make the recording stutter. Run it after yt rec stop.');
    return false;
  }
  const pi = args.indexOf('--port');
  try {
    const r = await startReview(ctx, { port: pi >= 0 ? Number(args[pi + 1]) : undefined });
    console.log(`yt cut review: open this on a phone on the same network (Ctrl-C stops it)\n  ${r.url}\n  notes are saved to ${r.notesFile}; read them with yt cut review --notes`);
    await new Promise((resolve) => process.once('SIGINT', resolve));
    await r.close();
    return true;
  } catch (e) {
    console.error(`yt cut review: ${e.message}`);
    return false;
  }
}
