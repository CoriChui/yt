// Draws a pose into one Mug's parts (the ids mugMarkup writes). Browser only; called on every seek with a pose from
// poseAt, so it only sets attributes and keeps no state between calls.
import { eyeShapes, fmt, limbPath } from '../Dot/geom.js'
import { CANON, FILLED, MOUTHS, legPath, markSvg, shoePath } from './parts.mjs'

/** marks drawn on the face (they sink with a shrug); the rest are drawn in front of everything */
const FACE_MARKS = ['sweat', 'bags', 'shock']

/** The transform that puts the drawing's feet at design (x, y), the figure `size` design px tall. */
export function placeOf(pose) {
  const s = Math.round(pose.size / CANON.height * 1e4) / 1e4
  return `translate(${fmt(pose.x - CANON.feetX * s)} ${fmt(pose.y - CANON.feet * s + pose.bob * s)}) scale(${s})`
}

function eye(doc, id, side, pose) {
  const e = CANON.eyes[side], lid = pose.lids[side], p = pose.pupils[side], r = pose.pupilR
  const set = (part, k, v) => doc.getElementById(`${id}-${part}-${side}`).setAttribute(k, v)
  let white, rim, lidLine, cx = e.pupil.x + p.dx, cy
  if (lid === 'closed') {
    white = ''; lidLine = ''
    rim = `M${fmt(e.cx - 30)} ${fmt(e.cy + 16)} Q${fmt(e.cx)} ${fmt(e.cy + 32)} ${fmt(e.cx + 30)} ${fmt(e.cy + 16)}`
    cy = e.pupil.y
  } else if (lid === null) {
    // wide open: a smaller full circle, a little lower, pupil in its middle
    const o = CANON.openEye, s = eyeShapes({ cx: e.cx, cy: e.cy + o.dy, r: o.r, lid: null })
    white = s.white; rim = s.rim; lidLine = ''
    cx = e.cx + p.dx + 6; cy = e.cy + o.dy + p.dy
  } else {
    const s = eyeShapes({ cx: e.cx, cy: e.cy, r: e.r, lid })
    white = s.white; rim = s.rim; lidLine = s.lidLine
    cy = Math.max(lid + r + 1, e.pupil.y + p.dy)
  }
  set('eye', 'd', white); set('clipshape', 'd', white); set('rim', 'd', rim); set('lid', 'd', lidLine)
  set('pupil', 'cx', fmt(cx)); set('pupil', 'cy', fmt(cy)); set('pupil', 'r', fmt(r))
  set('pupil', 'visibility', lid === 'closed' ? 'hidden' : 'visible')
}

const show = (el, on) => el.setAttribute('visibility', on ? 'visible' : 'hidden')

export function drawMug(doc, id, pose, { boil = true } = {}) {
  const $ = part => doc.getElementById(`${id}-${part}`)
  doc.getElementById(id).setAttribute('transform', placeOf(pose))
  $('noise').setAttribute('seed', String(boil ? pose.boil : 7))
  // legs: the canonical block standing, the tubes and shoes walking
  show($('legs'), !pose.legs); show($('walk'), !!pose.legs)
  if (pose.legs) {
    for (const s of ['l', 'r']) {
      const g = pose.legs[s], d = legPath(CANON.walk.hip[s], g.knee, g.foot)
      $(`wleg-${s}-ink`).setAttribute('d', d); $(`wleg-${s}-fill`).setAttribute('d', d)
      $(`wshoe-${s}`).setAttribute('d', shoePath(g.foot, pose.legs.dir ?? 1))
    }
    // the front leg is drawn last
    const wl = $('wlegs'), front = pose.legs.front ?? 'r', back = front === 'l' ? 'r' : 'l'
    for (const s of [back, front]) { wl.appendChild($(`wleg-${s}`)); wl.appendChild($(`wshoe-${s}`)) }
  }
  for (const s of ['l', 'r']) {
    const a = pose.arms[s], d = limbPath(a.from, a.elbow, a.hand)
    $(`arm-${s}-ink`).setAttribute('d', d); $(`arm-${s}-fill`).setAttribute('d', d)
  }
  $('top').setAttribute('transform', `translate(0 ${fmt(pose.lift)})`)
  eye(doc, id, 'l', pose); eye(doc, id, 'r', pose)
  for (const s of ['l', 'r']) {
    $(`brow-${s}`).setAttribute('d', pose.brows[s])
    $(`brow-${s}`).setAttribute('transform', `translate(0 ${fmt(pose.browLift)})`)
  }
  const mouth = $('mouth')
  show(mouth, pose.mouth !== null)
  if (pose.mouth !== null) {
    mouth.setAttribute('d', MOUTHS[pose.mouth] ?? MOUTHS.deadpan)
    mouth.setAttribute('fill', FILLED.includes(pose.mouth) ? 'var(--c-ink)' : 'none')
  }
  const marks = [...new Set([...pose.marks, ...pose.extraMarks, ...(pose.steam.puff > 0 ? ['puff'] : [])])]
  // exhausted's sigh puff is the mug's: drawn beside it only while the mug is up
  const front = marks.filter(m => !FACE_MARKS.includes(m) && !(m === 'sigh' && pose.mugState === 'lowered'))
  $('marks').innerHTML = marks.filter(m => FACE_MARKS.includes(m)).map(markSvg).join('')
  const { dx, dy, rot } = pose.mugAt, drop = pose.mugDrop
  $('front-marks').innerHTML = front.map(markSvg).join('')
  $('front-marks').setAttribute('transform', `translate(${fmt(dx)} ${fmt(dy + drop)})`)
  $('mug').setAttribute('transform', `translate(${fmt(dx)} ${fmt(dy + drop)}) rotate(${fmt(rot)} ${CANON.mugAt.x} ${CANON.mugAt.y})`)
  const low = pose.mugState === 'lowered'
  show($('mug-up'), !low); show($('mug-bottom'), pose.mugState === 'tip'); show($('mug-lowered'), low)
  for (const s of ['l', 'r']) {
    const h = CANON.handsLowered[s]
    $(`hand-${s}`).setAttribute('transform', low ? `translate(${h.dx} ${h.dy})` : '')
  }
  show($('steam-up'), !low); show($('steam-lowered'), low)
  // the steam sways a little, on the pose steps
  const sway = Math.sin(pose.steam.phase * 2.3) * 3
  $(low ? 'steam-lowered' : 'steam-up').setAttribute('transform', `translate(${fmt(sway)} 0)`)
}
