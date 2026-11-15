// How a pop card (Focus `pop`, a picture over the shot) comes in and goes, as plain numbers, so a test can
// check them without a renderer. enter 'rise': a soft fade and a short rise, eased. exit 'fade': a plain
// fade. exit 'slide-right': a plain slide off the right edge. The default pop (a spring scale in, a spin and
// slide out) stays in the Focus scene (hf/Focus). Distances are fractions of the frame height, so they hold at any frame size.

/** How far the card rises: 24 px on a 1080 high frame. */
export const RISE_FRAC = 24 / 1080
export const RISE_SEC = 0.3
export const FADE_OUT_SEC = 0.25
export const SLIDE_SEC = 0.4

const clamp01 = x => Math.min(1, Math.max(0, x))
const easeOutCubic = k => 1 - (1 - k) ** 3

/** The rise-in at time t (seconds in the shot): { opacity, dy } with dy a fraction of the frame height below its place. */
export function riseIn(pop, t) {
  const k = easeOutCubic(clamp01((t - pop.at) / RISE_SEC))
  return { opacity: k, dy: (1 - k) * RISE_FRAC }
}

/** The fade-out at time t: opacity 1 until at + hold, 0 from FADE_OUT_SEC later. */
export function fadeOut(pop, t) {
  return 1 - clamp01((t - pop.at - pop.hold) / FADE_OUT_SEC)
}

/** The time the card is fully gone, for a pop that fades out. */
export const fadeGoneAt = pop => pop.at + pop.hold + FADE_OUT_SEC

/** Pixels a sliding card travels to the right so the whole card has left a width x height frame (the card is taken as 1.2 times its height wide). */
export const slideGone = (pop, width, height) => width - pop.x * width + pop.h * height * 1.2

/** When a Doodle's exit starts, in seconds of the shot. With a `hold` it is at + hold; without one the exit ends with the shot (it starts `exitSec` before the end, never before the card has been up half a second), so the stage is never left empty. */
export const exitStart = (pop, seconds, exitSec) => (pop.hold === undefined ? Math.max(pop.at + 0.5, seconds - exitSec) : pop.at + pop.hold)
