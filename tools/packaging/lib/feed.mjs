// yt packaging feed: the feed scroll test, as it was done by hand on 2026-12-09 (docs/how-to/make-the-thumbnail.md).
// The current top search results for a few queries (yt-dlp --flat-playlist ytsearch, thumbnails from i.ytimg.com), and one
// page that shows them as a phone feed, a desktop search page or the 168x94 suggested column, with one of our versions at
// a random spot. Scroll at normal speed and tap the first video that stops you; the page times it and reveals ours.
// Everything the page needs is inline, so it opens from file:// with no server.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

export const THUMB_URL = 'https://i.ytimg.com/vi/{id}/mqdefault.jpg'
export const PER_QUERY = 20

export const slugOf = (q) => String(q).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'query'

/** One search's entries as feed items: { id, title, channel, views, duration, query, thumb }. */
export function itemsOf(search, query) {
  const entries = Array.isArray(search?.entries) ? search.entries : []
  return entries.filter((e) => e && typeof e.id === 'string' && /^[\w-]{6,}$/.test(e.id) && e.title).map((e) => {
    const thumbs = Array.isArray(e.thumbnails) ? e.thumbnails.filter((t) => typeof t?.url === 'string' && /^https:\/\/i\.ytimg\.com\//.test(t.url)) : []
    return {
      id: e.id, title: String(e.title), channel: String(e.channel ?? e.uploader ?? ''), views: Number.isFinite(e.view_count) ? e.view_count : null,
      duration: Number.isFinite(e.duration) ? e.duration : 0, query: slugOf(query), thumb: thumbs.at(-1)?.url ?? THUMB_URL.replace('{id}', e.id),
    }
  })
}

/** Joins the searches, each video once (its first query wins), in the order they came. */
export function mergeFeeds(lists) {
  const seen = new Set()
  return lists.flat().filter((v) => (seen.has(v.id) ? false : seen.add(v.id)))
}

/** Runs one search with yt-dlp (YT_YTDLP_BIN, else yt-dlp): the parsed JSON. Throws with yt-dlp's words on a failure. */
export function search(query, { n = PER_QUERY, bin = process.env.YT_YTDLP_BIN || 'yt-dlp' } = {}) {
  const r = spawnSync(bin, ['--flat-playlist', '-J', '--no-warnings', `ytsearch${n}:${query}`], { encoding: 'utf8', maxBuffer: 1 << 26 })
  if (r.error) throw new Error(`could not start ${bin}: ${r.error.message}`)
  if (r.status !== 0) throw new Error(`${bin} failed for "${query}": ${(r.stderr || '').trim().split('\n').at(-1)}`)
  return JSON.parse(r.stdout)
}

/**
 * Saves each item's thumbnail as thumbs/<id>.jpg in dir (one already there is kept). from: YT_FEED_THUMBS, a local folder
 * of <id>.jpg files to copy from instead of the network (tests, or a feed fetched before). Returns the ids that failed.
 */
export async function saveThumbs(dir, items, { from = process.env.YT_FEED_THUMBS || null, fetchFn = globalThis.fetch } = {}) {
  const out = path.join(dir, 'thumbs')
  fs.mkdirSync(out, { recursive: true })
  const failed = []
  for (const v of items) {
    const file = path.join(out, `${v.id}.jpg`)
    if (fs.existsSync(file)) continue
    try {
      if (from) fs.copyFileSync(path.join(from, `${v.id}.jpg`), file)
      else {
        const r = await fetchFn(v.thumb)
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()))
      }
    } catch {
      failed.push(v.id)
    }
  }
  return failed
}

const esc = (s) => String(s).replace(/</g, '\\u003c')

/**
 * The page. feed: items with a thumbs/<id>.jpg next to the page; versions: [{ name, src }] with src relative to the page;
 * ours: { title, channel, duration }. The data goes in as JSON in the script, so the page needs no other file but the images.
 */
