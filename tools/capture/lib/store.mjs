// Where capture keeps its records, and reading and writing them.
//   <video>/capture/cards.jsonl   one requirement card a line (tracked, like the scratchpad)
//   <video>/capture/cards.md      the readable log, written from cards.jsonl
//   <video>/capture/flags.jsonl   moments worth filming
//   <video>/capture/prompts.jsonl every owner prompt (untracked: it quotes them all)
//   <output>/capture/state.json   the pending prompts and the open card (machine state)
//   <output>/capture/freezes/     <card>-before/ and <card>-after/
//   <output>/capture/replays/     static builds of the freezes
// Only node:fs and node:path: the guard hook loads this.
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'

export function capturePaths(config, root) {
  const output = config.paths.output
  const out = join(root && !isAbsolute(output) ? resolve(root, output) : output, 'capture')
  const video = join(root, 'capture')
  return {
    video,
    cards: join(video, 'cards.jsonl'),
    cardsMd: join(video, 'cards.md'),
    flags: join(video, 'flags.jsonl'),
    prompts: join(video, 'prompts.jsonl'),
    out,
    state: join(out, 'state.json'),
    lock: join(out, '.lock'),
    freezes: join(out, 'freezes'),
    replays: join(out, 'replays'),
  }
}

/** An ISO time in local time with its offset, like 2026-11-25T21:45:10+05:00. */
export function localIso(d = new Date()) {
  const p = (n) => String(Math.abs(n)).padStart(2, '0')
  const off = -d.getTimezoneOffset()
  const sign = off >= 0 ? '+' : '-'
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}${sign}${p(Math.trunc(off / 60))}:${p(off % 60)}`
}

function readLines(file) {
  if (!existsSync(file)) return []
  const out = []
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue
    try {
      const e = JSON.parse(line)
      if (e && typeof e === 'object') out.push(e)
    } catch {}
  }
  return out
}

function writeWhole(file, text) {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(`${file}.part`, text)
  renameSync(`${file}.part`, file)
}

const idNumber = (id) => Number(String(id).replace(/^\D+/, '')) || 0

export const readCards = (paths) => readLines(paths.cards).sort((a, b) => idNumber(a.id) - idNumber(b.id))
export const nextCardId = (cards) => `R${Math.max(0, ...cards.map((c) => idNumber(c.id))) + 1}`
export const findCard = (cards, id) => cards.find((c) => c.id === id) ?? null

const clock = (iso) => String(iso ?? '').replace('T', ' ').slice(0, 16)

/** cards.md: every card in id order (real time order), the owner's words as typed. */
export function cardsMarkdown(cards) {
  const lines = ['# Requirement cards', '', 'Written by yt from cards.jsonl; edit with yt card note. The owner\'s words are as typed.', '']
  for (const c of cards) {
    lines.push(`## ${c.id} (${clock(c.promptAt)}) ${c.state}`, '')
    lines.push(...String(c.words ?? '').split('\n').map((l) => `> ${l}`), '')
    if (c.changed) lines.push(`Changed: ${c.changed}`)
    if (c.show) lines.push(`Show: ${c.show}`)
    lines.push(`Before: ${c.before ?? 'none'}. After: ${c.after ?? (c.state === 'open' ? 'not yet' : 'none')}.`)
    const tail = [c.beat != null ? `Beat: ${c.beat}.` : '', c.flag ? `Flag: ${c.flag}.` : '', c.freezeError ? `Freeze problem: ${c.freezeError}.` : ''].filter(Boolean)
    if (tail.length) lines.push(tail.join(' '))
    lines.push('')
  }
  return lines.join('\n')
}

export function writeCards(paths, cards) {
  const sorted = [...cards].sort((a, b) => idNumber(a.id) - idNumber(b.id))
  writeWhole(paths.cards, sorted.map((c) => JSON.stringify(c)).join('\n') + (sorted.length ? '\n' : ''))
  writeWhole(paths.cardsMd, cardsMarkdown(sorted))
}

/** { pending: [{ at, words }], open: card id or null }. A missing or broken file is the empty state. */
export function readState(paths) {
  try {
    const s = JSON.parse(readFileSync(paths.state, 'utf8'))
    return { pending: Array.isArray(s.pending) ? s.pending : [], open: typeof s.open === 'string' ? s.open : null }
  } catch {
    return { pending: [], open: null }
  }
}

export const writeState = (paths, state) => writeWhole(paths.state, JSON.stringify(state, null, 2) + '\n')

export function appendPrompt(paths, entry) {
  mkdirSync(dirname(paths.prompts), { recursive: true })
  appendFileSync(paths.prompts, JSON.stringify(entry) + '\n')
}

export const readPrompts = (paths) => readLines(paths.prompts)

export const readFlags = (paths) => readLines(paths.flags).sort((a, b) => idNumber(a.id) - idNumber(b.id))
export const nextFlagId = (flags) => `F${Math.max(0, ...flags.map((f) => idNumber(f.id))) + 1}`
export const writeFlags = (paths, flags) => writeWhole(paths.flags, flags.map((f) => JSON.stringify(f)).join('\n') + (flags.length ? '\n' : ''))

/** A short lock around the hook's read-change-write, so two edits at once never open two cards. Returns a release, or null when it stays taken. */
export function takeLock(paths, { waitMs = 2000, staleMs = 30000, now = Date.now } = {}) {
  mkdirSync(paths.out, { recursive: true })
  const until = now() + waitMs
  const nap = new Int32Array(new SharedArrayBuffer(4))
  for (;;) {
    try {
      mkdirSync(paths.lock)
      writeFileSync(join(paths.lock, 'at'), String(now()))
      return () => { try { renameSync(paths.lock, `${paths.lock}.gone-${process.pid}-${now()}`) } catch {} finally { removeGone(paths) } }
    } catch (e) {
      if (e.code !== 'EEXIST') throw e
      let at = 0
      try { at = Number(readFileSync(join(paths.lock, 'at'), 'utf8')) } catch {}
      if (at && now() - at > staleMs) {
        try { renameSync(paths.lock, `${paths.lock}.gone-${process.pid}-${now()}`) } catch {}
        continue
      }
      if (now() >= until) return null
      Atomics.wait(nap, 0, 0, 25)
    }
  }
}

function removeGone(paths) {
  try {
    for (const n of readdirSync(paths.out)) if (n.startsWith('.lock.gone-')) rmSync(join(paths.out, n), { recursive: true, force: true })
  } catch {}
}
