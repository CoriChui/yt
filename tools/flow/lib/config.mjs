// The flow settings of a video: null when video.json has no "flow" (then every flow part stays silent), else the settings
// with their defaults. Caps are in the weighted units of yt tokens (docs/how-to/follow-the-flow.md).
export const DEFAULT_CAP = { between: 10_000_000, video: 150_000_000 }

const num = (v, d) => (Number.isFinite(v) && v > 0 ? v : d)

export function flowOf(config) {
  const f = config?.flow
  if (!f || typeof f !== 'object' || Array.isArray(f)) return null
  return {
    beats: typeof f.beats === 'string' && f.beats.trim() ? f.beats.trim() : null,
    drive: f.drive === true,
    cap: { between: num(f.cap?.between, DEFAULT_CAP.between), video: num(f.cap?.video, DEFAULT_CAP.video) },
  }
}
