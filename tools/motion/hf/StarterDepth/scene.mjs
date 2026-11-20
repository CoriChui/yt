// StarterDepth: a starting point for a 3D shot with a real camera move and depth of field (a starter scene, not a finished
// shot). One tall hero block stands in a clearing of a field of blocks. The camera orbits it while it dollies in and sinks,
// and the focus is pulled from the foreground blocks onto the hero. Real three.js: shadows, fog, BokehPass, OutputPass.
// Seeded from the showreel chapter 07 (2026-11-11, HyperFrames entry), ported to the kit: the frame size, length and colours
// come from the shot, the page is the kit's stage, and everything is a function of the seek time.
// Status: unjudged. The owner has not picked it as a judged starter (see starter.json). Copy it, change the idea.
// Props (all optional): heroColor (#rrggbb, default the look's number colour), seed (field layout, default 11).
import { page, vendor } from '../_shared/stage.mjs'
import { threePostFiles, threePostHead } from '../_shared/three-post.mjs'
import { lookOf } from '../_shared/look.mjs'

const HEX = /^#[0-9a-f]{6}$/i

/** What is wrong with the props, as sentences. */
export function starterDepthProblems(p) {
  const bad = []
  if (p.heroColor !== undefined && !HEX.test(p.heroColor)) bad.push('heroColor is a colour written #rrggbb')
  if (p.seed !== undefined && !Number.isInteger(p.seed)) bad.push('seed is a whole number')
  return bad
}

export async function build(props, ctx) {
  const look = lookOf(ctx.look)
  const cfg = {
    width: ctx.width, height: ctx.height, seconds: ctx.seconds, seed: props.seed ?? 11,
    bg: look.backdrop.edge, ground: look.colors.panel, dark: look.colors.line, light: look.colors.ink,
    sky: look.colors.ink, shade: look.colors.line, sun: look.colors.ink,
    hero: props.heroColor ?? look.highlight.number, accent: look.highlight.point, pass: look.highlight.pass,
  }
  const css = '#gl{position:absolute;left:0;top:0}'
  const body = `<canvas id="gl" width="${cfg.width}" height="${cfg.height}"></canvas>`
  return { files: { 'index.html': page(ctx, { head: threePostHead(), css, body, script: script(cfg) }), ...vendor(), ...(await threePostFiles()) } }
}

const script = cfg => `
(() => {
  const CFG = ${JSON.stringify(cfg)};
  const T = THREE, W = CFG.width, H = CFG.height, D = CFG.seconds;
  const rng = (seed => { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; }; })(CFG.seed);
  const renderer = new T.WebGLRenderer({ canvas: document.getElementById('gl'), antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1); renderer.setSize(W, H, false);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap; renderer.outputColorSpace = T.SRGBColorSpace;
  const scene = new T.Scene(); scene.background = new T.Color(CFG.bg); scene.fog = new T.Fog(CFG.bg, 60, 190);
  const cam = new T.PerspectiveCamera(34, W / H, 1, 400);
  scene.add(new T.HemisphereLight(CFG.sky, CFG.shade, 1.5));
  const sun = new T.DirectionalLight(CFG.sun, 2.6); sun.position.set(-50, 38, 30); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048); const sc = sun.shadow.camera; sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70; sc.near = 1; sc.far = 200; sun.shadow.bias = -0.0004;
  scene.add(sun); scene.add(sun.target);
  const ground = new T.Mesh(new T.PlaneGeometry(400, 400), new T.MeshStandardMaterial({ color: CFG.ground, roughness: 0.95 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
  const geo = new T.BoxGeometry(1, 1, 1);
  const mat = c => new T.MeshStandardMaterial({ color: c, roughness: 0.65 });
  const mats = { dark: mat(CFG.dark), white: mat(CFG.light), blue: mat(CFG.accent), amber: mat(CFG.hero), green: mat(CFG.pass) };
  // a field of blocks around a clearing; most are dark, a few carry a colour
  for (let z = 40; z > -130; z -= 6) for (let x = -90; x <= 90; x += 6) {
    const d = Math.hypot(x, z + 30); if (d < 22 || d > 92) continue;
    const px = x + (rng() - 0.5) * 2, pz = z + (rng() - 0.5) * 2, h = 1.2 + Math.pow(rng(), 2.2) * 15, w = 2 + rng() * 2.4;
    const q = rng(); const m = q < 0.62 ? mats.dark : q < 0.82 ? mats.white : q < 0.91 ? mats.blue : q < 0.96 ? mats.amber : mats.green;
    const b = new T.Mesh(geo, m); b.scale.set(w, h, w); b.position.set(px, h / 2, pz); b.castShadow = true; b.receiveShadow = true; scene.add(b);
  }
  // the hero: one tall block in the clearing, everything else is context
  const mono = new T.Mesh(geo, mats.amber); mono.scale.set(5, 14, 5); mono.position.set(0, 7, -30); mono.castShadow = true; scene.add(mono);
  // post: depth of field with a real focus pull, then sRGB output
  const composer = new T.EffectComposer(renderer); composer.setSize(W, H);
  composer.addPass(new T.RenderPass(scene, cam));
  const bokeh = new T.BokehPass(scene, cam, { focus: 40, aperture: 0.00042, maxblur: 0.011 }); composer.addPass(bokeh);
  composer.addPass(new T.OutputPass());
  const heroAt = new T.Vector3(0, 7, -30);
  // the draw is a tween of a number, so every seek repaints from the time alone
  const p = { t: 0 };
  tl.to(p, { t: D, duration: D, ease: 'none', onUpdate() {
    const t = p.t, u = t / D, e = u * u * (3 - 2 * u);
    // we move in and around the block because it is the thing the shot is about: orbit while dollying in and sinking
    const th = -0.62 + 1.0 * e, rad = 74 - 26 * (0.4 * u + 0.6 * e), hgt = 38 - 17 * e;
    cam.position.set(Math.sin(th) * rad, hgt, -30 + Math.cos(th) * rad);
    cam.lookAt(0, 3, -30); cam.updateProjectionMatrix();
    const dist = cam.position.distanceTo(heroAt);
    // rack focus: starts on the foreground blocks, lands on the hero a fifth of the way in
    const near = dist * 0.62, k = Math.min(1, Math.max(0, (u - 0.18) / 0.32)), kk = k * k * (3 - 2 * k);
    bokeh.uniforms.focus.value = near + (dist - near) * kk; bokeh.uniforms.aspect.value = W / H;
    composer.render();
  } }, 0);
})();
`