export function feedPage({ feed, versions, ours }) {
  const data = { feed: feed.map(({ id, title, channel, views, duration }) => ({ id, title, channel, views, duration })), ours: { ...ours, versions } }
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Feed scroll test</title>
<style>
  :root { --bg:#0f0f0f; --fg:#f1f1f1; --mute:#aaa; }
  * { box-sizing:border-box; }
  body { margin:0; background:#222; color:var(--fg); font:14px/1.35 Roboto, "Helvetica Neue", Arial, sans-serif; }
  .bar { position:sticky; top:0; z-index:5; background:#111; border-bottom:1px solid #333; padding:8px 12px; display:flex; gap:10px; flex-wrap:wrap; align-items:center; font-size:13px; }
  .bar button, .bar select { background:#272727; color:var(--fg); border:1px solid #444; border-radius:16px; padding:5px 12px; font:inherit; cursor:pointer; }
  .bar button.on { background:#f1f1f1; color:#0f0f0f; }
  .bar .hint { color:var(--mute); }
  #stage { margin:0 auto; background:var(--bg); min-height:100vh; }
  .phone #stage { width:390px; }
  .phone .card { margin-bottom:18px; }
  .phone .thumb { width:390px; height:219px; }
  .phone .meta { padding:10px 12px 0 12px; display:flex; gap:10px; }
  .search #stage { width:1100px; padding:16px; }
  .search .card { display:flex; gap:16px; margin-bottom:16px; }
  .search .thumb { width:500px; height:281px; border-radius:12px; flex:none; }
  .search .meta { padding-top:2px; display:block; }
  .search .title { font-size:18px; }
  .sidebar #stage { width:402px; padding:12px; }
  .sidebar .card { display:flex; gap:8px; margin-bottom:8px; }
  .sidebar .thumb { width:168px; height:94px; border-radius:8px; flex:none; }
  .sidebar .meta { display:block; }
  .sidebar .title { font-size:14px; -webkit-line-clamp:2; }
  .sidebar .avatar { display:none; }
  .card { position:relative; cursor:pointer; }
  .thumbwrap { position:relative; flex:none; }
  .thumb { display:block; object-fit:cover; background:#333; }
  .dur { position:absolute; right:6px; bottom:6px; background:rgba(0,0,0,.8); color:#fff; font-size:12px; font-weight:500; padding:1px 4px; border-radius:4px; }
  .avatar { width:36px; height:36px; border-radius:50%; background:#555; flex:none; }
  .title { font-weight:500; font-size:15px; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; }
  .sub { color:var(--mute); font-size:12px; margin-top:3px; }
  .card.mine.reveal { outline:3px solid #22d3ee; outline-offset:2px; }
  #result { position:fixed; right:12px; bottom:12px; background:#111; border:1px solid #444; border-radius:10px; padding:10px 14px; max-width:320px; font-size:13px; display:none; z-index:6; }
</style>
</head>
<body class="phone">
<div class="bar">
  <span>Layout:</span>
  <button data-l="phone" class="on">Phone feed</button>
  <button data-l="search">Desktop search</button>
  <button data-l="sidebar">Suggested (168x94)</button>
  <span>Ours:</span>
  <select id="ver"></select>
  <button id="shuffle">New shuffle</button>
  <button id="reveal">Reveal ours</button>
  <span class="hint">Scroll at normal speed. Tap the first video that stops you.</span>
</div>
<div id="stage"></div>
<div id="result"></div>
<script>
const DATA = ${esc(JSON.stringify(data))};
const OURS = DATA.ours;
const sel = document.getElementById('ver');
for (const v of OURS.versions) { const o = document.createElement('option'); o.textContent = v.name; o.value = v.src; sel.appendChild(o); }
const fmtViews = v => v == null ? '' : v >= 1e6 ? (v/1e6).toFixed(1).replace('.0','') + 'M views' : v >= 1e3 ? Math.round(v/1e3) + 'K views' : v + ' views';
const fmtDur = s => { s = Math.round(s); const h = Math.floor(s/3600), m = Math.floor(s%3600/60), x = String(s%60).padStart(2,'0'); return h ? h + ':' + String(m).padStart(2,'0') + ':' + x : m + ':' + x; };
let t0 = 0;
function card(v, mine) {
  const d = document.createElement('div'); d.className = 'card' + (mine ? ' mine' : '');
  d.innerHTML = '<div class="thumbwrap"><img class="thumb" loading="lazy"><span class="dur"></span></div><div class="meta"><div class="avatar"></div><div><div class="title"></div><div class="sub"></div></div></div>';
  d.querySelector('img').src = v.src;
  d.querySelector('.dur').textContent = fmtDur(v.duration || 0);
  d.querySelector('.title').textContent = v.title;
  d.querySelector('.sub').textContent = (v.channel || '') + ' \\u00b7 ' + (typeof v.views === 'number' ? fmtViews(v.views) : (v.views || ''));
  d.onclick = () => pick(mine, v);
  return d;
}
function build() {
  const stage = document.getElementById('stage'); stage.innerHTML = '';
  const others = DATA.feed.map(v => ({ ...v, src: 'thumbs/' + v.id + '.jpg' })).sort(() => Math.random() - .5).slice(0, 30);
  const at = Math.min(others.length, 4 + Math.floor(Math.random() * 14));
  const mine = card({ ...OURS, views: OURS.views || 'New', src: sel.value }, true);
  others.forEach((v, i) => { if (i === at) stage.appendChild(mine); stage.appendChild(card(v, false)); });
  if (!stage.contains(mine)) stage.appendChild(mine);
  document.getElementById('result').style.display = 'none';
  window.scrollTo(0, 0); t0 = performance.now();
}
function pick(mine, v) {
  const r = document.getElementById('result'); r.style.display = 'block';
  const s = ((performance.now() - t0) / 1000).toFixed(1);
  const name = sel.options[sel.selectedIndex].textContent;
  r.textContent = mine ? 'You stopped on ours (' + name + ') after ' + s + ' s.' : 'You stopped on "' + v.title + '" after ' + s + ' s. Ours was ' + name + '.';
  document.querySelector('.card.mine').classList.add('reveal');
}
document.querySelectorAll('[data-l]').forEach(b => b.onclick = () => {
  document.querySelectorAll('[data-l]').forEach(x => x.classList.toggle('on', x === b));
  document.body.className = b.dataset.l; build();
});
document.getElementById('shuffle').onclick = build;
document.getElementById('reveal').onclick = () => document.querySelector('.card.mine').classList.toggle('reveal');
sel.onchange = build;
build();
</script>
</body>
</html>
`
}
