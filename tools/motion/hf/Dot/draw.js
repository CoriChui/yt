// Draws a pose into one Dot's parts (the ids dotMarkup writes). Browser only; called on every seek with a pose from
// poseAt, so it only sets attributes and keeps no state between calls.
import { FINGER_WIDTH, handShape } from './hands.js'
import { eyeShapes, fmt, limbPath } from './geom.js'
import { CANON, FILLED, MOUTHS, PAD_PIC, REMOTE_PIC } from './parts.mjs'
import { KNOT } from './street-moves.js'

// the body's height in the canonical drawing (y 404 to 620) and the point between the feet (x 305, the ground line)
export const BODY_H = 216
export const FEET_X = 305

/** The transform that puts the canonical drawing's feet at design (x, y) with the body `size` design px tall. */
export function placeOf(pose) {
  const s = pose.size / BODY_H, k = Math.round(s * 1e4) / 1e4
  // a reflection is flipped about its own feet
  // spin (the fall, scene 8): the whole figure turned about its feet, in degrees
  const spin = pose.spin ? ` rotate(${fmt(pose.spin)} ${FEET_X} ${CANON.feet})` : ''
  // squeeze (the roll onto his edge, scene 9): the figure narrowed to this share of its width about its middle line
  const squeeze = pose.squeeze > 0 && pose.squeeze < 1 ? ` translate(${FEET_X} 0) scale(${fmt(pose.squeeze)} 1) translate(${-FEET_X} 0)` : ''
  // flatten (face down on the grate, scene 8): squashed down onto the ground line about drawing point (x, y), after the
  // spin, to k of its height and wider by half what it loses
  const f = pose.flatten, flat = f && f.k > 0 && f.k < 1 ? ` translate(${fmt(f.x)} ${fmt(f.y)}) scale(${fmt(1 + (1 - f.k) / 2)} ${fmt(f.k)}) translate(${fmt(-f.x)} ${fmt(-f.y)})` : ''
  if (pose.mirror) return `translate(${fmt(pose.x + FEET_X * s)} ${fmt(pose.y - CANON.feet * s)}) scale(${-k} ${k})` + squeeze + flat + spin
  return `translate(${fmt(pose.x - FEET_X * s)} ${fmt(pose.y - CANON.feet * s)}) scale(${k})` + squeeze + flat + spin
}

/** the boil's displacement: half the canonical drawing's 5, so the line wobbles without crawling */
export const BOIL_SCALE = 2.5

/** the point the top leans about: the middle of the body's foot, where the legs join */
export const LEAN_AT = { x: 305, y: 612 }
const turned = (pt, deg) => {
  const a = deg * Math.PI / 180, dx = pt.x - LEAN_AT.x, dy = pt.y - LEAN_AT.y
  return { x: LEAN_AT.x + dx * Math.cos(a) - dy * Math.sin(a), y: LEAN_AT.y + dx * Math.sin(a) + dy * Math.cos(a) }
}

const mix = (a, b, u) => a + (b - a) * u
/** Where the side view puts a point drawn facing right, for a Dot facing `facing`, `u` of the way round. */
const sideward = (front, sideRight, facing, u) => ({ x: mix(front.x, facing < 0 ? 610 - sideRight.x : sideRight.x, u), y: mix(front.y, sideRight.y, u) })

/** A brow's transform: its shift (a turned Dot) and its tilt about the middle of its own stroke. `tilt` is in degrees,
 *  positive drops the inner end (the right end of the left brow, the left end of the right one). '' when there is
 *  neither, so a level brow is drawn exactly as it always was. */
export function browTransform(d, side, tilt, shift) {
  const parts = []
  if (shift) parts.push(`translate(${fmt(shift.x)} ${fmt(shift.y)})`)
  if (tilt) {
    const n = (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number)
    const xs = n.filter((_, i) => i % 2 === 0), ys = n.filter((_, i) => i % 2 === 1)
    const mid = a => (Math.min(...a) + Math.max(...a)) / 2
    parts.push(`rotate(${fmt(side === 'l' ? tilt : -tilt)} ${fmt(mid(xs))} ${fmt(mid(ys))})`)
  }
  return parts.join(' ')
}

