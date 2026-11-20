// StarterShader: a starting point for shader transitions (a starter scene, not a finished shot). Three full-frame scenes
// (a ring, a column of bars, a block on amber) change into one another with the HyperFrames shader-transitions package:
// a cross-warp morph, then a whip pan with motion blur. Real GPU compositing, drawn by the render only: a still shows
// the scenes but never the blend.
// Seeded from the showreel chapter 10 (2026-11-11, HyperFrames entry), ported to the kit: size, length and colours come
// from the shot, the times scale with the shot's length (they were written for 5 s), and the chapter's corner labels are gone.
// tools/motion/vendor/shader-transitions.js is the package's own MIT build (shader-transitions.LICENSE beside it, kept outside hf/ because a build holds colour literals); it works in a root composition only,
// which is what the kit's page() makes.
// Status: unjudged. The owner has not picked it as a judged starter (see starter.json). Copy it, change the idea.
// Props (all optional): first and second (shader names, default cross-warp-morph and whip-pan).
import fs from 'node:fs'

import { page, vendor } from '../_shared/stage.mjs'
import { lookOf } from '../_shared/look.mjs'

const SHADERS = ['cross-warp-morph', 'whip-pan', 'swirl-vortex', 'glitch', 'ridged-burn', 'gravitational-lens', 'domain-warp', 'ripple-waves', 'flash-through-white', 'cinematic-zoom', 'light-leak', 'sdf-iris', 'thermal-distortion', 'chromatic-split']

/** What is wrong with the props, as sentences. */
export function starterShaderProblems(p) {
  const bad = []
  for (const k of ['first', 'second']) if (p[k] !== undefined && !SHADERS.includes(p[k])) bad.push(`${k} is one of ${SHADERS.join(', ')}`)
  return bad
}

export async function build(props, ctx) {
  const look = lookOf(ctx.look)
  const cfg = {
    width: ctx.width, height: ctx.height, seconds: ctx.seconds,
    stage: look.backdrop.edge, panel: look.colors.panel, ink: look.colors.ink, a: look.highlight.number, b: look.highlight.point, c: look.highlight.pass,
    first: props.first ?? 'cross-warp-morph', second: props.second ?? 'whip-pan',
  }
  const u = cfg.height / 1080
  const css = `.scene{position:absolute;left:0;top:0;width:${cfg.width}px;height:${cfg.height}px;overflow:hidden}svg{position:absolute;left:0;top:0}`
  const svg = inner => `<svg viewBox="0 0 1920 1080" width="${cfg.width}" height="${cfg.height}" preserveAspectRatio="xMidYMid meet">${inner}</svg>`
  const body = `
<div class="scene" id="s1" style="background:${cfg.stage}">${svg(`<g id="layA"><circle id="ringA" cx="960" cy="540" r="60" fill="none" stroke="${cfg.a}" stroke-width="16"/></g>`)}
  <div id="layB" style="position:absolute;inset:0;background:${cfg.panel};opacity:0">${svg(`<circle id="discB" cx="960" cy="540" r="330" fill="${cfg.b}"/><circle id="dotB" cx="960" cy="290" r="26" fill="${cfg.a}"/>`)}</div></div>
<div class="scene" id="s2" style="background:${cfg.stage}">${svg('<g id="bars"></g>')}</div>
<div class="scene" id="s3" style="background:${cfg.a}">${svg(`<rect id="sqD" x="-180" y="-180" width="360" height="360" rx="24" fill="${cfg.stage}"/>`)}</div>`
  const head = '<script src="./vendor/shader-transitions.js"></script>'
  const files = {
    'index.html': page(ctx, { head, css, body, script: script(cfg, u) }),
    ...vendor(),
    'vendor/shader-transitions.js': fs.readFileSync(new URL('../../vendor/shader-transitions.js', import.meta.url)),
  }
  return { files }
}

const script = cfg => `
(() => {
  const CFG = ${JSON.stringify(cfg)};
  const k = CFG.seconds / 5, $ = s => document.querySelector(s);
  const NS = 'http://www.w3.org/2000/svg', bars = [];
  for (let i = 0; i < 9; i++) {
    const r = document.createElementNS(NS, 'rect'), h = 360 + ((i * 97) % 5) * 100;
    r.setAttribute('x', 190 + i * 195); r.setAttribute('y', 940 - h); r.setAttribute('width', 140); r.setAttribute('height', h); r.setAttribute('rx', 14);
    r.setAttribute('fill', i % 3 === 0 ? CFG.c : CFG.ink); $('#bars').appendChild(r); bars.push([r, h]);
  }
  // scene 1: the ring speeds up and cuts to a disc of the same size in the same place, which shrinks, then grows to fill the frame
  tl.to($('#ringA'), { attr: { r: 330 }, duration: 1.2 * k, ease: 'power3.in' }, 0.05 * k);
  tl.set($('#layB'), { opacity: 1 }, 1.25 * k); tl.set($('#layA'), { opacity: 0 }, 1.25 * k);
  tl.to($('#discB'), { attr: { r: 150 }, duration: 0.6 * k, ease: 'power3.out' }, 1.25 * k);
  tl.to($('#discB'), { attr: { r: 1400 }, duration: 0.65 * k, ease: 'power3.in' }, 1.95 * k);
  tl.fromTo($('#dotB'), { attr: { cx: 960, cy: 210 } }, { attr: { cy: 540 }, duration: 0.6 * k, ease: 'power3.out' }, 1.25 * k);
  tl.to($('#dotB'), { attr: { r: 60 }, duration: 0.6 * k, ease: 'power3.in' }, 1.95 * k);
  // scene 2: the bars rise once the first transition has begun
  bars.forEach(([b, h], i) => tl.fromTo(b, { attr: { y: 940, height: 0 } }, { attr: { y: 940 - h, height: h }, duration: 0.7 * k, ease: 'power3.out' }, (2.45 + i * 0.05) * k));
  // scene 3: a block turns and grows while the whip pan lands
  tl.fromTo($('#sqD'), { x: 960, y: 540, rotation: -90, scale: 0.4 }, { x: 960, y: 540, rotation: 0, scale: 1.6, duration: 1.2 * k, ease: 'power3.out' }, 3.7 * k);
  HyperShader.init({ bgColor: CFG.stage, accentColor: CFG.b, scenes: ['s1', 's2', 's3'], compositionId: 'root', timeline: tl,
    transitions: [{ time: 2.5 * k, shader: CFG.first, duration: 0.7 * k }, { time: 3.75 * k, shader: CFG.second, duration: 0.5 * k }] });
})();
`
