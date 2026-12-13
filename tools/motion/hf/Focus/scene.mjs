// The Focus on HyperFrames: a footage clip with its focus move. The clip plays as a muted
// <video> (the engine decodes the frame for each render frame), fit into the cut frame, with the push-in on one line, the
// pane dim, the underline or ring on the target, the covered and blurred spots, the faded top and bottom and the pop card.
// Every moving value comes from lib/focus-move.mjs, evaluated at each frame in node and written as data-frames lists (only
// where it changes), so each frame is the one pinned from the old scene (test/hf-focus.test.mjs). The clip's own sound is
// not played by the engine: the scene hands it back as `sound` and the renderer lays it under the picture.
// Footage stays the hero: no grain over it, the ring keeps no glow, and the window and pop shadows show only when the look has a shadow colour.
import { backdropOf } from '../../lib/backdrop.mjs'
import { focusDraw, popAt } from '../../lib/focus-move.mjs'
import { rectAt } from '../../lib/track.mjs'
import { kitFiles, kitPage } from '../_shared/kit.mjs'
import { lookOf } from '../_shared/look.mjs'
import { esc } from '../_shared/stage.mjs'

const r4 = v => Math.round(v * 1e4) / 1e4
const attr = v => JSON.stringify(v).replace(/"/g, '&quot;')
const pos = 'position:absolute;left:0;top:0'

/** Per element, the [frame, props] list of its changes: frame 0 always, then only a frame whose props differ. */
function tracks() {
  const all = new Map()
  return {
    put(id, f, props) {
      const t = all.get(id) ?? { last: null, list: [] }
      const j = JSON.stringify(props)
      if (j !== t.last) { t.list.push([f, props]); t.last = j }
      all.set(id, t)
    },
    attrOf: id => ` data-frames="${attr(all.get(id)?.list ?? [])}"`,
  }
}

const rect = r => ({ display: 'block', left: r4(r.x), top: r4(r.y), width: r4(r.w), height: r4(r.h) })
const OFF = { display: 'none' }

export async function build(props, ctx) {
  const { html, css, sound } = focusLayers(props, ctx)
  return {
    files: { 'index.html': kitPage(ctx, { tokens: { ...props.tokens, grain: 0 }, layers: html, css }), ...(await kitFiles()) },
    ...(sound ? { sound } : {}),
  }
}

/**
 * The Focus shot's layers as HTML: { html, css, sound }. With no options it is the whole frame, scaled to the render size
 * (the Focus page). For a panel of a Stack (hf/Stack/scene.mjs) `box` (frame pixels) clips the same layers to the panel and
 * leaves the scaling to the page; `prefix` keeps the element ids apart and `track` puts the clip on its own engine track.
 * All rects stay in frame pixels, so a panel's fit and samples are planned on the whole frame (yt cut focus).
 */
export function focusLayers(props, ctx, { prefix = '', box = null, track = 0 } = {}) {
  const { video, fit, rate = 1, videoRate = rate, mute = false, stage = false, sharp = false, spot, kind, fade, topBand, pop } = props
  const look = lookOf(ctx.look)
  const file = ctx.media?.[video]
  if (!file) throw new Error(`Focus: video "${video}" is not a clip the shot carries (video: "file:~/clip.mp4")`)
  const W = props.format.width
  const H = props.format.height
  const fps = ctx.fps
  const frames = Math.max(1, Math.round(ctx.seconds * fps))
  const p = { ...props, seconds: props.seconds ?? ctx.seconds }
  const draws = Array.from({ length: frames }, (_, f) => focusDraw(p, f / fps))
  const pops = pop ? Array.from({ length: frames }, (_, f) => popAt(pop, f / fps, { width: W, height: H, fps })) : []
  const most = key => Math.max(0, ...draws.map(d => d[key].length))
  const n = { blur: most('blur'), hide: most('hide'), line: most('lines'), ring: most('rings'), follow: (props.follow ?? []).length }
  const tr = tracks()
  draws.forEach((d, f) => {
    tr.put('drift', f, { transformOrigin: '50% 50%', scale: r4(d.dz) })
    tr.put('cam', f, { transformOrigin: '0 0', x: r4(d.cam.tx), y: r4(d.cam.ty), scale: r4(d.cam.s) })
    for (let i = 0; i < n.blur; i++) tr.put(`blur${i}`, f, d.blur[i] ? rect(d.blur[i]) : OFF)
    // a cover is painted in its own colour (the pane's background, measured) or the stage colour
    for (let i = 0; i < n.hide; i++) tr.put(`hide${i}`, f, d.hide[i] ? { ...rect(d.hide[i]), '--fill': d.hide[i].color ?? 'var(--c-bg)' } : OFF)
    tr.put('pane', f, d.pane ? { display: 'block', opacity: r4(d.pane.opacity) } : OFF)
    if (d.pane) tr.put('panePath', f, { attr: { d: d.pane.d } })
    for (let i = 0; i < n.line; i++) {
      const l = d.lines[i]
      tr.put(`line${i}`, f, l ? { ...rect(l), borderRadius: r4(l.radius), transformOrigin: '0% 50%', scaleX: r4(l.scaleX) } : OFF)
    }
    for (let i = 0; i < n.ring; i++) {
      const r = d.rings[i]
      tr.put(`ring${i}`, f, r ? { ...rect(r), borderWidth: r4(r.border), borderRadius: r4(r.radius), opacity: r4(r.opacity) } : OFF)
    }
    // a tracked object (yt motion track): the ring sits on its box for this frame and rides the camera layer, so it stays on the object
    for (let i = 0; i < n.follow; i++) {
      const fo = props.follow[i]
      const r = rectAt(fo.track, f / fps * rate - (fo.offset ?? 0), { fit, pad: fo.pad ?? 6 })
      const t = f / fps
      tr.put(`follow${i}`, f, r && t >= (fo.at ?? 0) ? { ...rect(r), borderWidth: r4(5 / d.cam.s), borderRadius: r4(12 / d.cam.s), opacity: 1 } : OFF)
    }
    if (pop) {
      const q = pops[f]
      tr.put('pop', f, q ? { display: 'block', opacity: r4(q.opacity), xPercent: -50, yPercent: -50, x: r4(q.dx), y: r4(q.dy), rotation: r4(q.rot), scale: r4(q.scale) } : OFF)
    }
  })

  const b = backdropOf(look.backdrop)
  const k = H / 1080
  const shadow = stage && look.shadow ? `;box-shadow:0 ${b.shadow.dy * k}px ${2 * b.shadow.blur * k}px rgb(from var(--shadow) r g b / ${b.shadow.alpha})` : ''
  // the clip sits in a window box at the fit: the engine draws each decoded frame as a picture beside the <video>, and copies
  // only some of the video's styles to it, so the corners, the shadow and the pixel-art scaling are the window's (its rule
  // covers whatever picture the engine puts in it)
  const clip = `<div id="${prefix}window" style="${pos};left:${fit.x}px;top:${fit.y}px;width:${fit.w}px;height:${fit.h}px;overflow:hidden${stage ? `;border-radius:${b.radius * k}px` : ''}${shadow}"><video id="${prefix}clip" src="./${esc(video)}" muted playsinline data-start="0" data-duration="${ctx.seconds}" data-track-index="${track}" data-playback-rate="${videoRate}" style="${pos};width:${fit.w}px;height:${fit.h}px;object-fit:fill"></video></div>`
  const slots = (name, count, style) => Array.from({ length: count }, (_, i) => `<div id="${prefix}${name}${i}" style="${pos};${style}"${tr.attrOf(`${name}${i}`)}></div>`).join('')
  const inCam = [
    clip,
    // a blur takes the stage's panel colour as its tint
    slots('blur', n.blur, 'backdrop-filter:blur(28px);background:rgb(from var(--c-panel) r g b / 0.35)'),
    slots('hide', n.hide, 'background:var(--fill)'),
    // everything outside the target's pane falls back into the stage colour
    `<svg id="${prefix}pane" width="${W}" height="${H}" style="${pos};overflow:visible"${tr.attrOf('pane')}><path id="${prefix}panePath" fill-rule="evenodd" style="fill:var(--c-bg)"${tr.attrOf('panePath')}></path></svg>`,
    slots('line', n.line, `background:var(--h-${kind ?? 'point'})`),
    slots('ring', n.ring, `border-style:solid;border-color:var(--c-${spot ?? 'ink'});box-sizing:border-box`),
    (props.follow ?? []).map((fo, i) => `<div id="${prefix}follow${i}" style="${pos};border-style:solid;border-color:var(--c-${fo.spot ?? spot ?? 'ink'});box-sizing:border-box"${tr.attrOf(`follow${i}`)}></div>`).join(''),
  ].join('')
  const over = [
    fade ? `<div style="${pos};width:${W}px;height:${fade.h}px;background:linear-gradient(${fade.color}, ${fade.color}00)"></div><div style="position:absolute;left:0;bottom:0;width:${W}px;height:${fade.h}px;background:linear-gradient(to top, ${fade.color}, ${fade.color}00)"></div>` : '',
    topBand ? `<div style="${pos};width:${W}px;height:${topBand.h}px;background:${topBand.color}"></div>` : '',
    pop ? `<img id="${prefix}pop" src="./${esc(pop.image)}" style="position:absolute;left:${pop.x * W}px;top:${pop.y * H}px;height:${pop.h * H}px${look.shadow ? ';filter:drop-shadow(0 34px 44px rgb(from var(--shadow) r g b / 0.7)) drop-shadow(0 6px 10px rgb(from var(--shadow) r g b / 0.5))' : ''}"${tr.attrOf('pop')}>` : '',
  ].join('')
  const inner = `<div id="${prefix}drift" style="${pos};width:${W}px;height:${H}px"${tr.attrOf('drift')}><div id="${prefix}cam" style="${pos};width:${W}px;height:${H}px"${tr.attrOf('cam')}>${inCam}</div></div>${over}`
  const html = box
    ? `<div id="${prefix}frame" style="${pos};left:${box.x}px;top:${box.y}px;width:${box.w}px;height:${box.h}px;overflow:hidden"><div style="${pos};left:${-box.x}px;top:${-box.y}px;width:${W}px;height:${H}px">${inner}</div></div>`
    : `<div id="frame" style="${pos};width:${W}px;height:${H}px;overflow:hidden;transform-origin:0 0;transform:scale(${ctx.width / W})">${inner}</div>`
  return {
    html,
    css: sharp ? `#${prefix}window video,#${prefix}window img{image-rendering:pixelated}` : '',
    sound: mute ? null : { media: video, rate: videoRate },
  }
}
