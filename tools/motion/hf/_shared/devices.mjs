// The 06 Test run devices from ep1, the node side: plain HTML whose times are data-* attributes kit-browser.mjs already
// schedules (data-tween, data-show-at). Every colour is a look variable. workspace/features/06-devices/spec.md.
//   the section rules: a full-width pair of double dashed rules, top and bottom, printed once a section
//   a dot leader: a label, dots that race right, the value that snaps in at their end
//   the F row: fail marks that tick in one after another
//   the owner's block cursor: the owner's mark only, optionally blinking
import { esc } from './stage.mjs'

const attr = v => JSON.stringify(v).replace(/"/g, '&quot;')
const r3 = v => Math.round(v * 1000) / 1000

/** The rules in design units (ep1's 4K numbers halved) and their times in seconds. */
export const RULES = Object.freeze({ left: 50, width: 1820, top: 11, bottom: 1059, line: 2.5, gap: 5, dash: 11, space: 5, at: 0.05, print: 0.4, retract: 0.35, clear: 0.1 })

/**
 * The pair of rules of a section's first shot: printed left to right from RULES.at, held, then retracted (the left end
 * leaves first) so they are gone RULES.clear before the shot ends. A shot too short to hold them retracts right after printing.
 */
export function rulesHtml(seconds) {
  const R = RULES
  const out = r3(Math.max(R.at + R.print, seconds - R.clear - R.retract))
  const dashes = `repeating-linear-gradient(90deg, var(--c-dim) 0 ${R.dash}px, transparent ${R.dash}px ${R.dash + R.space}px)`
  const background = `${dashes} 0 0 / 100% ${R.line}px no-repeat, ${dashes} 0 ${R.line + R.gap}px / 100% ${R.line}px no-repeat`
  const tween = attr([
    { at: R.at, dur: R.print, ease: 'linear', from: { clipPath: 'inset(0 100% 0 0)' }, to: { clipPath: 'inset(0 0% 0 0)' } },
    { at: out, dur: R.retract, ease: 'wipe', from: { clipPath: 'inset(0 0% 0 0)' }, to: { clipPath: 'inset(0 0% 0 100%)' } },
  ])
  const rule = top => `<div class="tr-rule" data-tween="${tween}" style="position:absolute;left:${R.left}px;top:${top}px;width:${R.width}px;height:${2 * R.line + R.gap}px;background:${background};clip-path:inset(0 100% 0 0);pointer-events:none;z-index:60"></div>`
  return rule(R.top) + rule(R.bottom)
}

/** The leader's times: the dots start this long after the label's last word, and race for `dur`. */
export const LEADER = Object.freeze({ after: 0.05, dur: 0.3 })
/** The colours a leader's value takes, each a look variable: the number colour, pass, fail, ink and accent. */
export const VALUE_TONES = Object.freeze({ number: '--num', match: '--c-match', fail: '--c-fail', ink: '--c-ink', accent: '--c-accent' })

/** When a leader's dots start and its value snaps in, from the start of the label's last word. */
export const leaderTimes = lastWordAt => {
  const dots = r3(lastWordAt + LEADER.after)
  return { dots, value: r3(dots + LEADER.dur) }
}

/**
 * The inside of a leader row: the label (`label`, HTML of its words), the dots and the value. The row itself is a flex row
 * the caller styles (`LEADER_ROW`). `after` is HTML put after the value (the owner's cursor).
 */
export function leaderHtml({ label, value, tone = 'number', lastWordAt, after = '' }) {
  const t = leaderTimes(lastWordAt)
  const dots = attr([{ at: t.dots, dur: LEADER.dur, ease: 'wipe', from: { clipPath: 'inset(0 100% 0 0)' }, to: { clipPath: 'inset(0 0% 0 0)' } }])
  return [
    `<span class="tr-l">${label}</span>`,
    `<span class="tr-d" data-tween="${dots}" style="flex:1 1 0;min-width:1em;height:.14em;align-self:center;background:radial-gradient(circle at 50% 50%, var(--c-dim) 0 .065em, transparent .075em) 0 0 / .5em 100% repeat-x;clip-path:inset(0 100% 0 0)"></span>`,
    `<span class="tr-v" data-show-at="${t.value}" style="color:var(${VALUE_TONES[tone]})">${esc(value)}</span>`,
    after,
  ].join('')
}
/** The style a leader row adds to its line: one row, the three parts on one baseline. */
export const LEADER_ROW = ['display:flex', 'align-items:baseline', 'gap:.35em', 'white-space:nowrap']

/** Seconds between two F marks, and the most marks a row takes. */
export const FAIL_STEP = 0.08
export const MAX_FAILS = 20

/** `count` F marks in the fail colour, mark i showing at `at + i * FAIL_STEP`. */
export function failRowHtml(count, at) {
  return Array.from({ length: count }, (_, i) => `<span class="tr-f" data-show-at="${r3(at + i * FAIL_STEP)}" style="color:var(--c-fail)">F</span>`).join('')
}
/** The style an F row adds to its line. */
export const FAIL_ROW = ['display:flex', 'gap:.5em', 'white-space:nowrap']

/** What a line with the cursor adds to the text it is laid out as: two characters of room after a space. */
export const OWNER_ROOM = ' ##'

/** How the cursor blinks: on and off every `half` seconds, ending on, steady from `steadyBefore` seconds before the shot ends. */
export const BLINK = Object.freeze({ half: 0.3, steadyBefore: 0.5 })

/**
 * The owner's block cursor, on from `at`; with `blink` it goes off and on every BLINK.half seconds and ends on, steady for
 * the last BLINK.steadyBefore seconds of the shot. The owner's mark only: a deliberate mark of the owner's own decision or words.
 */
export function ownerMarkHtml({ at, blink = false, seconds }) {
  const sets = [{ at, set: { opacity: 1 } }]
  if (blink) {
    let on = true
    for (let t = at + BLINK.half; t < seconds - BLINK.steadyBefore - 1e-9; t += BLINK.half) {
      on = !on
      sets.push({ at: r3(t), set: { opacity: on ? 1 : 0 } })
    }
    if (!on) sets.push({ at: r3(Math.max(at, seconds - BLINK.steadyBefore)), set: { opacity: 1 } })
  }
  // the holder takes no width, so the cursor stays on its word's row and never wraps alone (the line's layout leaves it
  // room: OWNER_ROOM)
  return `<span class="owner-at" style="display:inline-block;width:0;white-space:nowrap"><span class="owner-mark" data-tween="${attr(sets)}" style="display:inline-block;width:.5em;height:.72em;margin-left:.25em;background:var(--owner);opacity:0"></span></span>`
}

const isPlain = v => v && typeof v === 'object' && !Array.isArray(v)

/**
 * What is wrong with an `ownerMark` prop, as sentences. On Card and Lines (`lines` is the number of lines) it is true or
 * { line, blink }; on a Quote (`lines` null) true or { blink }. false or undefined is no mark.
 */
export function ownerMarkProblems(v, lines) {
  if (v === undefined || v === false || v === true) return []
  const quote = lines === null
  if (!isPlain(v) || (quote && v.line !== undefined)) return [quote ? 'ownerMark is true, or { "blink": true } (it sits after the quote)' : 'ownerMark is true, or { "line": <index>, "blink": true }']
  const out = []
  if (v.line !== undefined && !(Number.isInteger(v.line) && v.line >= 0 && v.line < lines)) out.push(`ownerMark.line is the index of one of the lines (0 to ${lines - 1})`)
  if (v.blink !== undefined && typeof v.blink !== 'boolean') out.push('ownerMark.blink is true or false')
  return out
}

/** The owner mark a shot asks for, as { line, blink } (line defaults to the last of `lines`), or null for none. */
export function ownerMarkOf(v, lines = 1) {
  if (v === undefined || v === false) return null
  const o = isPlain(v) ? v : {}
  return { line: o.line ?? lines - 1, blink: o.blink === true }
}
