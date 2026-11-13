// The "crt-grey" device: a small grey CRT set (the channel-3d entry's shape and proportions) dressed in the stage's
// surfaces (moulded plastic, glass, rubber). Loaded in the page after three-stage.js. Units are metres; the set
// stands on the floor (y = 0) with its front face at z = Z0, facing +z.
window.Devices = window.Devices || {}
window.Devices['crt-grey'] = function (T, S, { led = '#00cc66' } = {}) {
  const FEET = 0.07, BW = 1.3, BH = 1.0, BD = 0.34
  const BY = FEET + BH / 2 // body centre height
  const Z0 = BD / 2 // front face
  const SW = 0.768, SH = 0.72 // the screen, 16:15 like a home console picture
  const SX = -0.155, SY = BY + 0.02 // screen centre

  const body = S.plastic({ color: '#4a4c52' })
  const bezel = S.satin('#1d1d20', 0.42)
  const tube = S.satin('#141517', 0.5)
  const knob = S.satin('#1d1d20', 0.42)
  const cap = S.satin('#3a3c42', 0.45)
  const slot = S.rubber('#0e0f10')
  const foot = S.rubber()

  const tv = new T.Group()
  const add = (geo, mat, x, y, z, shadow = true) => {
    const m = new T.Mesh(geo, mat)
    m.position.set(x, y, z)
    m.castShadow = shadow
    m.receiveShadow = true
    tv.add(m)
    return m
  }
  // front shell
  add(new T.RoundedBoxGeometry(BW, BH, BD, 6, 0.055), body, 0, BY, 0)
  // the back tapers: flat bottom, the top and sides come in
  {
    const g = new T.BoxGeometry(1, 1, 1)
    const p = g.attributes.position
    for (let i = 0; i < p.count; i++) {
      const k = p.getZ(i) + 0.5 // 1 at the front, 0 at the back
      const halfW = (0.72 + (1.18 - 0.72) * k) / 2
      const top = 0.62 + (0.98 - 0.62) * k
      p.setX(i, Math.sign(p.getX(i)) * halfW)
      p.setY(i, p.getY(i) > 0 ? top : FEET + 0.03)
      p.setZ(i, -0.82 + (0.82 - BD / 2 + 0.01) * k)
    }
    g.computeVertexNormals()
    add(g, body, 0, 0, 0)
  }
  // slim bezel: a rounded ring around the screen
  const roundRect = (shape, w, h, r) => {
    const x = -w / 2, y = -h / 2
    shape.moveTo(x + r, y); shape.lineTo(x + w - r, y); shape.quadraticCurveTo(x + w, y, x + w, y + r)
    shape.lineTo(x + w, y + h - r); shape.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
    shape.lineTo(x + r, y + h); shape.quadraticCurveTo(x, y + h, x, y + h - r)
    shape.lineTo(x, y + r); shape.quadraticCurveTo(x, y, x + r, y)
    return shape
  }
  {
    const outer = roundRect(new T.Shape(), SW + 0.085, SH + 0.085, 0.06)
    outer.holes.push(roundRect(new T.Path(), SW + 0.004, SH + 0.004, 0.035))
    add(new T.ExtrudeGeometry(outer, { depth: 0.022, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 3, curveSegments: 16 }), bezel, SX, SY, Z0 - 0.004)
    // the dark tube around the glass edge
    add(new T.PlaneGeometry(SW + 0.03, SH + 0.03), tube, SX, SY, Z0 + 0.001, false)
  }
  // the screen: a gentle bulge carrying the real frames, and the glass a hair in front of it
  const bulged = lift => {
    const g = new T.PlaneGeometry(SW, SH, 48, 45)
    const p = g.attributes.position
    for (let i = 0; i < p.count; i++) {
      const nx = p.getX(i) / (SW / 2), ny = p.getY(i) / (SH / 2)
      p.setZ(i, lift + 0.02 * (1 - nx * nx * 0.85) * (1 - ny * ny * 0.85))
    }
    g.computeVertexNormals()
    return g
  }
  const screen = S.pixelScreen({ aspect: SW / SH })
  add(bulged(0), screen, SX, SY, Z0 + 0.006, false)
  const glass = S.glass()
  const glassMesh = add(bulged(0.004), glass, SX, SY, Z0 + 0.006, false)
  glassMesh.renderOrder = 2
  glassMesh.receiveShadow = false
  // the right panel: two knobs, a speaker grille, the power light and a button
  const PX = 0.47
  ;[[BY + 0.25, 0.6], [BY + 0.03, -1.1]].forEach(([y, ang]) => {
    add(new T.CylinderGeometry(0.085, 0.085, 0.01, 48), knob, PX, y, Z0 + 0.003).rotation.x = Math.PI / 2
    add(new T.CylinderGeometry(0.06, 0.066, 0.055, 48), knob, PX, y, Z0 + 0.03).rotation.x = Math.PI / 2
    add(new T.CylinderGeometry(0.05, 0.05, 0.004, 48), cap, PX, y, Z0 + 0.058, false).rotation.x = Math.PI / 2
    add(new T.BoxGeometry(0.008, 0.036, 0.004), knob, PX + Math.sin(ang) * 0.025, y + Math.cos(ang) * 0.025, Z0 + 0.061, false).rotation.z = -ang
  })
  for (let i = 0; i < 5; i++) add(new T.BoxGeometry(0.2, 0.012, 0.01), slot, PX, BY - 0.15 - i * 0.034, Z0 + 0.001, false)
  const LX = PX - 0.075, LY = BY - 0.39
  add(new T.CylinderGeometry(0.013, 0.013, 0.012, 24), S.emitter(led), LX, LY, Z0 + 0.004, false).rotation.x = Math.PI / 2
  const glow = S.halo(led, 0.08)
  glow.position.set(LX, LY, Z0 + 0.018)
  tv.add(glow)
  add(new T.BoxGeometry(0.07, 0.03, 0.014), knob, PX + 0.04, LY, Z0 + 0.005, false)
  // short feet
  ;[[-0.5, 0.06], [0.5, 0.06], [-0.3, -0.66], [0.3, -0.66]].forEach(([x, z]) => add(new T.CylinderGeometry(0.045, 0.05, FEET, 24), foot, x, FEET / 2, z))

  return {
    group: tv,
    screen,
    /** the glass material: glass.fade(k) scales its reflections */
    glass,
    /** the middle of the screen's face, where the push lands */
    screenCentre: new T.Vector3(SX, SY, Z0 + 0.02),
    /** the middle of the set and its footprint on the floor, for the lights and the contact shadow */
    centre: new T.Vector3(0, BY, -0.33),
    footprint: { x: 0, z: -0.33, width: 1.75, depth: 1.35 },
  }
}