// the body as an ellipse (middle 305 512, 117 by 113) cut along x = 305 + side * c
function domeBody(c, side) {
  const x = 305 + side * c, h = 113 * Math.sqrt(1 - (c / 117) ** 2)
  return `M${fmt(x)} ${fmt(512 - h)} A117 113 0 1 ${side < 0 ? 1 : 0} ${fmt(x)} ${fmt(512 + h)} Z`
}

export function drawDot(doc, id, pose, { boil = true } = {}) {
  const el = part => doc.getElementById(`${id}-${part}`)
  const set = (part, attr, value) => { const e = el(part); if (e) e.setAttribute(attr, value) }
  doc.getElementById(id).setAttribute('transform', placeOf(pose))
  // a TV Dot outside its channel's windows (scene.mjs wraps it only when it has them)
  doc.getElementById(`${id}-wrap`)?.setAttribute('display', pose.hidden ? 'none' : 'inline')
  // the front parts drawn again over a layer over this Dot (scene.mjs foreMarkup)
  doc.getElementById(`${id}-fore`)?.setAttribute('transform', placeOf(pose))
  set('noise', 'seed', String(pose.boil))
  const map = doc.getElementById(`${id}-boil`)?.querySelector('feDisplacementMap')
  if (map) map.setAttribute('scale', boil ? String(BOIL_SCALE) : '0')

  const stage = pose.melt < 0.25 ? null : pose.melt < 0.75 ? CANON.melt.half : CANON.melt.full
  const full = stage === CANON.melt.full
  const lean = stage ? 0 : pose.lean ?? 0
  const u = stage ? 0 : pose.turn ?? 0, f = pose.facing ?? 1, SIDE = CANON.side
  const peekView = !stage && pose.view === 'rear' && u > 0
  // peeking from behind, the front eye sits on the body's edge, about half of it showing
  const PEEK = { x: 396, y: 486 }
  // part turned it comes in from out past the edge (PEEK_OUT, cut away by the body clip; out for any turn under 0.6), never across the back of the head
  // (owner note 2026-11-28: an eye showed in the mirror as he turned back to front)
  const PEEK_OUT = { x: 480, y: 486 }, sideX = x => (f < 0 ? 610 - x : x)
  const shift = side => {
    const e = CANON.eyes[side]
    const at = peekView && side === 'r' ? { x: mix(sideX(PEEK_OUT.x), sideX(PEEK.x), Math.min(1, Math.max(0, (u - 0.6) / 0.4))), y: PEEK.y } : sideward({ x: e.cx, y: e.cy }, SIDE.eyes[side], f, u)
    return { x: at.x - e.cx, y: at.y - e.cy }
  }
  const mouthAt = sideward(CANON.mouthAt, SIDE.mouth, f, u)
  set('top', 'transform', `translate(0 ${fmt(stage ? 0 : pose.lift)})` + (lean ? ` rotate(${fmt(lean)} ${LEAN_AT.x} ${LEAN_AT.y})` : ''))
  // on the pad, the hands go with the body when it leans (he steers with his whole body, scene 6)
  const onPad = pose.holding === 'pad' && !stage
  const heldArms = onPad && lean ? Object.fromEntries(['l', 'r'].map(k => { const a = pose.arms[k], lift = q => ({ x: q.x, y: q.y + (pose.lift ?? 0) })
    return [k, { ...a, elbow: lift(turned(a.elbow, lean)), hand: lift(turned(a.hand, lean)) }] })) : pose.arms
  const view = stage ? 'front' : pose.view ?? 'front', tie = pose.tie !== false
  // dome (face down on the grate, scene 8, pose sheet 08 #6): the body cut flat along a chord pose.dome from its middle,
  // on the side that lies on the ground once spun, the rest round
  const domed = !stage && pose.dome > 0 && pose.dome < 117 ? domeBody(pose.dome, (pose.spin ?? 0) < 0 ? -1 : 1) : null
  set('body', 'd', domed ?? (stage ? stage.body : view === 'edge' ? CANON.edge.body : CANON.body))
  set('face', 'transform', stage ? stage.face : '')
  // from behind and turned (a walk seen in a mirror, owner note 2026-11-26): only the eye and brow he faces with show,
  // pushed round to the body's edge and cut by it
  const peek = view === 'rear' && u > 0
  set('face', 'visibility', view === 'front' || peek ? 'visible' : 'hidden')
  set('face', 'clip-path', peek ? `url(#${id}-bodyclip)` : 'none')
  // inherit, never visible: a child's own visible would win over the face group's hidden (owner note 2026-11-26)
  set('mouth', 'visibility', peek ? 'hidden' : 'inherit')
  for (const side of ['l', 'r']) for (const part of ['eye', 'pupil', 'rim', 'lid', 'brow']) set(`${part}-${side}`, 'visibility', peek && side === 'l' ? 'hidden' : 'inherit')
  const neckX = mix(FEET_X, f < 0 ? 610 - SIDE.neck.cx : SIDE.neck.cx, u), neckS = mix(1, SIDE.neck.sx, u)
  set('neck', 'transform', stage?.neck ?? (u ? `translate(${fmt(neckX)} 0) scale(${fmt(neckS)} 1) translate(-${FEET_X} 0)` : ''))
  set('mouth', 'transform', u ? `translate(${fmt(mouthAt.x - CANON.mouthAt.x)} ${fmt(mouthAt.y - CANON.mouthAt.y)})` : '')
  { const m = shift('l'); set('marks', 'transform', u ? `translate(${fmt(m.x)} ${fmt(m.y)})` : '') }
  set('neck', 'visibility', full || view !== 'front' ? 'hidden' : 'visible')
  // its own visibility, which wins over the neck group's in SVG, so it follows the neck too
  set('mud', 'visibility', pose.mud && view === 'front' && !full ? 'visible' : 'hidden')
  set('tie', 'visibility', tie && !full && view === 'front' ? 'visible' : 'hidden')
  // crooked, swinging or flying (scenes 7-8): the tie turned about its knot
  set('tie', 'transform', pose.tieTilt ? `rotate(${fmt(pose.tieTilt)} ${KNOT.x} ${KNOT.y})` : '')
  // the collar goes with the tie (owner note 2026-11-26): none before he puts it on; inherit, so the neck group still rules
  set('collar', 'visibility', tie ? 'inherit' : 'hidden')
  set('tie-flat', 'd', !tie ? '' : full ? stage.tie : view === 'edge' ? CANON.edge.tie : view === 'down' && !pose.spin ? CANON.down.tie : '')  // lying along the ground (spin), the tie is under him
  const props = stage ? {} : pose.props ?? {}
  const ps = stage ? null : pose.propsShift
  for (const k of ['fill', 'ink', 'line']) {
    set(`props-${k}`, 'd', props[k] ?? '')
    // from behind, a prop that shows (the comb) is mirrored about the body's middle, like the arm that holds it
    const mirror = !stage && pose.propsMirror ? 'translate(610 0) scale(-1 1)' : ''
    set(`props-${k}`, 'transform', [ps ? `translate(${fmt(ps.dx)} ${fmt(ps.dy)})` : '', mirror].filter(Boolean).join(' '))
  }
  set('marks', 'd', peekView ? '' : pose.marks ?? '')
  set('extras', 'd', stage ? '' : pose.extras ?? '')
  for (const side of ['l', 'r']) {
    const e = CANON.eyes[side], d = shift(side)
    const s = eyeShapes({ ...e, cx: e.cx + d.x, cy: e.cy + d.y, r: pose.radii?.[side] ?? e.r, lid: pose.lids[side] === null ? null : pose.lids[side] + d.y })
    set(`eye-${side}`, 'd', s.white)
    set(`clipshape-${side}`, 'd', s.white)
    set(`rim-${side}`, 'd', s.rim)
    set(`lid-${side}`, 'd', s.lidLine)
    set(`pupil-${side}`, 'cx', fmt(e.pupil.x + pose.pupils[side].dx + d.x))
    set(`pupil-${side}`, 'cy', fmt(e.pupil.y + pose.pupils[side].dy + d.y))
    set(`brow-${side}`, 'd', pose.brows[side])
    set(`brow-${side}`, 'transform', browTransform(pose.brows[side], side, pose.browTilt?.[side] ?? 0, u ? d : null))

    const arm = CANON.arms[side], a = heldArms[side], leg = CANON.legs[side], g = pose.legs[side]
    if (full) {
      for (const k of ['arm', 'hand', 'leg', 'foot', 'arm-front', 'hand-front', 'palm', 'fingers', 'palm-front', 'fingers-front']) set(`${k.replace('-front', '')}-${side}${k.endsWith('-front') ? '-front' : ''}`, 'd', '')
    } else if (stage) {
      // half melted: the drawn limbs of the sheet, hands hanging, feet where they stood
      const sa = stage.arms[side], sl = stage.legs[side]
      set(`arm-${side}`, 'd', limbPath(sa.from, sa.bend, sa.to))
      set(`hand-${side}`, 'd', '')
      set(`arm-${side}-front`, 'd', '')
      set(`hand-${side}-front`, 'd', '')
      for (const k of ['palm', 'fingers']) { set(`${k}-${side}`, 'd', ''); set(`${k}-${side}-front`, 'd', '') }
      set(`leg-${side}`, 'd', limbPath(sl.from, sl.bend, sl.to))
      set(`foot-${side}`, 'd', `M${fmt(sl.to.x)} ${fmt(sl.to.y)} l${leg.toe.x} ${leg.toe.y}`)
    } else {
      // shoulders (the thin edge view, scene 9): where the arms start, in place of the front's
      const sh = pose.shoulders?.[side] ?? turned(sideward(arm.from, SIDE.arms[side], f, u), lean)
      const from = { x: sh.x, y: sh.y + pose.lift }
      // an arm from an expression's sheet is drawn exactly as the sheet draws it (hand marks included)
      let armD = a.path ?? limbPath(from, a.elbow, a.hand)
      const handD = !a.path && a.hook ? `M${fmt(a.hand.x)} ${fmt(a.hand.y)} ${CANON.hook}` : ''
      const over = pose.armsFront?.[side] === true
      // hands with fingers (the hands prop): drawn at the arm's end along its last bend, in place of the hook
      // a sheet's own arm (path) is drawn as the plain limb through its elbow and hand, so its hook marks go
      const fingered = !!pose.hands
      if (fingered && a.path) armD = limbPath(from, a.elbow, a.hand)
      // handAngle (a palm flat on the ground, scene 9): the way the hand points, in degrees, in place of along the arm's end
      const handDeg = typeof pose.handAngle?.[side] === 'number' ? pose.handAngle[side] : pose.grips?.[side] === 'wrap' ? (side === 'l' ? 0 : 180) : Math.atan2(a.hand.y - a.elbow.y, a.hand.x - a.elbow.x) * 180 / Math.PI
      const shape = fingered ? handShape(pose.hands, pose.grips?.[side] ?? 'rest', a.hand, handDeg, side === 'l', pose.handScale ?? 1, pose.fingerLift?.[side]) : { palm: '', fingers: '' }
      const handOut = fingered ? '' : handD
      set(`arm-${side}`, 'd', over ? '' : armD)
      set(`hand-${side}`, 'd', over ? '' : handOut)
      set(`arm-${side}-front`, 'd', over ? armD : '')
      set(`hand-${side}-front`, 'd', over ? handOut : '')
      for (const sfx of ['', '-front']) {
        const here = (sfx === '-front') === over
        set(`palm-${side}${sfx}`, 'd', here ? shape.palm : '')
        set(`fingers-${side}${sfx}`, 'd', here ? shape.fingers : '')
        if (fingered) set(`fingers-${side}${sfx}`, 'stroke-width', fmt(FINGER_WIDTH[pose.hands] * (pose.line ?? 1) * (pose.grips?.[side] === 'wrap' ? 1.45 : 1)))
      }
      const toe0 = g.toe ?? { x: mix(leg.toe.x, f * SIDE.toe.x, u), y: mix(leg.toe.y, SIDE.toe.y, u) }, fs = pose.footScale ?? 1, toe = { x: toe0.x * fs, y: toe0.y * fs }
      set(`leg-${side}`, 'd', limbPath(g.hip ?? sideward(leg.from, SIDE.hips[side], f, u), g.knee, g.foot))
      set(`foot-${side}`, 'd', `M${fmt(g.foot.x)} ${fmt(g.foot.y)} l${fmt(toe.x)} ${fmt(toe.y)}`)
    }
  }
  set('mouth', 'd', MOUTHS[pose.mouth] ?? MOUTHS.neutral)
  set('mouth', 'fill', FILLED.includes(pose.mouth) ? 'var(--c-ink)' : 'none')

  // the held pictures (scenes 5-6): the remote along the forearm, held REMOTE_PIC.grip of the way back; the pad between the hands
  const rpic = el('remote-pic')
  if (rpic) {
    const a = pose.arms.r, deg = typeof pose.remoteRot === 'number' ? pose.remoteRot : Math.atan2(a.hand.y - a.elbow.y, a.hand.x - a.elbow.x) * 180 / Math.PI
    rpic.setAttribute('visibility', pose.holding === 'remote' && pose.remotePic && !stage ? 'visible' : 'hidden')
    rpic.setAttribute('transform', `translate(${fmt(a.hand.x)} ${fmt(a.hand.y)}) rotate(${Math.round(deg * 100) / 100})`)
  }
  const pad = el('pad')
  if (pad) {
    const l = heldArms.l.hand, r = heldArms.r.hand, deg = Math.atan2(r.y - l.y, r.x - l.x) * 180 / Math.PI
    pad.setAttribute('visibility', onPad ? 'visible' : 'hidden')
    pad.setAttribute('transform', `translate(${fmt((l.x + r.x) / 2)} ${fmt((l.y + r.y) / 2 + PAD_PIC.drop)}) rotate(${Math.round(deg * 100) / 100})`)
  }
  const remote = el('remote')
  if (remote) {
    const h = pose.arms.r.hand
    remote.setAttribute('visibility', pose.holding === 'remote' && !pose.remotePic && !stage ? 'visible' : 'hidden')
    remote.setAttribute('transform', `translate(${fmt(h.x - CANON.remote.hand.x)} ${fmt(h.y - CANON.remote.hand.y)})`)
  }

  const m = pose.mug
  const mug = el('mug')
  if (mug) {
    // half melted, the hand that held the mug hangs empty; the mug is set down when the puddle forms
    const shown = m.visible && pose.holding !== 'nothing' && !(stage && !full)
    mug.setAttribute('visibility', shown ? 'visible' : 'hidden')
    // the sip draws the mug over the face; otherwise it sits behind the body, as on the sheets
    const fig = el('figure'), top = el('top')
    if (fig && top) { if (m.front) fig.appendChild(mug); else if (mug.nextSibling !== top) fig.insertBefore(mug, top) }
    const hand = pose.arms.r.hand
    const dx = (m.held ? hand.x - CANON.mug.hand.x : 0) + m.dx
    const dy = (m.held ? hand.y - CANON.mug.hand.y : 0) + m.dy
    mug.setAttribute('transform', `translate(${fmt(dx)} ${fmt(dy)}) rotate(${fmt(m.rot)} 464 433)`)
    set('mug-steam', 'visibility', shown && m.steam ? 'visible' : 'hidden')
    set('fore-mug', 'display', shown && m.front ? 'inline' : 'none')
  }
}
