// short-overlay-missing: a Short's text block (its captions overlay, track V2) is designed type. The Short once inherited the
// long video's captions.overlay false, the build passed --no-captions, and the text never reached Resolve while the review
// copies, which burn it in, looked right. A Short's timeline must not be built without the overlay unless shorts.captions.overlay
// says off. A missing captions.json is not judged here: yt build makes it in the captions step before the timeline.

/**
 * The problem text when a Short's timeline has no text overlay and the Short did not turn it off, else null.
 * config: the list's config (config.short is set for a Short); noCaptions: the build asked for none; captions: the overlay
 * the timeline got (null for none).
 */
export function shortOverlayProblem({ config, noCaptions, captions }) {
  if (!config?.short) return null
  if (config.shorts?.captions?.overlay === false) return null
  if (captions) return null
  if (!noCaptions) return null
  return "short-overlay-missing: this Short's timeline would have no text overlay on V2 (the build passed --no-captions). A Short keeps its text overlay unless shorts.captions.overlay is false; fix the setting"
}
