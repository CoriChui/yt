#!/usr/bin/env node
// yt moment flag "<what>" [--card R3] [--storyboard]
//                        a moment worth filming, as it comes up during the build. --storyboard: it is already on the
//                        storyboard, so the recording may start without asking. Any other flag waits for the owner's yes.
// yt moment yes F2       record the owner's yes for a flag
// yt moment list         every flag in time order, with what it waits for
// Flags live in capture/flags.jsonl; yt moments reads them as moments. In a final video it prints the off line and
// exits 0. How-to: docs/how-to/capture-a-build.md.
import { clock, failer, videoCapture } from './lib/cli.mjs'
import { localIso, nextFlagId, readCards, readFlags, takeLock, writeCards, writeFlags } from './lib/store.mjs'
import { exitIfOff } from './lib/settings.mjs'

// final mode: the off line before anything, even a usage error
exitIfOff()

const USAGE = 'usage: yt moment flag "<what>" [--card R3] [--storyboard] | yes <flag id> | list'
const fail = failer('yt moment')
const [sub, ...args] = process.argv.slice(2)
if (!['flag', 'yes', 'list'].includes(sub)) fail(USAGE, 2)

let what = null
let card = null
let storyboard = false
if (sub === 'flag') {
  const rest = []
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--storyboard') storyboard = true
    else if (args[i] === '--card') {
      card = args[++i]
      if (!/^R\d+$/.test(card ?? '')) fail(`--card needs a card id (R1, R2, ...)`, 2)
    } else if (args[i].startsWith('--')) fail(USAGE, 2)
    else rest.push(args[i])
  }
  what = rest.join(' ').trim()
  if (!what) fail(`${USAGE}\n(say what the moment is, in quotes)`, 2)
} else if (sub === 'yes') {
  if (args.length !== 1 || !/^F\d+$/.test(args[0])) fail(`${USAGE}\n(a flag id is F1, F2, ...)`, 2)
} else if (args.length) fail(USAGE, 2)

const cx = videoCapture('yt moment')

/** What a flag waits for, in a few words. */
const flagState = (f) => (f.storyboard ? 'on the storyboard' : f.yesAt ? `owner said yes ${clock(f.yesAt)}` : 'waits for the owner\'s yes')

if (sub === 'list') {
  const flags = readFlags(cx.paths)
  if (!flags.length) console.log('no flags yet. Flag a moment worth filming with yt moment flag "<what>".')
  for (const f of flags) console.log(`${f.id}  ${clock(f.at)}  ${flagState(f).padEnd(26)}  ${f.card ? `${f.card}  ` : ''}${f.what}`)
  process.exit(0)
}

const release = takeLock(cx.paths, { waitMs: 5000 })
if (!release) fail('the card lock stayed busy (a hook is freezing); try again')
// fail() exits at once, so the lock goes first
const stop = (msg) => {
  release()
  fail(msg)
}
try {
  const flags = readFlags(cx.paths)
  if (sub === 'flag') {
    const cards = card ? readCards(cx.paths) : []
    const tied = card ? cards.find((c) => c.id === card) : null
    if (card && !tied) stop(`there is no card ${card} (yt card list)`)
    const flag = { id: nextFlagId(flags), at: localIso(), what, card, storyboard, yesAt: null }
    writeFlags(cx.paths, [...flags, flag])
    let replaced = ''
    if (tied) {
      if (tied.flag && tied.flag !== flag.id) replaced = ` (it had ${tied.flag})`
      tied.flag = flag.id
      writeCards(cx.paths, cards)
    }
    console.log(`${flag.id} flagged: ${what}${tied ? `. Tied to card ${card}${replaced}.` : ''}`)
    console.log(storyboard
      ? 'It is on the storyboard, so the recording may start for it without asking.'
      : `It waits for the owner's yes. Ask them; on a yes: yt moment yes ${flag.id}`)
  } else {
    const flag = flags.find((f) => f.id === args[0])
    if (!flag) stop(`there is no flag ${args[0]} (yt moment list)`)
    if (flag.storyboard) console.log(`${flag.id} is on the storyboard, so it needs no yes.`)
    else if (flag.yesAt) console.log(`${flag.id} already has the owner's yes (${clock(flag.yesAt)}).`)
    else {
      flag.yesAt = localIso()
      writeFlags(cx.paths, flags)
      console.log(`${flag.id}: the owner's yes is recorded. ${flag.what}`)
    }
  }
} finally {
  release()
}
