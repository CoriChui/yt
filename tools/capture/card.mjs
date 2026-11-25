#!/usr/bin/env node
// yt card list                                   every requirement card in time order, one line each
// yt card show R3                                one card in full: the owner's words as typed, the note, the freezes
// yt card note R3 [--changed "..."] [--show "..."]
//                                                what changed, and the keys or steps that show the difference
// yt card beat R3 <beat>                         tie the card to a cut beat (its number or label)
// In a final video it prints the off line and exits 0. How-to: docs/how-to/capture-a-build.md.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { clock, failer, parseFlags, size, videoCapture } from './lib/cli.mjs'
import { readFreeze } from './lib/freeze.mjs'
import { readCards, readState, takeLock, writeCards } from './lib/store.mjs'
import { exitIfOff } from './lib/settings.mjs'

// final mode: the off line before anything, even a usage error
exitIfOff()

const USAGE = 'usage: yt card list | show <id> | note <id> [--changed "..."] [--show "..."] | beat <id> <beat>'
const fail = failer('yt card')
const [sub, ...args] = process.argv.slice(2)
if (!['list', 'show', 'note', 'beat'].includes(sub)) fail(USAGE, 2)
if (sub !== 'list' && !/^R\d+$/.test(args[0] ?? '')) fail(`${USAGE}\n(a card id is R1, R2, ...)`, 2)

const cx = videoCapture('yt card')
const firstLine = (words) => {
  const lines = String(words ?? '').split('\n').filter((l) => l.trim())
  const one = lines[0] ?? '(no words)'
  return one.length > 70 || lines.length > 1 ? `${one.slice(0, 70)}...` : one
}

function cardOf(cards, id) {
  const card = cards.find((c) => c.id === id)
  if (!card) fail(`there is no card ${id} (yt card list)`)
  return card
}

function edit(fn) {
  const release = takeLock(cx.paths, { waitMs: 5000 })
  if (!release) fail('the card lock stayed busy (a hook is freezing); try again')
  try {
    const cards = readCards(cx.paths)
    if (!cards.some((c) => c.id === args[0])) {
      release()
      fail(`there is no card ${args[0]} (yt card list)`)
    }
    const card = cardOf(cards, args[0])
    const msg = fn(card)
    writeCards(cx.paths, cards)
    console.log(msg)
  } finally {
    release()
  }
}

if (sub === 'list') {
  if (args.length) fail(USAGE, 2)
  const cards = readCards(cx.paths)
  if (!cards.length) console.log('no cards yet. A card opens on the first tracked edit after an owner prompt.')
  for (const c of cards) {
    const tail = [c.changed ? '' : 'no note', c.beat != null ? `beat ${c.beat}` : '', c.freezeError ? 'freeze problem' : ''].filter(Boolean)
    console.log(`${c.id}  ${clock(c.promptAt)}  ${c.state.padEnd(6)}  ${firstLine(c.words)}${tail.length ? `  (${tail.join(', ')})` : ''}`)
  }
} else if (sub === 'show') {
  if (args.length !== 1) fail(USAGE, 2)
  const c = cardOf(readCards(cx.paths), args[0])
  const open = readState(cx.paths).open === c.id
  const side = (s) => {
    if (!c[s]) return s === 'after' && c.state === 'open' ? 'not yet' : 'none'
    const rec = readFreeze(join(cx.paths.out, c[s]))
    return rec ? `${join(cx.paths.out, c[s])} (${clock(rec.at)}, ${rec.files} files, ${size(rec.bytes)})` : `${join(cx.paths.out, c[s])} (missing)`
  }
  const lines = [`${c.id}, ${c.state}${open ? ' (the open card)' : ''}, asked ${clock(c.promptAt)}`, 'The owner\'s words, as typed:', ...String(c.words ?? '').split('\n').map((l) => `  ${l}`)]
  lines.push(`Changed: ${c.changed ?? '(no note yet)'}`, `Show: ${c.show ?? '(no note yet)'}`, `Before: ${side('before')}`, `After: ${side('after')}`)
  if (c.beat != null) lines.push(`Beat: ${c.beat}`)
  if (c.flag) lines.push(`Flag: ${c.flag}`)
  if (c.freezeError) lines.push(`Freeze problem: ${c.freezeError}`)
  console.log(lines.join('\n'))
} else if (sub === 'note') {
  const { flags, rest } = parseFlags(args.slice(1), ['--changed', '--show'])
  if (flags.error || rest.length) fail(flags.error ?? USAGE, 2)
  if (flags.changed == null && flags.show == null) fail('say --changed "...", --show "..." or both', 2)
  edit((card) => {
    if (flags.changed != null) card.changed = flags.changed.trim() || null
    if (flags.show != null) card.show = flags.show.trim() || null
    return `${card.id} noted. Changed: ${card.changed ?? '(none)'}. Show: ${card.show ?? '(none)'}.`
  })
} else {
  if (args.length !== 2) fail(USAGE, 2)
  const want = args[1]
  const beat = /^\d+$/.test(want) ? Number(want) : want
  let warning = ''
  const cutFile = join(cx.root, 'cut.json')
  if (existsSync(cutFile)) {
    try {
      const beats = JSON.parse(readFileSync(cutFile, 'utf8')).beats ?? []
      const found = typeof beat === 'number' ? beat >= 1 && beat <= beats.length : beats.some((b) => b.label === beat)
      if (!found) warning = `\nwarning: cut.json has no beat ${typeof beat === 'number' ? `number ${beat}` : `labelled "${beat}"`}`
    } catch {}
  }
  edit((card) => {
    card.beat = beat
    return `${card.id} tied to beat ${beat}.${warning} In cut.json the beat that replays it gets "replayOf": "${card.id}".`
  })
}
