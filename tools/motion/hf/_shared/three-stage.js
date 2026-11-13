// The 3D stage every three.js scene stands on, loaded in the page after three.js (window.THREE) as window.ThreeStage.
// The owner's pick (2026-11-13): the framing and taste of the channel-3d entry, the surfaces of the threejs-skills
// entry. So: ACES tone mapping and sRGB output in the renderer; a dim studio environment; a warm key, a cool rim and
// a soft fill; moulded plastic with a faint clearcoat and a seeded speckle in its roughness; glass that only adds its
// reflections; emitters that keep their exact colour; a room in the look's backdrop colours that light never shifts;
// a contact shadow; fine grain drawn last. Everything is drawn from the seek time: no clock, no loop, no Math.random.
(function () {
  const T = window.THREE
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x))
  const lerp = (a, b, u) => a + (b - a) * u
  /** Smoothstep from a to b. */
  const smooth = (a, b, x) => { const k = clamp((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k) }
  /** A seeded random number source (mulberry32): the same seed always gives the same numbers. */
  function seeded(seed) {
    let a = seed >>> 0
    return () => {
      a = (a + 0x6d2b79f5) >>> 0
      let r = Math.imul(a ^ (a >>> 15), 1 | a)
      r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r
      return ((r ^ (r >>> 14)) >>> 0) / 4294967296
    }
  }
  const color = c => new T.Color(c)
  // the sRGB numbers as written in the look (a Color keeps linear ones), for shaders that write the canvas directly
  const vec3 = c => { const k = color(c).getRGB({}, T.SRGBColorSpace); return new T.Vector3(k.r, k.g, k.b) }
  const FS_VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }'
  // a static per-pixel hash for dither and grain
  const HASH = 'float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }'

  /**
   * The renderer: drawn at `scale` times the frame (a supersample, shown at the frame size), antialiased, ACES tone
   * mapping, sRGB output, soft PCF shadows, and the buffer kept so the engine can read every frame.
   */
  function renderer({ canvas, width, height, scale = 1, exposure = 1 }) {
    const r = new T.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true, alpha: false, powerPreference: 'high-performance' })
    r.setPixelRatio(scale)
    r.setSize(width, height, false)
    r.toneMapping = T.ACESFilmicToneMapping
    r.toneMappingExposure = exposure
    r.outputColorSpace = T.SRGBColorSpace
    r.shadowMap.enabled = true
    r.shadowMap.type = T.PCFShadowMap
    r.autoClear = false
    r.userData = { scale }
    return r
  }

  /** A dim studio for the plastic and the glass to reflect: three's RoomEnvironment, prefiltered once. */
  function environment(r, scene, { intensity = 0.45 } = {}) {
    const pmrem = new T.PMREMGenerator(r)
    const room = new T.RoomEnvironment()
    scene.environment = pmrem.fromScene(room, 0.04).texture
    scene.environmentIntensity = intensity
    room.dispose()
    pmrem.dispose()
  }

  /**
   * The light rig: a warm key from the top left that casts a soft shadow, a cool rim from behind on the right, and a
   * soft sky fill whose ground colour is the room's. Positions are from `target` (the hero's middle).
   */
  function lightRig(scene, { target = new T.Vector3(), ground = '#151618', key = {}, rim = {}, fill = {} } = {}) {
    const k = new T.DirectionalLight(key.color ?? '#ffe2c4', key.intensity ?? 2.1)
    k.position.copy(target).add(new T.Vector3(...(key.at ?? [-3.2, 4.6, 4.2])))
    k.target.position.copy(target)
    k.castShadow = true
    k.shadow.mapSize.set(2048, 2048)
    const box = key.shadowBox ?? 2.2
    Object.assign(k.shadow.camera, { left: -box, right: box, top: box, bottom: -box, near: 1, far: 14 })
    k.shadow.bias = -0.0004
    k.shadow.normalBias = 0.02
    k.shadow.radius = 6
    const rm = new T.DirectionalLight(rim.color ?? '#a9c8ff', rim.intensity ?? 2.6)
    rm.position.copy(target).add(new T.Vector3(...(rim.at ?? [3.6, 2.8, -3.4])))
    rm.target.position.copy(target)
    const f = new T.HemisphereLight(fill.color ?? '#c9d2e0', ground, fill.intensity ?? 0.35)
    scene.add(k, k.target, rm, rm.target, f)
    return { key: k, rim: rm, fill: f }
  }

  /**
   * The room: a seamless sweep (floor curving up into a back wall) drawn in the look's backdrop colours, `edge` far
   * away and `centre` in a soft lift behind the hero. It is unlit and skips tone mapping, so light never shifts its
   * colour, and a static dither keeps the dark gradient from banding.
   */
  function sweepRoom(scene, { centre, edge, lift = [0, 0.55, -0.9], spread = 1.55, wall = -2.6, radius = 1.4 }) {
    const profile = []
    for (let z = 9; z > wall + radius; z -= 0.5) profile.push([0, z])
    for (let i = 0; i <= 16; i++) { const a = (i / 16) * Math.PI / 2; profile.push([radius - radius * Math.cos(a), wall + radius - radius * Math.sin(a)]) }
    for (let y = radius + 0.5; y <= 10; y += 0.5) profile.push([y, wall])
    const pos = []
    const idx = []
    profile.forEach(([y, z]) => pos.push(-12, y, z, 12, y, z))
    for (let i = 0; i < profile.length - 1; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3) }
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
    geo.setIndex(idx)
    const mat = new T.ShaderMaterial({
      uniforms: { c0: { value: vec3(edge) }, c1: { value: vec3(centre) }, lift: { value: new T.Vector3(...lift) }, spread: { value: spread } },
      vertexShader: 'varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `uniform vec3 c0; uniform vec3 c1; uniform vec3 lift; uniform float spread; varying vec3 vW; ${HASH}
        void main() {
          vec3 d = (vW - lift) * vec3(0.85, 1.1, 0.9);
          float f = exp(-dot(d, d) / (2.0 * spread * spread));
          vec3 c = mix(c0, c1, f) + (hash12(gl_FragCoord.xy) - 0.5) / 255.0;
          gl_FragColor = vec4(c, 1.0);
        }`,
      side: T.DoubleSide,
    })
    const mesh = new T.Mesh(geo, mat)
    scene.add(mesh)
    return mesh
  }

  /** The ground under the hero: the key's shadow on an invisible floor, plus a soft dark blob where it touches. */
  function contactShadow(scene, { x = 0, z = 0, width = 2, depth = 1.6, shadow = 0.42, blob = 0.75 } = {}) {
    const floor = new T.Mesh(new T.PlaneGeometry(14, 14), new T.ShadowMaterial({ opacity: shadow }))
    floor.rotation.x = -Math.PI / 2
    floor.position.y = 0.0005
    floor.receiveShadow = true
    const c = document.createElement('canvas')
    c.width = c.height = 256
    const g = c.getContext('2d')
    const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128)
    grad.addColorStop(0, `rgba(0,0,0,${blob})`)
    grad.addColorStop(0.55, `rgba(0,0,0,${blob * 0.47})`)
    grad.addColorStop(1, 'rgba(0,0,0,0)')
    g.fillStyle = grad
    g.fillRect(0, 0, 256, 256)
    const tex = new T.CanvasTexture(c)
    tex.colorSpace = T.SRGBColorSpace
    const spot = new T.Mesh(new T.PlaneGeometry(width, depth), new T.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false }))
    spot.rotation.x = -Math.PI / 2
    spot.position.set(x, 0.002, z)
    scene.add(floor, spot)
    return { floor, spot }
  }

  // ---------- materials ----------

  /** Moulded plastic: rough, a faint clearcoat, and a seeded speckle in the roughness so highlights break up. */
  function plastic({ color: c = '#b4ad9f', roughness = 0.8, clearcoat = 0.22, clearcoatRoughness = 0.38, seed = 1987 } = {}) {
    const rnd = seeded(seed)
    const cv = document.createElement('canvas')
    cv.width = cv.height = 256
    const ctx = cv.getContext('2d')
    const img = ctx.createImageData(256, 256)
    for (let i = 0; i < 256 * 256; i++) {
      const v = 150 + Math.floor(rnd() * 40)
      img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v
      img.data[i * 4 + 3] = 255
    }
    ctx.putImageData(img, 0, 0)
    const rough = new T.CanvasTexture(cv)
    rough.wrapS = rough.wrapT = T.RepeatWrapping
    rough.repeat.set(3, 3)
    return new T.MeshPhysicalMaterial({ color: c, roughness, roughnessMap: rough, metalness: 0, clearcoat, clearcoatRoughness })
  }
  /** Smooth dark plastic (bezels, knobs) and matte rubber (feet, slots). */
  const satin = (c = '#1d1d20', roughness = 0.42) => new T.MeshStandardMaterial({ color: c, roughness, metalness: 0 })
  const rubber = (c = '#18181a') => new T.MeshStandardMaterial({ color: c, roughness: 0.85, metalness: 0 })
  /**
   * Glass over a screen: black and additive, so it only adds the reflections of the room and the lights. A little
   * rough and a little less specular than clear glass, so the key's glint stays a soft sheen. material.fade(k) scales
   * the reflections (1 full, 0 none): the real pixels are the hero, so a scene fades the glass out as it lands on them.
   */
  function glass({ roughness = 0.14, specularIntensity = 0.55 } = {}) {
    const m = new T.MeshPhysicalMaterial({ color: '#000000', roughness, specularIntensity, metalness: 0, ior: 1.9, transparent: true, blending: T.AdditiveBlending, depthWrite: false })
    m.fade = k => {
      const v = clamp(k, 0, 1)
      m.specularIntensity = specularIntensity * v
      m.envMapIntensity = v
    }
    return m
  }
  /** Something that gives light (a LED): its exact colour, never tone mapped. */
  const emitter = c => new T.MeshBasicMaterial({ color: color(c), toneMapped: false })
  /** A small additive glow around an emitter. */
  function halo(c, size = 0.09) {
    const cv = document.createElement('canvas')
    cv.width = cv.height = 128
    const g = cv.getContext('2d')
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64)
    grad.addColorStop(0, 'rgba(255,255,255,1)')
    grad.addColorStop(0.2, 'rgba(255,255,255,0.45)')
    grad.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = grad
    g.fillRect(0, 0, 128, 128)
    const tex = new T.CanvasTexture(cv)
    tex.colorSpace = T.SRGBColorSpace
    const s = new T.Sprite(new T.SpriteMaterial({ map: tex, color: color(c), transparent: true, opacity: 0.55, blending: T.AdditiveBlending, depthWrite: false, toneMapped: false }))
    s.scale.set(size, size, 1)
    return s
  }
  /**
   * A screen that shows real pixels: nearest sampling (four taps inside each output pixel, so a push does not
   * shimmer), the source colours untouched (no tone mapping, no colour conversion), and a picture whose shape differs
   * from the screen's sits in the middle with black around it. `aspect` is the screen's width over its height.
   * material.show(img) puts a picture on it.
   */
  function pixelScreen({ aspect = 1 } = {}) {
    const tex = new T.Texture()
    tex.magFilter = T.NearestFilter
    tex.minFilter = T.NearestFilter
    tex.generateMipmaps = false
    tex.colorSpace = T.NoColorSpace
    const mat = new T.ShaderMaterial({
      uniforms: { map: { value: tex }, fit: { value: new T.Vector2(1, 1) } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform sampler2D map; uniform vec2 fit; varying vec2 vUv;
        void main() {
          vec2 uv = (vUv - 0.5) / fit + 0.5;
          vec2 dx = dFdx(uv) * 0.25, dy = dFdy(uv) * 0.25;
          vec3 c = texture2D(map, uv + dx + dy).rgb + texture2D(map, uv - dx + dy).rgb + texture2D(map, uv + dx - dy).rgb + texture2D(map, uv - dx - dy).rgb;
          float inside = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
          gl_FragColor = vec4(c * 0.25 * inside, 1.0);
        }`,
    })
    mat.show = img => {
      if (tex.image === img) return
      tex.image = img
      tex.needsUpdate = true
      const a = img.width / img.height
      mat.uniforms.fit.value.set(a >= aspect ? 1 : a / aspect, a >= aspect ? aspect / a : 1)
    }
    return mat
  }

  // ---------- drawing ----------

  /**
   * Fine grain over the finished frame, after tone mapping: one value per output pixel, a new pattern each frame from
   * the frame number. `amount` is the spread (0.035 is about 2% each way). draw(frame) runs after the scene is drawn.
   */
  function grain(r, { amount = 0.035 } = {}) {
    const cam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1)
    const uniforms = { amount: { value: amount }, offset: { value: new T.Vector2() }, scale: { value: r.userData?.scale ?? 1 } }
    // the blend adds a value and can't take one away, so the bright half is added and the dark half subtracted.
    // Alpha is left as it is: a subtracted alpha would let the page behind the canvas show through.
    const pass = (sign, equation) => {
      const m = new T.ShaderMaterial({
        uniforms,
        vertexShader: FS_VERT,
        fragmentShader: `uniform float amount; uniform vec2 offset; uniform float scale; ${HASH}
          void main() { float g = (hash12(floor(gl_FragCoord.xy / scale) + offset) - 0.5) * amount; gl_FragColor = vec4(vec3(max(${sign} * g, 0.0)), 1.0); }`,
        blending: T.CustomBlending, blendEquation: equation, blendSrc: T.OneFactor, blendDst: T.OneFactor,
        blendEquationAlpha: T.AddEquation, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor,
        depthTest: false, depthWrite: false, toneMapped: false,
      })
      const s = new T.Scene()
      const q = new T.Mesh(new T.PlaneGeometry(2, 2), m)
      q.frustumCulled = false
      s.add(q)
      return s
    }
    const up = pass('1.0', T.AddEquation)
    const down = pass('-1.0', T.ReverseSubtractEquation)
    return {
      draw(frame) {
        const rnd = seeded(frame * 7919 + 13)
        uniforms.offset.value.set(Math.floor(rnd() * 1024), Math.floor(rnd() * 1024))
        r.render(up, cam)
        r.render(down, cam)
      },
    }
  }

  /**
   * One straight push from `from` to `to` (camera positions) while the aim moves from `lookFrom` to `lookTo`, landing
   * at `cut`. The distance falls on a log curve, so the subject grows at an even rate; the move starts soft and speeds
   * up a little in its last moments, so a hard cut lands on a moving frame. place(t) sets the camera and returns the
   * progress 0..1.
   */
  function push(camera, { from, to, lookFrom, lookTo, cut, soft = 1.2, rush = 0.5, rushGain = 0.3 }) {
    const [P0, P1, L0, L1] = [from, to, lookFrom, lookTo].map(v => new T.Vector3(...v))
    const D0 = P0.distanceTo(L0)
    const D1 = P1.distanceTo(L1)
    // short shots keep the same shape: the soft start and the speed-up scale with the move
    const s0 = Math.min(soft, cut * 0.14)
    const r0 = Math.min(rush, cut * 0.06)
    const speed = t => (0.45 + 0.55 * smooth(0, s0, t)) * (1 + rushGain * smooth(cut - r0, cut, t))
    const integrate = t => { const n = Math.max(1, Math.round(t * 240)); const h = t / n; let s = 0; for (let i = 0; i < n; i++) s += speed((i + 0.5) * h) * h; return s }
    const total = integrate(cut)
    const look = new T.Vector3()
    return t => {
      const s = integrate(clamp(t, 0, cut)) / total
      const d = D0 * Math.pow(D1 / D0, s)
      const w = (D0 - d) / (D0 - D1)
      camera.position.lerpVectors(P0, P1, w)
      look.lerpVectors(L0, L1, w)
      camera.lookAt(look)
      camera.updateMatrixWorld()
      return s
    }
  }

  /** The clip's frames in the project (frames/f00000.png ...): frame n is shot time n / fps. */
  function frames({ count, fps, dir = 'frames' }) {
    const cache = new Map()
    const index = t => clamp(Math.round(t * fps), 0, count - 1)
    const load = n => {
      if (cache.has(n)) return cache.get(n)
      const img = new Image()
      img.src = `${dir}/f${String(n).padStart(5, '0')}.png`
      const p = img.decode().then(() => img)
      cache.set(n, p)
      if (cache.size > 8) cache.delete(cache.keys().next().value)
      return p
    }
    return { index, load }
  }

  /**
   * Draws on every seek: fn(t) returns a promise; seeks queue one behind the other and the engine waits for each.
   * A draw that fails fails its own seek only: the next one starts from a clean queue.
   */
  function onSeek(fn) {
    let chain = Promise.resolve()
    window.addEventListener('hf-seek', e => {
      const t = e.detail.time
      const run = chain.then(() => fn(t))
      chain = run.catch(() => {})
      e.detail.waitUntil(run)
    })
  }
  /** Setup the engine waits for before the first seek (shader compiles, the first frame). */
  function ready(key, promise) {
    window.__hf = window.__hf || {}
    window.__hf.buildReady = window.__hf.buildReady || {}
    window.__hf.buildReady[key] = promise
  }

  window.ThreeStage = { clamp, lerp, smooth, seeded, renderer, environment, lightRig, sweepRoom, contactShadow, plastic, satin, rubber, glass, emitter, halo, pixelScreen, grain, push, frames, onSeek, ready }
})()
