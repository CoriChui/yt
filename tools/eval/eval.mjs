#!/usr/bin/env node
// yt eval snapshot <name> --cut <file> --video <file> [--audio <dir>] [--ocr <file>] [--packaging <dir>] [--replace]
//   freezes a video's cut list and config into <output base>/_eval/<name>/, with a manifest of the media it uses
//   (path, size, mtime, hash; the media itself is never copied). Refuses to write over a snapshot unless --replace.
// The files written: cut.json, video.json (its output pointed inside the snapshot), audio/, verify/ocr-cache.json,
// packaging/ (text files only), manifest.json and notes.md (what was changed in the copy).
import { join, resolve } from 'node:path'

import { loadConfigOrExit, resolveProjectRoot } from '../core/lib/project.mjs'
import { evalRoot } from './lib/paths.mjs'
import { snapshot } from './lib/snapshot.mjs'

const fail = (msg) => {
  console.error(`yt eval: ${msg}`)
  process.exit(1)
}

const FLAGS = new Set(['--cut', '--video', '--audio', '--ocr', '--packaging'])

function parse(args) {
  const opts = { replace: false }
  const names = []
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === '--replace') opts.replace = true
    else if (FLAGS.has(a)) {
      if (args[i + 1] === undefined || args[i + 1].startsWith('--')) fail(`${a} needs a value`)
      opts[a.slice(2)] = resolve(process.cwd(), args[++i])
    } else if (a.startsWith('-')) fail(`unknown option ${a}`)
    else names.push(a)
  }
  return { opts, names }
}

const [sub, ...rest] = process.argv.slice(2)
if (sub === 'snapshot') {
  const { opts, names } = parse(rest)
  if (names.length !== 1 || !/^[a-z0-9][a-z0-9-]*$/.test(names[0])) fail('usage: yt eval snapshot <name> --cut <file> --video <file> [--audio <dir>] [--ocr <file>] [--packaging <dir>] [--replace] (name: lowercase letters, digits, dashes)')
  if (!opts.cut || !opts.video) fail('--cut and --video are both needed')
  let root = null
  try { root = resolveProjectRoot({ cwd: process.cwd(), env: process.env }) } catch (e) { fail(e.message) }
  const { config } = loadConfigOrExit(root, 'yt eval')
  const dest = join(evalRoot(config), names[0])
  try {
    const r = snapshot({ name: names[0], cutFile: opts.cut, videoFile: opts.video, audioDir: opts.audio, ocrCache: opts.ocr, packagingDir: opts.packaging, dest, replace: opts.replace })
    console.log(`froze ${names[0]} in ${dest}: ${r.manifest.files.length} media files in the manifest, ${r.mapped.length} change${r.mapped.length === 1 ? '' : 's'} to the cut list`)
    if (r.missing.length) console.log(`${r.missing.length} media file${r.missing.length === 1 ? ' was' : 's were'} not on disk (listed in notes.md)`)
  } catch (e) {
    fail(e.message)
  }
} else {
  fail(`usage: yt eval snapshot <name> --cut <file> --video <file> [--audio <dir>] [--ocr <file>] [--packaging <dir>] [--replace]`)
}
