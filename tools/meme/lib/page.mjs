// The meme review page, <output>/memes/index.html: each meme in context (a short clip of the meme preview),
// its runner-ups, and a strike box and swap choice. The page needs no server. "Copy edits" builds the text
// that yt meme edit takes ("strike 2, 5; swap 3 to 1").
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { toPreviewTime } from '../../audio/lib/sfx.mjs'
import { readCut } from '../../roughcut/lib/cut.mjs'
import { PREVIEW_CLOCK, checkStamp, cutStampOf } from '../../roughcut/lib/stamp.mjs'
import { fmtTimeline, previewSpans, timelineStarts } from '../../roughcut/lib/timeline.mjs'

export const CLIP_PAD_SEC = 2

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const web = (u) => (/^https?:\/\//i.test(String(u ?? '')) ? String(u) : null)
const nn = (n) => String(n).padStart(2, '0')

/** The YouTube video id in a link, or null. */
export function youtubeId(url) {
  const m = /^https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:[^#]*&)?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{11})(?![\w-])/i.exec(String(url ?? ''))
  return m ? m[1] : null
}

// The builder the page's script uses, kept as plain text so a test can run the same code.
export const EDIT_TEXT_SRC = `// editText start
function editText(strikes, swaps) {
  const gone = strikes.slice().sort((a, b) => a - b)
  const parts = []
  if (gone.length) parts.push('strike ' + gone.join(', '))
  swaps.filter((w) => !gone.includes(w.n)).sort((a, b) => a.n - b.n).forEach((w) => parts.push('swap ' + w.n + ' to ' + w.pick))
  return parts.join('; ')
}
// editText end`

const CSS = `:root{color-scheme:light dark;--paper:#eef1f4;--sheet:#fff;--ink:#14181d;--graphite:#566170;--rule:#cdd3da;--accent:#0b6bcb}
@media (prefers-color-scheme:dark){:root{--paper:#14181d;--sheet:#1c2229;--ink:#e8ecf0;--graphite:#9aa6b4;--rule:#323b45;--accent:#6cb2ff}}
body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.5 system-ui,sans-serif}
main{max-width:980px;margin:0 auto;padding:24px 16px 80px;display:grid;gap:20px}
h1{font:700 clamp(24px,4vw,34px)/1.1 system-ui,sans-serif;margin:0}
.eyebrow,.mono{font:600 12px/1.3 ui-monospace,Menlo,monospace}
.eyebrow{letter-spacing:.12em;text-transform:uppercase;color:var(--graphite)}
.meme{background:var(--sheet);border:1px solid var(--rule);border-radius:8px;padding:16px;display:grid;gap:12px}
.meme.struck{opacity:.45}
.head{display:flex;flex-wrap:wrap;gap:6px 14px;align-items:baseline}.head h2{font:700 20px/1.2 system-ui,sans-serif;margin:0}
.meta{color:var(--graphite);font-size:14px}
video{width:100%;max-width:640px;border-radius:6px;background:#000}
.runners{display:flex;flex-wrap:wrap;gap:12px}
.runner{display:grid;gap:4px;width:200px;font-size:13px}.runner img{width:200px;height:112px;object-fit:cover;border-radius:4px;background:var(--rule)}.runner audio{width:200px}
.controls{display:flex;flex-wrap:wrap;gap:14px;align-items:center}
select,button,textarea{font:16px system-ui,sans-serif;min-height:44px;border:1px solid var(--rule);border-radius:6px;background:var(--sheet);color:var(--ink);padding:0 10px}
button{font-weight:600;border-color:var(--ink);cursor:pointer}textarea{width:100%;box-sizing:border-box;min-height:64px;padding:8px}
a{color:var(--accent)}
.dropped{color:var(--graphite)}.dropped ul{margin:4px 0 0;padding-left:20px}
.bar{position:sticky;bottom:0;background:var(--paper);border-top:1px solid var(--rule);padding:12px 0;display:grid;gap:8px}`

function runnerUps(m) {
  const items = (m.candidates ?? []).map((c, i) => ({ c, i })).filter(({ i }) => i !== m.pick)
  if (!items.length) return ''
  const cells = items.map(({ c, i }) => {
    const url = web(c.url)
    const id = m.kind === 'clip' ? youtubeId(c.url) : null
    const media = m.kind === 'sound'
      ? (url ? `<audio controls preload="none" src="${esc(url)}"></audio>` : '')
      : (id ? `<img loading="lazy" alt="" src="https://i.ytimg.com/vi/${esc(id)}/hqdefault.jpg">` : '')
    const title = url ? `<a href="${esc(url)}">${esc(c.title ?? url)}</a>` : esc(c.title ?? '')
    return `<div class="runner">${media}<div>${i}: ${title}</div><div class="meta">${esc(c.source ?? '')}${c.durSec != null ? ` ${esc(Number(c.durSec).toFixed(1))} s` : ''}</div></div>`
  })
  return `<div><div class="eyebrow">Runner-ups</div><div class="runners">${cells.join('')}</div></div>`
}

function row(m, { map, clips, beats }) {
  const b = beats?.[m.after - 1]
  const at = map?.[m.n]
  const src = web(m.candidates?.[m.pick]?.url)
  const options = (m.candidates ?? []).map((c, i) => `<option value="${i}"${i === m.pick ? ' selected' : ''}>${i === m.pick ? `${i} (now)` : i}: ${esc(c.title ?? '')}</option>`).join('')
  const clip = clips?.[m.n]
  return `<section class="meme" data-n="${m.n}">
<div class="head"><h2>${m.n}. ${esc(m.name)}</h2><span class="mono">${at == null ? 'not in the meme cut' : esc(fmtTimeline(at))}</span><span class="meta">${esc(m.kind)}, after beat ${m.after}${b ? ` "${esc(b.label)}"` : ''}</span></div>
<div>${esc(m.why ?? '')}${src ? ` <a href="${esc(src)}">source</a>` : ''}</div>
${clip ? `<video controls preload="metadata" src="${esc(clip)}"></video>` : '<div class="meta">No clip: the meme is not in the preview yet.</div>'}
${runnerUps(m)}
<div class="controls"><label><input type="checkbox" class="strike" data-n="${m.n}"> Strike</label><label>Swap to <select class="swap" data-n="${m.n}" data-pick="${m.pick}">${options}</select></label></div>
</section>`
}

/**
 * pageHtml(proposal, map, { clips, beats }) -> the page as a string.
 * map: meme number -> meme-cut time in seconds (insertMemes). clips: meme number -> clip path, relative to the page.
 * beats: memeBeats of the current cut (for labels). Struck memes are left out; dropped ones are listed at the end.
 */
export function pageHtml(proposal, map, { clips = {}, beats = [] } = {}) {
  const memes = (proposal.memes ?? []).filter((m) => !m.struck)
  const live = memes.filter((m) => !m.dropped)
  const gone = memes.filter((m) => m.dropped)
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Meme review</title>
<style>${CSS}</style></head><body><main>
<header><div class="eyebrow">Memes · review</div><h1>${live.length} memes in context</h1><p class="meta">Times are in the meme cut. Strike what you do not want, pick another runner-up to swap, then copy the edits and paste them back.</p></header>
${live.map((m) => row(m, { map, clips, beats })).join('\n')}
${gone.length ? `<section class="dropped"><div class="eyebrow">Dropped</div><ul>${gone.map((m) => `<li>${esc(m.name)}, ${esc(m.dropped.why)}</li>`).join('')}</ul></section>` : ''}
<div class="bar"><div><button type="button" id="copy">Copy edits</button></div><textarea id="out" readonly placeholder="No edits yet"></textarea></div>
</main>
<script>
${EDIT_TEXT_SRC}
const out = document.getElementById('out')
function collect() {
  const strikes = [...document.querySelectorAll('.strike')].filter((x) => x.checked).map((x) => Number(x.dataset.n))
  const swaps = [...document.querySelectorAll('.swap')].filter((s) => s.value !== s.dataset.pick).map((s) => ({ n: Number(s.dataset.n), pick: Number(s.value) }))
  strikes.forEach((n) => document.querySelector('.meme[data-n="' + n + '"]').classList.add('struck'))
  document.querySelectorAll('.strike').forEach((x) => { if (!x.checked) document.querySelector('.meme[data-n="' + x.dataset.n + '"]').classList.remove('struck') })
  return editText(strikes, swaps)
}
function refresh() { out.value = collect() }
document.addEventListener('change', refresh)
document.getElementById('copy').addEventListener('click', async () => {
  refresh()
  out.select()
  try { await navigator.clipboard.writeText(out.value) } catch { document.execCommand('copy') }
})
</script></body></html>
`
}

/**
 * The reason the meme preview cannot be used for the page, or null. cutFile: cut.memes.json. The preview must exist
 * and carry the stamp of that file (with the motion list beside it).
 */
export function previewProblem({ previewFile, cutFile, root = null }) {
  if (!existsSync(cutFile)) return `no meme cut at ${cutFile}; run yt meme cut`
  if (!existsSync(previewFile)) return `no meme preview at ${previewFile}; run yt cut preview ${cutFile}`
  const raw = JSON.parse(readFileSync(cutFile, 'utf8'))
  return checkStamp(previewFile, cutStampOf({ raw, file: cutFile, root }), { fix: `yt cut preview ${cutFile}`, what: `the meme preview ${previewFile}`, clock: PREVIEW_CLOCK })
}

/**
 * Meme-cut timeline time to preview time, for the meme cut. The preview keeps the timeline's clock at its own frame
 * rate (previewSpans), so a time maps to the same offset into the same beat (toPreviewTime). Returns (t) => seconds.
 */
export function previewClock(cutRaw, { config = null } = {}) {
  const cut = readCut(cutRaw, { config })
  const timelineStartsSec = timelineStarts(cut).map((s) => s.start)
  const previewStartsSec = previewSpans(cut).map((s) => s.start)
  return (t) => toPreviewTime(t, timelineStartsSec, previewStartsSec)
}

/** The clip's window in the preview: from CLIP_PAD_SEC before the meme to CLIP_PAD_SEC after it ends. */
export function clipWindow(m, memeAt, clock) {
  const dur = m.durSec ?? m.candidates?.[m.pick]?.durSec ?? 0
  const start = Math.max(0, clock(memeAt) - CLIP_PAD_SEC)
  return { start: +start.toFixed(3), dur: +(clock(memeAt) - start + dur + CLIP_PAD_SEC).toFixed(3) }
}

/**
 * Cuts one small mp4 per meme into outDir/NN.mp4. items: [{ n, start, dur }]. ffmpeg(args) -> { status, stderr }.
 * A clip is kept when the preview and the window are the same as when it was cut (outDir/clips.json).
 * Returns { clips: { n: 'page/NN.mp4' }, cut: [n...], reused: [n...] }.
 */
export function cutClips(items, { previewFile, outDir, ffmpeg, rel = 'page' }) {
  mkdirSync(outDir, { recursive: true })
  const st = statSync(previewFile)
  const memoFile = join(outDir, 'clips.json')
  let memo = {}
  try { memo = JSON.parse(readFileSync(memoFile, 'utf8')) } catch { /* none yet */ }
  const next = {}
  const clips = {}
  const cut = []
  const reused = []
  for (const { n, start, dur } of items) {
    const name = `${nn(n)}.mp4`
    const file = join(outDir, name)
    const key = createHash('sha1').update(`${previewFile}|${st.size}|${st.mtimeMs}|${start}|${dur}`).digest('hex')
    if (memo[n] === key && existsSync(file)) {
      reused.push(n)
    } else {
      const tmp = join(outDir, `${nn(n)}.part.mp4`)
      const r = ffmpeg(['-v', 'error', '-y', '-ss', String(start), '-t', String(dur), '-i', previewFile,
        '-vf', 'scale=-2:720', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '28', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '96k', '-f', 'mp4', tmp])
      if (r.status !== 0) throw new Error(`ffmpeg failed for meme ${n}: ${String(r.stderr ?? '').trim().split('\n').slice(-2).join(' ')}`)
      renameSync(tmp, file)
      cut.push(n)
    }
    next[n] = key
    clips[n] = `${rel}/${name}`
  }
  writeFileSync(memoFile, JSON.stringify(next) + '\n')
  return { clips, cut, reused }
}
