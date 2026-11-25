#!/usr/bin/env node
// yt replay build [--card R3] [--again]
//                    static kind only: builds every frozen version not built yet into <output>/capture/replays/,
//                    with capture.freeze.build ({src} and {out} written bare, yt quotes them). A heavy job: it runs at
//                    utility priority in a heavy-job slot and refuses while OBS records. --again rebuilds.
// yt replay serve [--port 5299]
//                    serves the replays on 127.0.0.1 (capture.replay.port) with an index page of every card in real
//                    time order: the owner's line, the time, before and after, and how to see the difference.
//                    Runs until Ctrl-C.
// In a final video it prints the off line and exits 0. How-to: docs/how-to/capture-a-build.md.
import { spawnSync } from 'node:child_process'
import { constants, cpSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { basename, join } from 'node:path'

import { isRecording } from '../../hooks/lib/context.mjs'
import { withHeavy } from '../core/lib/heavy-lock.mjs'
import { heavyCmd } from '../core/lib/ffthreads.mjs'
import { failer, parseFlags, videoCapture } from './lib/cli.mjs'
import { BUILT, buildLine, freezesOf, isBuilt, readBuilt, replayHandler } from './lib/replay.mjs'
import { localIso, readCards } from './lib/store.mjs'
import { exitIfOff } from './lib/settings.mjs'

// final mode: the off line before anything, even a usage error
exitIfOff()

const RECORDING = 'OBS is recording, and a replay build is a heavy job that would make the recording stutter. Run it after yt rec stop.'

const USAGE = 'usage: yt replay build [--card R3] [--again] | serve [--port 5299]'
const fail = failer('yt replay')
const [sub, ...args] = process.argv.slice(2)
if (sub !== 'build' && sub !== 'serve') fail(USAGE, 2)
const again = args.includes('--again')
const { flags, rest } = parseFlags(args.filter((a) => a !== '--again'), sub === 'build' ? ['--card'] : ['--port'])
if (flags.error || rest.length || (sub === 'serve' && again)) fail(flags.error ?? USAGE, 2)
if (flags.card && !/^R\d+$/.test(flags.card)) fail(`${flags.card} is not a card id (R1, R2, ...)`, 2)
if (flags.port != null && !/^\d+$/.test(flags.port)) fail('--port needs a number', 2)

const cx = videoCapture('yt replay')
const { freeze } = cx.settings

if (sub === 'build') {
  if (freeze.kind !== 'static') {
    console.log(`yt replay build is for the static kind. This video's freeze kind is ${freeze.kind}, so yt replay serve plays the frozen states as they are.`)
    process.exit(0)
  }
  if (!freeze.build) fail('capture.freeze.build is not set. Give it the build command, like "npx vite build {src} --outDir {out} --base ./"')
  if (isRecording(cx.config, cx.root)) fail(RECORDING)
  const cards = readCards(cx.paths)
  if (flags.card && !cards.some((c) => c.id === flags.card)) fail(`there is no card ${flags.card} (yt card list)`)
  const all = freezesOf(flags.card ? cards.filter((c) => c.id === flags.card) : cards, cx.paths)
  const todo = again ? all : all.filter((f) => !isBuilt(f, cx.paths))
  if (!todo.length) {
    console.log(all.length ? `every frozen version is built (${all.length}). yt replay serve to play them, --again to rebuild.` : 'no frozen versions yet.')
    process.exit(0)
  }
  let built = 0
  let reused = 0
  const failed = []
  withHeavy(`yt replay build in ${basename(cx.root)}`, () => {
    // one build per frozen state: the same files (R3's after is often R4's before) are built once and copied
    const bySig = new Map(all.filter((f) => isBuilt(f, cx.paths) && !todo.includes(f)).map((f) => [f.rec.signature, join(cx.paths.replays, f.name)]))
    for (const f of todo) {
      if (isRecording(cx.config, cx.root)) {
        failed.push(`${f.name} and after: OBS started recording, so the builds stopped`)
        break
      }
      const dest = join(cx.paths.replays, f.name)
      const part = `${dest}.part-${process.pid}`
      rmSync(part, { recursive: true, force: true })
      mkdirSync(cx.paths.replays, { recursive: true })
      const same = bySig.get(f.rec.signature)
      if (same) {
        cpSync(same, part, { recursive: true, mode: constants.COPYFILE_FICLONE, verbatimSymlinks: true })
        reused++
      } else {
        const src = join(f.dir, 'files')
        const line = buildLine(freeze.build, src, part)
        const [cmd, cmdArgs] = heavyCmd('/bin/sh', ['-c', line])
        console.log(`${f.name}: ${line}`)
        const r = spawnSync(cmd, cmdArgs, { cwd: cx.root, stdio: ['ignore', 'inherit', 'inherit'], env: { ...process.env, YT_FREEZE_SRC: src, YT_FREEZE_OUT: part } })
        if (r.status !== 0) {
          rmSync(part, { recursive: true, force: true })
          failed.push(`${f.name}: the build exited ${r.status ?? r.signal}`)
          continue
        }
        mkdirSync(part, { recursive: true })
        built++
      }
      writeFileSync(join(part, BUILT), JSON.stringify({ card: f.card, side: f.side, signature: f.rec.signature, at: localIso(), copiedFrom: same ? basename(same) : null }, null, 2) + '\n')
      rmSync(dest, { recursive: true, force: true })
      renameSync(part, dest)
      bySig.set(f.rec.signature, dest)
    }
  })
  const done = todo.filter((f) => readBuilt(join(cx.paths.replays, f.name))?.signature === f.rec.signature).map((f) => f.name)
  if (done.length) console.log(`built ${done.join(', ')} (${built} builds, ${reused} copied from the same state) in ${cx.paths.replays}`)
  for (const msg of failed) console.error(`yt replay: ${msg}`)
  process.exit(failed.length ? 1 : 0)
}

const port = flags.port != null ? Number(flags.port) : cx.settings.replay.port
const title = `${cx.config.title ?? basename(cx.root)} replays`
const server = createServer(replayHandler(cx, { readCards, title }))
server.on('error', (e) => fail(e.code === 'EADDRINUSE' ? `port ${port} is taken. Is a replay server already running? Or pass --port.` : e.message))
server.listen(port, '127.0.0.1', () => {
  const at = `http://127.0.0.1:${server.address().port}/`
  console.log(`serving the replays at ${at}  (Ctrl-C to stop)`)
  if (freeze.kind === 'static') {
    const unbuilt = freezesOf(readCards(cx.paths), cx.paths).filter((f) => !isBuilt(f, cx.paths)).length
    if (unbuilt) console.log(`${unbuilt} frozen versions are not built yet: yt replay build`)
  }
})
