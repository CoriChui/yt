// Replays: the frozen states of a build, played again later. For the static kind each freeze is built once into
// <output>/capture/replays/<card>-<side>/ with capture.freeze.build, so later work can't change how an old version
// plays. The copy kind serves the frozen files as they are, and the commit kind names the commit to go back to.
// The index page lists every card in real time order: the owner's line, the time, before and after, and how to see
// the difference. How-to: docs/how-to/capture-a-build.md.
import { createReadStream, existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join, resolve, sep } from 'node:path'

import { readFreeze } from './freeze.mjs'

export const SIDES = ['before', 'after']
export const BUILT = '.yt-built.json'

/** The freezes of every card, in card order: [{ card, side, name, dir, rec }]. A missing freeze.json is left out. */
export function freezesOf(cards, paths) {
  const out = []
  for (const card of cards) {
    for (const side of SIDES) {
      if (!card[side]) continue
      const dir = join(paths.out, card[side])
      const rec = readFreeze(dir)
      if (rec) out.push({ card: card.id, side, name: `${card.id}-${side}`, dir, rec })
    }
  }
  return out
}

/** The build record of a replay, or null when it was never built (or the build broke half way). */
export function readBuilt(dir) {
  try {
    return JSON.parse(readFileSync(join(dir, BUILT), 'utf8'))
  } catch {
    return null
  }
}

/** True when the replay for this freeze is built from the freeze as it is now (a redone freeze needs a new build). */
export const isBuilt = (f, paths) => readBuilt(join(paths.replays, f.name))?.signature === f.rec.signature

const quote = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`

/** The shell line for one build: {src} and {out} replaced by the quoted paths. Write them bare in the setting. */
export const buildLine = (template, src, out) => String(template).replaceAll('{src}', quote(src)).replaceAll('{out}', quote(out))

/** The command a commit freeze is played with: freeze.serve with {commit} as the first repo's HEAD. */
export const serveLine = (template, rec) => (template ? String(template).replaceAll('{commit}', rec.commits?.[0]?.head ?? '{commit}') : null)

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const clock = (iso) => String(iso ?? '').replace('T', ' ').slice(0, 16)

/** Where a side of a card can be seen, as html: a link, a commit to go back to, or why there is none. */
function sideHtml(card, side, { settings, paths }) {
  if (!card[side]) {
    if (side === 'after' && card.state === 'open') return 'not yet (the card is open)'
    return side === 'after' ? 'none (nothing changed)' : 'none (not frozen)'
  }
  const rec = readFreeze(join(paths.out, card[side]))
  if (!rec) return `missing (${esc(card[side])})`
  const name = `${card.id}-${side}`
  const kind = rec.kind ?? settings.freeze.kind
  if (kind === 'static') {
    const built = isBuilt({ name, rec }, paths)
    return built ? `<a href="/${name}/">${name}</a>` : `${name}, not built yet (run yt replay build)`
  }
  if (kind === 'commit') {
    const heads = (rec.commits ?? []).map((c) => `${esc(String(c.head ?? 'no commit').slice(0, 10))}${c.dirty ? ' plus uncommitted changes' : ''}`)
    const cmd = serveLine(settings.freeze.serve, rec)
    return `${heads.length ? `commit ${heads.join(', ')}` : 'no repo'}${cmd ? `, play with <code>${esc(cmd)}</code>` : ''} (<a href="/${name}/">frozen files</a>)`
  }
  return `<a href="/${name}/">${name}</a>`
}

/** The index page: every card in real time order (the order the owner asked). */
export function indexHtml(cards, cx, { title = 'Replays' } = {}) {
  const items = [...cards].sort((a, b) => String(a.promptAt).localeCompare(String(b.promptAt))).map((c) => {
    const lines = [`<li><span class="id">${esc(c.id)}, ${esc(clock(c.promptAt))}</span>`, `<div class="said">${esc(c.words)}</div>`]
    if (c.changed) lines.push(`<div>Changed: ${esc(c.changed)}</div>`)
    lines.push(`<div>Before: ${sideHtml(c, 'before', cx)}</div>`, `<div>After: ${sideHtml(c, 'after', cx)}</div>`)
    lines.push(`<div class="do">To see the difference: ${c.show ? esc(c.show) : 'no note yet (yt card note)'}</div></li>`)
    return lines.join('\n')
  })
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
body{color:#c8c8c8;background:#111;margin:0;padding:24px 16px;font:15px/1.6 ui-monospace,Menlo,monospace}
h1{color:#fff;margin:0 0 8px;font-size:18px;font-weight:400}
p{max-width:900px;margin:0 0 16px}
ol{max-width:900px;padding-left:28px}
li{margin-bottom:22px}
.id{color:#888}
.said{color:#fff;white-space:pre-wrap}
a{color:#ffb347}
code{color:#fff}
.do{color:#8fa}
</style>
</head>
<body>
<h1>${esc(title)}, one per owner request, in the order they were asked</h1>
<p>Open the before link, play it while you talk, then the after. In the video the voice says it is a replay.</p>
${items.length ? `<ol>\n${items.join('\n')}\n</ol>` : '<p>No cards yet.</p>'}
</body>
</html>
`
}

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.ico': 'image/x-icon', '.wasm': 'application/wasm',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.mp3': 'audio/mpeg', '.wav': 'audio/wav',
  '.ogg': 'audio/ogg', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.woff2': 'font/woff2',
  '.woff': 'font/woff', '.ttf': 'font/ttf',
}

