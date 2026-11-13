// IntoTheScreen: the real game plays on a small grey TV in a dark room, the camera pushes in from a slight three-quarter
// view until the screen nearly fills the frame, and at cutAt a hard cut shows the same clip at full frame. One clock:
// shot frame n shows clip time clipStart + n / fps, on the TV and after the cut.
// The owner's pick (2026-11-13): the channel-3d entry's framing, camera, timing, palette and device; the threejs-skills
// entry's surfaces and light (both live in ../_shared/three-stage.js).
// Props: clip ("file:~/game.mp4"), clipStart (s, default 0), cutAt (s, default 85% of the shot), device ("crt-grey").
// Colours: the room is the look's backdrop (centre and edge), the power light is the look's match colour.
import fs from 'node:fs'
import path from 'node:path'

import { clipFrames, clipInfo } from '../_shared/clip.mjs'
import { page, vendor } from '../_shared/stage.mjs'
import { threeFiles, threeHead } from '../_shared/three.mjs'

const DEVICES = { 'crt-grey': fs.readFileSync(new URL('./crt-grey.js', import.meta.url)) }

// The camera, in the device's metres. We move in because the game is the thing that was built: one straight push
// from a slight three-quarter view (about 13 degrees left and above) to square on the screen, on a long lens.
const CAMERA = { fov: 24, from: [-1.3, 1.78, 5.45], to: [-0.168, 0.655, 2.02], lookFrom: [0, 0.5, 0] }

export async function build(props, ctx) {
  const file = ctx.media?.[props.clip]
  if (!file) throw new Error('IntoTheScreen: clip is a video ("file:~/path.mp4")')
  const { width, height, fps, seconds } = ctx
  const clipStart = props.clipStart ?? 0
  const cutAt = props.cutAt ?? +(seconds * 0.85).toFixed(3)
  const device = props.device ?? 'crt-grey'
  const info = clipInfo(file)
  if (clipStart + seconds > info.seconds + 1 / info.fps) {
    throw new Error(`IntoTheScreen: the clip is ${info.seconds.toFixed(1)} s long; from clipStart ${clipStart} the shot needs ${seconds} s of it`)
  }
  const count = Math.round(seconds * fps)
  const clip = clipFrames({ file, start: clipStart, count, fps, fit: { width, height }, dir: path.join(ctx.scratch, 'frames') })
  // a clip whose picture ends before its sound (or a broken tail) gives fewer frames than its length says
  if (clip.files.length < count) {
    throw new Error(`IntoTheScreen: the clip gives ${clip.files.length} frames from clipStart ${clipStart} and the shot needs ${count} (${seconds} s at ${fps} fps); start earlier or shorten the shot`)
  }
  const frames = Object.fromEntries(clip.files.map((f, i) => [`frames/f${String(i).padStart(5, '0')}.png`, { file: f }]))

  const look = ctx.look ?? {}
  const room = { centre: look.backdrop?.centre ?? look.colors?.bg ?? '#26272b', edge: look.backdrop?.edge ?? look.stage ?? '#151618' }
  const cfg = {
    width, height, fps, cutAt, count: clip.files.length, device,
    // drawn at twice the frame up to 1080 lines (a supersample), at the frame size above that
    scale: Math.max(1, Math.min(2, Math.round(2160 / height))),
    room, led: look.colors?.match ?? '#00cc66', camera: CAMERA,
  }
  // the 3D canvas sits on black, so a pixel a blend left transparent can never show the page behind it
  const css = `#gl,#flat{position:absolute;left:0;top:0;width:${width}px;height:${height}px}#gl{background:#000}#flat{visibility:hidden}`
  const body = `<canvas id="gl" width="${width * cfg.scale}" height="${height * cfg.scale}"></canvas><canvas id="flat" width="${width}" height="${height}"></canvas>`
  const files = {
    'index.html': page(ctx, { head: threeHead('device.js'), css, body, script: script(cfg) }),
    'device.js': DEVICES[device],
    ...vendor(),
    ...(await threeFiles()),
    ...frames,
  }
  return { files }
}

// the page: the 3D shot until cutAt, then the clip at full frame on the backdrop
const script = cfg => `
(() => {
  const CFG = ${JSON.stringify(cfg)};
  const T = THREE, S = ThreeStage;
  const gl = document.getElementById('gl'), flat = document.getElementById('flat');
  const renderer = S.renderer({ canvas: gl, width: CFG.width, height: CFG.height, scale: CFG.scale });
  const scene = new T.Scene();
  S.environment(renderer, scene, { intensity: 0.45 });
  S.sweepRoom(scene, { centre: CFG.room.centre, edge: CFG.room.edge, lift: [-0.05, 0.55, -0.9] });
  const set = Devices[CFG.device](T, S, { led: CFG.led });
  scene.add(set.group);
  S.contactShadow(scene, set.footprint);
  S.lightRig(scene, { target: set.centre, ground: CFG.room.edge });
  const camera = new T.PerspectiveCamera(CFG.camera.fov, CFG.width / CFG.height, 0.05, 40);
  const lookTo = set.screenCentre;
  const place = S.push(camera, { from: CFG.camera.from, to: CFG.camera.to, lookFrom: CFG.camera.lookFrom, lookTo: [lookTo.x, lookTo.y, lookTo.z], cut: CFG.cutAt });
  const grain = S.grain(renderer);
  const clip = S.frames({ count: CFG.count, fps: CFG.fps });
  const g2 = flat.getContext('2d');

  function draw3D(t, n, img) {
    set.screen.show(img);
    const s = place(t);
    // the real pixels are the hero: the glass sheen fades out as the push closes in (gone by about 5 s of D's 8.5 s move)
    set.glass.fade(1 - S.smooth(0.25, 0.55, s));
    // turn the room, not the set, so highlights sweep over the plastic and the glass
    scene.environmentRotation.set(0, S.lerp(-0.7, 0.5, S.clamp(t / CFG.cutAt, 0, 1)), 0);
    renderer.clear();
    renderer.render(scene, camera);
    grain.draw(n);
  }
  function drawFlat(img) {
    // the real pixels at full frame height, nearest neighbour, centred on the backdrop
    const k = Math.min(CFG.width / img.width, CFG.height / img.height);
    const w = Math.round(img.width * k), h = Math.round(img.height * k);
    g2.clearRect(0, 0, CFG.width, CFG.height);
    g2.imageSmoothingEnabled = false;
    g2.drawImage(img, Math.round((CFG.width - w) / 2), Math.round((CFG.height - h) / 2), w, h);
  }
  function drawAt(t) {
    const n = clip.index(t);
    const cut = t >= CFG.cutAt - 0.5 / CFG.fps;
    gl.style.visibility = cut ? 'hidden' : 'visible';
    flat.style.visibility = cut ? 'visible' : 'hidden';
    return clip.load(n).then(img => (cut ? drawFlat(img) : draw3D(t, n, img)));
  }
  S.onSeek(drawAt);
  S.ready('root', renderer.compileAsync(scene, camera).then(() => drawAt(0)));
})();
`
