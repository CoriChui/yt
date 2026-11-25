// Opening and closing requirement cards, used by the guard hook and by yt freeze. A card opens on the first edit in a
// tracked path after an owner prompt, with a before-freeze; it closes on the next prompt, with an after-freeze when
// anything tracked changed since the before. Only node built-ins and the capture lib: the guard hook loads this.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { freezeState, readFreeze, signature } from './freeze.mjs'
import { captureSettings } from './settings.mjs'
import { capturePaths, localIso, nextCardId, readCards, writeCards } from './store.mjs'

/** Everything a card step needs: { config, root, settings, paths }. */
export const captureContext = (config, root) => ({ config, root, settings: captureSettings(config), paths: capturePaths(config, root) })

/** Freezes one side of a card into <out>/freezes/<id>-<side>/ and sets card[side]. Throws on failure. */
export function freezeCard(cx, card, side) {
  const rel = `freezes/${card.id}-${side}`
  const rec = freezeState({ freeze: cx.settings.freeze, root: cx.root, dest: join(cx.paths.out, rel), card: card.id, side, at: localIso() })
  card[side] = rel
  return rec
}

const failNote = (card, side, e) => {
  card.freezeError = [card.freezeError, `${side}: ${e.message}`].filter(Boolean).join('; ')
}

/**
 * A new open card from the waiting prompts (words joined by a blank line, as typed), with its before-freeze.
 * A freeze failure still opens the card, with freezeError set. Returns { card, error }.
 */
export function openCard(cx, pending) {
  const cards = readCards(cx.paths)
  const card = {
    id: nextCardId(cards), promptAt: pending[0]?.at ?? localIso(), words: pending.map((p) => p.words).join('\n\n'),
    changed: null, before: null, after: null, show: null, beat: null, flag: null, state: 'open',
  }
  let error = null
  try {
    freezeCard(cx, card, 'before')
  } catch (e) {
    failNote(card, 'before', e)
    error = e.message
  }
  writeCards(cx.paths, [...cards, card])
  return { card, error }
}

/** True when the tracked paths differ from the card's before-freeze (or there is no before to compare with). */
export function changedSinceBefore(cx, card) {
  const before = card.before ? readFreeze(join(cx.paths.out, card.before)) : null
  return !before || before.signature !== signature(cx.settings.freeze, cx.root)
}

/**
 * Closes an open card: an after-freeze when the tracked paths changed since its before, else after: null.
 * Returns { card, changed, error } or null when the card is not there.
 */
export function closeCard(cx, id) {
  const cards = readCards(cx.paths)
  const card = cards.find((c) => c.id === id)
  if (!card) return null
  const changed = changedSinceBefore(cx, card)
  let error = null
  if (changed) {
    try {
      freezeCard(cx, card, 'after')
    } catch (e) {
      failNote(card, 'after', e)
      error = e.message
    }
  } else card.after = null
  card.state = 'closed'
  card.closedAt = localIso()
  writeCards(cx.paths, cards)
  return { card, changed, error }
}

const cell = (s) => String(s).replace(/\|/g, '/').replace(/\s+/g, ' ').trim()

/** One row at the end of the scratchpad's Log table, when there is one. Returns true when it was added. */
export function addLogRow(root, { what, fix = '', note = '' }) {
  const file = join(root, 'scratchpad.md')
  if (!existsSync(file)) return false
  const lines = readFileSync(file, 'utf8').split('\n')
  const head = lines.findIndex((l) => /^##\s+Log\b/.test(l))
  if (head < 0) return false
  let end = head + 1
  while (end < lines.length && !lines[end].startsWith('|') && !lines[end].startsWith('#')) end++
  if (end >= lines.length || !lines[end].startsWith('|')) return false
  while (end + 1 < lines.length && lines[end + 1].startsWith('|')) end++
  lines.splice(end + 1, 0, `| ${localIso().slice(11, 16)} | | ${cell(what)} | ${cell(fix)} | ${cell(note)} |`)
  writeFileSync(file, lines.join('\n'))
  return true
}
