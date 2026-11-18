// Reads the [frame, props] lists of kit HTML back, so tests check what a seek to any frame shows.
export const frameLists = (html) => [...html.matchAll(/data-frames="([^"]*)"/g)].map((m) => JSON.parse(m[1].replace(/&quot;/g, '"')))

/** Every element with a style and a frame list: { style, text, frames }. */
export function framed(html) {
  return [...html.matchAll(/<div style="([^"]*)" data-frames="([^"]*)">([^<]*)/g)].map((m) => ({ style: m[1], frames: JSON.parse(m[2].replace(/&quot;/g, '"')), text: m[3] }))
}

/** The props a list leaves in force at frame k (later entries win). */
export function stateAt(frames, k) {
  const out = {}
  for (const [f, p] of frames) if (f <= k) Object.assign(out, p)
  return out
}
