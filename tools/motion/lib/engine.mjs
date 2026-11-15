// Which engine draws a motion shot. A shot with no `engine` is drawn by HyperFrames; only an explicit "remotion" is drawn
// by Remotion (the way back until Remotion is removed). Every reader of a shot's engine asks here, so the default lives in
// one place. A value this file does not know is passed on as written: render.mjs refuses it with one sentence.

/** 'hyperframes' for a shot with no engine, otherwise the engine as written. */
export const shotEngine = (shot) => shot?.engine ?? 'hyperframes'

/** Whether HyperFrames draws the shot. */
export const isHfShot = (shot) => shotEngine(shot) === 'hyperframes'
