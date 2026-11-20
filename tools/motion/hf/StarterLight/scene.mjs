// StarterLight: a starting point for light and material (a starter scene, not a finished shot). A fluted wall of clear-coated
// half-cylinders, a pearly sphere standing off it, two moving point lights (one warm, one cool) that throw the sphere's
// shadow across the flutes, ACES tone mapping, and a last pass of film grain and vignette seeded by the frame number.
// Seeded from the showreel chapter 11 (2026-11-11, HyperFrames entry), ported to the kit: size, length and colours come from
// the shot, and everything is a function of the seek time.
// Status: unjudged. The owner has not picked it as a judged starter (see starter.json). Copy it, change the idea.
// Props (all optional): warm and cool (#rrggbb light colours, default the look's number and point highlights).
import { page, vendor } from '../_shared/stage.mjs'
import { threePostFiles, threePostHead } from '../_shared/three-post.mjs'
import { lookOf } from '../_shared/look.mjs'

const HEX = /^#[0-9a-f]{6}$/i

/** What is wrong with the props, as sentences. */
export function starterLightProblems(p) {
  const bad = []
  for (const k of ['warm', 'cool']) if (p[k] !== undefined && !HEX.test(p[k])) bad.push(`${k} is a colour written #rrggbb`)
  return bad
}

export async function build(props, ctx) {
  const look = lookOf(ctx.look)
  const cfg = {
    width: ctx.width, height: ctx.height, seconds: ctx.seconds, fps: ctx.fps,
    bg: look.backdrop.edge, wall: look.colors.panel, back: look.backdrop.edge, floor: look.colors.bg, pearl: look.colors.ink,
    warm: props.warm ?? look.highlight.number, cool: props.cool ?? look.highlight.point, key: look.colors.ink,
  }
  const css = '#gl{position:absolute;left:0;top:0}'
  const body = `<canvas id="gl" width="${cfg.width}" height="${cfg.height}"></canvas>`
  return { files: { 'index.html': page(ctx, { head: threePostHead(), css, body, script: script(cfg) }), ...vendor(), ...(await threePostFiles()) } }
}

const script = cfg => `
(() => {
  const CFG = ${JSON.stringify(cfg)};
  const T = THREE, W = CFG.width, H = CFG.height, D = CFG.seconds;
  const renderer = new T.WebGLRenderer({ canvas: document.getElementById('gl'), antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1); renderer.setSize(W, H, false); renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
  const scene = new T.Scene(); scene.background = new T.Color(CFG.bg);
  const pm = new T.PMREMGenerator(renderer); scene.environment = pm.fromScene(new T.RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.22;
  const cam = new T.PerspectiveCamera(30, W / H, 0.5, 100);
  // fluted wall: 69 vertical half-cylinders side by side, glossy with a clear coat
  const wallMat = new T.MeshPhysicalMaterial({ color: CFG.wall, roughness: 0.34, metalness: 0.0, clearcoat: 0.55, clearcoatRoughness: 0.25 });
  const flute = new T.CylinderGeometry(0.5, 0.5, 30, 28, 1, false);
  const wall = new T.Group();
  for (let i = -34; i <= 34; i++) { const m = new T.Mesh(flute, wallMat); m.position.set(i * 0.98, 0, 0); m.receiveShadow = true; m.castShadow = true; wall.add(m); }
  scene.add(wall);
  const back = new T.Mesh(new T.PlaneGeometry(120, 40), new T.MeshStandardMaterial({ color: CFG.back, roughness: 1 })); back.position.z = -0.6; scene.add(back);
  // hero: a pearly sphere standing off the wall; it casts a moving shadow across the flutes
  const pearl = new T.Mesh(new T.SphereGeometry(2.3, 96, 64), new T.MeshPhysicalMaterial({ color: CFG.pearl, roughness: 0.22, metalness: 0.0, clearcoat: 1, clearcoatRoughness: 0.12, sheen: 1, sheenColor: new T.Color(CFG.cool), sheenRoughness: 0.5 }));
  pearl.position.set(0, -0.4, 5.2); pearl.castShadow = true; pearl.receiveShadow = true; scene.add(pearl);
  const floor = new T.Mesh(new T.PlaneGeometry(80, 40), new T.MeshStandardMaterial({ color: CFG.floor, roughness: 0.55, metalness: 0 })); floor.rotation.x = -Math.PI / 2; floor.position.set(0, -3.1, 14); floor.receiveShadow = true; scene.add(floor);
  const warm = new T.PointLight(CFG.warm, 250, 60, 1.6), cool = new T.PointLight(CFG.cool, 230, 60, 1.6), key = new T.PointLight(CFG.key, 60, 60, 1.6);
  [warm, cool].forEach(l => { l.castShadow = true; l.shadow.mapSize.set(1024, 1024); l.shadow.bias = -0.0008; scene.add(l); }); scene.add(key); key.position.set(0, 9, 16);
  // post: ACES output, then film grain and a vignette (the grain is seeded by the frame number, so every seek is identical)
  const composer = new T.EffectComposer(renderer); composer.setSize(W, H);
  composer.addPass(new T.RenderPass(scene, cam)); composer.addPass(new T.OutputPass());
  const grain = new T.ShaderPass({ uniforms: { tDiffuse: { value: null }, uF: { value: 0 }, uRes: { value: new T.Vector2(W, H) } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: \`varying vec2 vUv; uniform sampler2D tDiffuse; uniform float uF; uniform vec2 uRes;
      float h(vec2 p){ p = fract(p*vec2(443.897,441.423)); p += dot(p, p.yx+19.19); return fract((p.x+p.y)*p.x); }
      void main(){ vec3 c = texture2D(tDiffuse, vUv).rgb; vec2 q = vUv*uRes;
        float g = (h(q + uF*17.3) + h(q*0.5 + uF*5.1) - 1.0);
        float l = dot(c, vec3(.299,.587,.114));
        c += g * 0.055 * (0.55 + 0.9*(1.0-l));
        vec2 d = vUv-.5; c *= 1.0 - dot(d,d)*0.85;
        gl_FragColor = vec4(c,1.0); }\` });
  composer.addPass(grain);
  const p = { t: 0 };
  tl.to(p, { t: D, duration: D, ease: 'none', onUpdate() {
    const t = p.t, u = t / D, e = u * u * (3 - 2 * u);
    // the lights sweep across the flutes in opposite directions, the sphere turns, the camera eases in a little
    warm.position.set(-13 + 26 * e, 3.0 + 1.2 * Math.sin(u * 3), 7.5); cool.position.set(13 - 26 * e, -1.5 + 1.0 * Math.cos(u * 3), 7.5);
    pearl.position.x = 1.4 * Math.sin(u * Math.PI * 0.8 - 0.4); pearl.rotation.y = u * 2;
    cam.position.set(-2 + 3.2 * u, 0.9, 25 - 3.5 * e); cam.lookAt(0, -0.4, 0);
    grain.uniforms.uF.value = Math.round(t * CFG.fps);
    composer.render();
  } }, 0);
})();
`
