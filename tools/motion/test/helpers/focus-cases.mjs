// Focus props that exercise every move of the Focus scene: a camera glide, an underline drawn from kindAt, covers and
// blurs, a scroll switch, a change in the number of spot boxes, a ring, a pane dim, a lit start, a drift and the pop card.
// Shared by the parity test against the pinned scene (focus-move.test.mjs) and the HyperFrames page test (hf-focus.test.mjs).
export const target = (x, y, w = 400, h = 40) => ({ x, y, w, h })
export const cam = (s, tx, ty) => ({ s, tx, ty })
export const sample = (t, o = {}) => ({ t, target: target(700, 500), seen: true, cam: cam(1.6, -500, -400), blur: [], hide: [], ...o })

const POP = { image: 'p.png', at: 0.3, hold: 1, x: 0.7, y: 0.4, h: 0.4, tilt: -4 }

/** [label, props] pairs; props hold everything but the clip, the fit and the format. */
export const FOCUS_CASES = [
  ['glide', {
    seconds: 3, camFrom: cam(1.2, -100, -80), camAt: 0.2, camDur: 0.7, spot: 'match', kind: 'pass', kindAt: 1.1,
    samples: [sample(0, { blur: [target(10, 10, 300, 30)], hide: [{ ...target(10, 60, 300, 30), color: '#223344' }] }), sample(1.5, { blur: [target(10, 10, 300, 30)], hide: [target(10, 100, 300, 30)] })],
  }],
  ['scroll', {
    seconds: 3, spot: 'fail',
    samples: [sample(0, { spots: [target(700, 500), target(700, 560)] }), sample(1, { target: target(700, 420), switchAt: 0.83, spots: [target(700, 420)] }), sample(2, { target: target(700, 380), seen: false })],
  }],
  ['pane', { seconds: 2, drift: 0.05, samples: [sample(0, { cam: null, frame: target(100, 100, 900, 700), frameDim: 0.9 })] }],
  ['lit start', { seconds: 2, camFrom: cam(1.6, -500, -400), spot: 'ink', kind: 'fail', spotAt: -0.4, samples: [sample(0, { frame: target(100, 100, 900, 700) }), sample(1.2, { seen: false, frame: target(100, 120, 900, 700) })] }],
  ...[POP, { ...POP, x: 0.3 }, { ...POP, enter: 'rise', exit: 'fade' }, { ...POP, exit: 'slide-right' }].map(pop => [`pop ${JSON.stringify(pop)}`, { seconds: 2.5, pop, samples: [sample(0, { cam: null, target: null, seen: false })] }]),
]
