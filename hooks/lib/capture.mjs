// The capture side of the guard hook, build mode in a video folder only. Final mode and other folders get nothing.
//   prompt     logs the owner's prompt (never a wrapped message from another session or agent), marks it waiting, and closes the open card (after-freeze when it changed)
//   pre-write  the first edit in a tracked path after a waiting prompt opens a card and freezes before
// Each returns one line for the agent's context, or null. Neither ever throws: a capture problem is a line, never a
// blocked prompt or edit. How-to: docs/how-to/capture-a-build.md.
import { existsSync, realpathSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'

import { isTracked } from '../../tools/capture/lib/freeze.mjs'
import { addLogRow, captureContext, closeCard, openCard } from '../../tools/capture/lib/flow.mjs'
import { appendPrompt, localIso, readState, takeLock, writeState } from '../../tools/capture/lib/store.mjs'

// A prompt the owner did not type: a message from another session or agent, a task notification, a system note.
// They come as a leading tag (<cross-session-message ...>, <teammate-message ...>, <task-notification>,
// <system-reminder>, or any tag whose name has a hyphen, which plain html never has), a [SYSTEM NOTIFICATION line,
// or a lead line like "Another ... session sent a message:" before the tag. Only the start counts: the owner's own
// words may mention a tag.
const WRAPPED_TAG = /^<\/?[a-z][a-z0-9]*(?:[-_][a-z0-9]+)+(?:[\s>\/]|$)/i
const KNOWN_TAG = /^<(?:cross-session-message|teammate-message|task-notification|system-reminder)\b/i
const LEAD_LINE = /^Another\b[^\n]{0,60}\bsent (?:a |you a )?message:?[ \t]*\n/i

export function isWrappedPrompt(words) {
  let s = String(words ?? '').trimStart()
  const lead = s.match(LEAD_LINE)
  if (lead) s = s.slice(lead[0].length).trimStart()
  return /^\[SYSTEM NOTIFICATION\b/i.test(s) || KNOWN_TAG.test(s) || WRAPPED_TAG.test(s)
}

function buildCx(ctx) {
  if (ctx?.kind !== 'video') return null
  const cx = captureContext(ctx.config, ctx.root)
  return cx.settings.mode === 'final' ? null : cx
}

// The real path of a file that may not exist yet: the nearest existing folder resolved, the rest kept.
function realish(p) {
  let dir = p
  const rest = []
  while (!existsSync(dir) && dirname(dir) !== dir) {
    rest.unshift(basename(dir))
    dir = dirname(dir)
  }
  try {
    return join(realpathSync(dir), ...rest)
  } catch {
    return p
  }
}

function tracked(file, cx) {
  if (isTracked(file, cx.settings.freeze, cx.root)) return true
  let root = cx.root
  try { root = realpathSync(cx.root) } catch {}
  return isTracked(realish(file), { ...cx.settings.freeze, paths: cx.settings.freeze.paths.map((p) => realish(resolve(root, p))) }, root)
}

const logProblem = (cx, card, side, error) => {
  try {
    addLogRow(cx.root, { what: `capture: the ${side}-freeze of ${card.id} failed (${error})`, fix: `yt freeze ${side} --card ${card.id}`, note: 'agent error' })
  } catch {}
}

export function capturePrompt(input, ctx, { lockWaitMs = 1000 } = {}) {
  let cx
  try {
    cx = buildCx(ctx)
    if (!cx) return null
    const words = String(input?.prompt ?? '')
    if (!words.trim() || isWrappedPrompt(words)) return null
    const at = localIso()
    const release = takeLock(cx.paths, { waitMs: lockWaitMs })
    try {
      appendPrompt(cx.paths, { at, words, session: input?.session_id ?? null })
      if (!release) return 'yt capture: the card lock stayed busy, so this prompt is logged but waits for no card. Run yt capture status.'
      const state = readState(cx.paths)
      const lines = []
      if (state.open) {
        const done = closeCard(cx, state.open)
        if (done?.error) {
          logProblem(cx, done.card, 'after', done.error)
          lines.push(`yt capture: card ${done.card.id} closed, but its after-freeze failed (${done.error}).`)
        } else if (done && !done.card.changed) {
          lines.push(`yt capture: card ${done.card.id} closed${done.changed ? ' with its after state frozen' : ' with nothing changed'}. It has no note yet: yt card note ${done.card.id} --changed "<what changed>" --show "<how to see it>".`)
        }
      }
      writeState(cx.paths, { pending: [...state.pending, { at, words }], open: null })
      return lines.length ? lines.join('\n') : null
    } finally {
      release?.()
    }
  } catch (e) {
    return `yt capture problem (the prompt goes on): ${e.message}. Run yt capture status.`
  }
}

export function capturePreWrite(filePath, ctx, { lockWaitMs = 500 } = {}) {
  try {
    const cx = buildCx(ctx)
    if (!cx || !filePath) return null
    if (!readState(cx.paths).pending.length) return null
    const target = resolve(ctx.cwd ?? ctx.root, filePath)
    if (!tracked(target, cx)) return null
    const release = takeLock(cx.paths, { waitMs: lockWaitMs })
    if (!release) return 'yt capture: the card lock was busy, so no card opened for this edit. If it starts a new change, run yt freeze before.'
    try {
      const state = readState(cx.paths)
      if (!state.pending.length) return null
      const { card, error } = openCard(cx, state.pending)
      writeState(cx.paths, { pending: [], open: card.id })
      if (error) {
        logProblem(cx, card, 'before', error)
        return `yt capture: card ${card.id} opened, but its before-freeze failed (${error}). The edit goes on. Logged in the scratchpad.`
      }
      return `yt capture: card ${card.id} opened for the owner's request and the before state is frozen. When the change is done: yt card note ${card.id} --changed "<what changed>" --show "<how to see it>".`
    } finally {
      release()
    }
  } catch (e) {
    return `yt capture problem (the edit goes on): ${e.message}. Run yt freeze before by hand.`
  }
}

