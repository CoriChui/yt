// Which engine draws a motion shot. HyperFrames draws every shot. An older list can still say "engine": "remotion"; that
// shot is drawn by HyperFrames too, with one printed note per run (render.mjs), and keys and hashes as a HyperFrames shot, so
// an approval made on the old render goes stale. Every reader of a shot's engine asks here. A value this file does not
// know is passed on as written: render.mjs refuses it with one sentence.

/** 'hyperframes' for a shot with no engine or the retired "remotion", otherwise the engine as written. */
export const shotEngine = (shot) => (shot?.engine === undefined || shot.engine === 'remotion' ? 'hyperframes' : shot.engine)

/** Whether HyperFrames draws the shot. */
export const isHfShot = (shot) => shotEngine(shot) === 'hyperframes'

/** Whether the shot still names the retired engine. */
export const namesRetiredEngine = (shot) => shot?.engine === 'remotion'

/** The one note a run prints for the shots that name the retired engine, or null when none does. */
export const retiredEngineNote = (shots) => {
  const names = shots.filter(namesRetiredEngine).map((s) => s.name)
  return names.length
    ? `note: ${names.join(', ')} say "engine": "remotion". Remotion is gone, so HyperFrames draws ${names.length === 1 ? 'it' : 'them'}; delete the engine line. The look is the 06 stage, and an approval made on the old render is stale.`
    : null
}
