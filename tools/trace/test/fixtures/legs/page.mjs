// A stand-in page for the leg fixtures: the leg check reads only the shot's data, so the limbs and the drawing are empty.
export const keyed = (keys, t) => keys.findLast((k) => k.at <= t) ?? keys[0]
export const limbAt = () => ({ S: [0, 0], E: [0, 1], W: [0, 2], r: 0 })
export const draw = () => ''
