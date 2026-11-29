#!/usr/bin/env node
// yt freeze before [--card R3]   freeze the tracked paths now as a card's before state. With no --card it opens a
//                                card from the owner's waiting prompts (for an edit the hooks cannot see, like a
//                                shell edit); --card R3 redoes R3's before.
// yt freeze after [--card R3]    freeze the after state of the open card (or R3) and close it
// The hooks do both on their own for Write and Edit. In a final video it prints the off line and exits 0.
// How-to: docs/how-to/capture-a-build.md.
import { failer, parseFlags, size, videoCapture } from './lib/cli.mjs'
import { freezeCard, openCard } from './lib/flow.mjs'
import { localIso, readCards, readState, takeLock, writeCards, writeState } from './lib/store.mjs'
import { join } from 'node:path'
import { exitIfOff } from './lib/settings.mjs'

// final mode: the off line before anything, even a usage error
exitIfOff()

const USAGE = 'usage: yt freeze before|after [--card R3]'
const fail = failer('yt freeze')
const [side, ...args] = process.argv.slice(2)
if (side !== 'before' && side !== 'after') fail(USAGE, 2)
const { flags, rest } = parseFlags(args, ['--card'])
if (flags.error || rest.length) fail(flags.error ?? USAGE, 2)
if (flags.card && !/^R\d+$/.test(flags.card)) fail(`${flags.card} is not a card id (R1, R2, ...)`, 2)

const cx = videoCapture('yt freeze')
const release = takeLock(cx.paths, { waitMs: 5000 })
if (!release) fail('the card lock stayed busy (a hook is freezing); try again')

const said = (card, rec) => `${card.id} ${side} frozen: ${rec.files} files, ${size(rec.bytes)} in ${join(cx.paths.out, card[side])}`
// fail() exits at once, so the lock goes first
const stop = (msg) => {
  release()
  fail(msg)
}
try {
  const state = readState(cx.paths)
  const cards = readCards(cx.paths)
  if (side === 'before' && !flags.card) {
    if (state.open) stop(`card ${state.open} is open. Close it with yt freeze after first, or redo its before with yt freeze before --card ${state.open}`)
    if (!state.pending.length) stop('no owner prompt is waiting for a card, so there is nothing to open one from. To redo a card\'s before: yt freeze before --card <id>')
    const { card, error } = openCard(cx, state.pending)
    writeState(cx.paths, { pending: [], open: card.id })
    if (error) stop(`card ${card.id} opened, but its before-freeze failed: ${error}`)
    console.log(`card ${card.id} opened from the owner's waiting prompt.`)
    console.log(`${card.id} before frozen in ${join(cx.paths.out, card.before)}`)
    console.log(`When the change is done: yt card note ${card.id} --changed "..." --show "..."`)
  } else {
    const id = flags.card ?? state.open
    if (!id) stop('no card is open. Name one: yt freeze after --card <id>')
    const card = cards.find((c) => c.id === id)
    if (!card) stop(`there is no card ${id} (yt card list)`)
    let rec
    try {
      rec = freezeCard(cx, card, side)
    } catch (e) {
      stop(`the ${side}-freeze of ${id} failed: ${e.message}`)
    }
    if (card.freezeError) card.freezeError = card.freezeError.split('; ').filter((p) => !p.startsWith(`${side}:`)).join('; ') || undefined
    if (side === 'after' && card.state === 'open') {
      card.state = 'closed'
      card.closedAt = localIso()
    }
    writeCards(cx.paths, cards)
    if (side === 'after' && state.open === id) writeState(cx.paths, { ...state, open: null })
    console.log(said(card, rec))
    if (side === 'after' && !card.changed) console.log(`${id} has no note yet: yt card note ${id} --changed "..." --show "..."`)
  }
} finally {
  release()
}
