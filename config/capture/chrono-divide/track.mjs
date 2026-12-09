// The game track for yt capture plan, from a Chrono Divide replay: the replay is played again in the engine, headless
// and as fast as it goes (round 1 took under 4 s), and each game second it notes where each side's objects stand and
// what died where. Needs Chrono Divide's bot API package (@chronodivide/game-api) and the game's .mix files.
// usage: CD_GAME_API=<path to @chronodivide/game-api> MIX_DIR=<game files> node track.mjs <replay.rpl> <track.json> [sides, default Red,Blue]
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const [rpl, out, sidesArg] = process.argv.slice(2)
if (!rpl || !out || !process.env.CD_GAME_API || !process.env.MIX_DIR) {
  console.error('usage: CD_GAME_API=<path to @chronodivide/game-api> MIX_DIR=<game files> node track.mjs <replay.rpl> <track.json> [Red,Blue]')
  process.exit(2)
}
const { cdapi, Replay } = await import(pathToFileURL(join(process.env.CD_GAME_API, 'dist', 'index.js')).href)
const replay = Replay.parse(readFileSync(rpl, 'utf-8'))
await cdapi.init(process.env.MIX_DIR)
const game = await cdapi.loadReplay(replay)
const api = game.gameApi ?? game
const names = (sidesArg ?? 'Red,Blue').split(',')
const last = new Map()
const deaths = []
const seconds = []
let sec = -1
while (!game.isFinished()) {
  await game.update()
  const t = api.getCurrentTime()
  const seen = new Set()
  for (const n of names) {
    for (const id of api.getVisibleUnits(n, 'self')) {
      const d = api.getGameObjectData(id)
      if (!d?.tile) continue
      seen.add(id)
      last.set(id, { side: n, rx: d.tile.rx, ry: d.tile.ry, name: d.name })
    }
  }
  // an object that is gone since the last update died (or was sold) where it last stood
  for (const [id, o] of last) if (!seen.has(id)) { deaths.push({ t: Math.round(t * 10) / 10, ...o }); last.delete(id) }
  if (Math.floor(t) > sec) {
    sec = Math.floor(t)
    const pos = Object.fromEntries(names.map((n) => [n, []]))
    for (const o of last.values()) pos[o.side].push([o.rx, o.ry])
    seconds.push({ t: sec, pos })
  }
}
writeFileSync(out, JSON.stringify({ map: api.map.getRealMapSize(), starts: Object.fromEntries(names.map((n) => [n, api.getPlayerData(n).startLocation])), deaths, seconds }))
console.log(`${out}: ${seconds.length} game seconds, ${deaths.length} deaths`)