/** The folder a replay name is served from: the build for static, the frozen files for copy and commit. */
export function replayBase(name, cx) {
  if (!/^R\d+-(before|after)$/.test(name)) return null
  const kind = readFreeze(join(cx.paths.freezes, name))?.kind ?? cx.settings.freeze.kind
  return kind === 'static' ? join(cx.paths.replays, name) : join(cx.paths.freezes, name, 'files')
}

/** What a request path maps to: { file } or { dir } inside a replay folder, or null. Never outside it. */
export function resolveRequest(urlPath, cx) {
  let p
  try {
    p = decodeURIComponent(urlPath.split('?')[0])
  } catch {
    return null
  }
  const [name, ...rest] = p.replace(/^\/+/, '').split('/')
  const base = replayBase(name, cx)
  if (!base || !existsSync(base)) return null
  const target = resolve(base, ...rest)
  if (target !== base && !target.startsWith(base + sep)) return null
  if (rest.some((r) => r.startsWith('.'))) return null
  let st
  try {
    st = statSync(target)
  } catch {
    return null
  }
  if (st.isDirectory()) {
    const index = join(target, 'index.html')
    const url = p.endsWith('/') ? p : `${p}/`
    return existsSync(index) ? { file: index, url, isDir: true } : { dir: target, url, isDir: true }
  }
  return { file: target }
}

function listing(dir, url) {
  const names = readdirSync(dir, { withFileTypes: true }).filter((e) => !e.name.startsWith('.')).sort((a, b) => a.name.localeCompare(b.name))
  const rows = names.map((e) => `<li><a href="${esc(url + encodeURIComponent(e.name) + (e.isDirectory() ? '/' : ''))}">${esc(e.name)}${e.isDirectory() ? '/' : ''}</a></li>`)
  return `<!doctype html><meta charset="utf-8"><title>${esc(url)}</title><style>body{color:#c8c8c8;background:#111;padding:24px 16px;font:15px/1.6 ui-monospace,Menlo,monospace}a{color:#ffb347}</style><p><a href="/">all replays</a></p><h1 style="font-size:16px;font-weight:400">${esc(url)}</h1><ul>${rows.join('')}</ul>`
}

/** The request handler for yt replay serve. The index is written fresh on each visit, so new cards show up. */
export function replayHandler(cx, { readCards, title }) {
  return (req, res) => {
    const url = req.url ?? '/'
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405).end()
      return
    }
    if (url === '/' || url.startsWith('/?') || url === '/index.html') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
      res.end(req.method === 'HEAD' ? undefined : indexHtml(readCards(cx.paths), cx, { title }))
      return
    }
    const hit = resolveRequest(url, cx)
    if (!hit) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('not found\n')
      return
    }
    if (hit.isDir && !url.split('?')[0].endsWith('/')) {
      res.writeHead(301, { location: encodeURI(hit.url) }).end()
      return
    }
    if (hit.dir) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(listing(hit.dir, hit.url))
      return
    }
    res.writeHead(200, { 'content-type': TYPES[extname(hit.file).toLowerCase()] ?? 'application/octet-stream', 'cache-control': 'no-store' })
    if (req.method === 'HEAD') res.end()
    else createReadStream(hit.file).pipe(res)
  }
}
