#!/usr/bin/env node
// Stands in for yt-dlp in rea tests (id "abc123"). With --skip-download it writes $FAKE_VTT as <id>.en.vtt into the -o folder;
// otherwise it copies $FAKE_VIDEO to the -o template and prints the path like `--print after_move:filepath`.
// FAKE_YTDLP_LOG gets the arguments, one JSON line per call.
import { appendFileSync, copyFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

const args = process.argv.slice(2)
if (process.env.FAKE_YTDLP_LOG) appendFileSync(process.env.FAKE_YTDLP_LOG, JSON.stringify(args) + '\n')
const tpl = args[args.indexOf('-o') + 1]
if (args.includes('--skip-download')) {
  const out = tpl.replace('%(id)s', 'abc123').replace('%(ext)s', 'en.vtt')
  mkdirSync(dirname(out), { recursive: true })
  if (process.env.FAKE_VTT) writeFileSync(out, process.env.FAKE_VTT)
} else {
  const out = tpl.replace('%(id)s', 'abc123').replace('%(ext)s', 'mp4')
  mkdirSync(dirname(out), { recursive: true })
  copyFileSync(process.env.FAKE_VIDEO, out)
  console.log(out)
}
