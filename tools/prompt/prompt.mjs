#!/usr/bin/env node
// yt prompt sheet <video folder> <shot-id> [--json]   a stand-alone pose-sheet prompt for an image model, filled from the shot's
//   text in scenario.md: every moment a hand meets, grips, moves or lets go of a prop, and every prop state change, as its own
//   numbered pose; the character and style from the channel's character file (config character.file); the attachments by
//   absolute path (the canonical art, then trace.prompt.attach). A fixed template, no model call. Prints the prompt in a
//   plain block and the attachments under it. See docs/how-to/trace-a-pose-sheet.md.
import fs from 'node:fs'
import path from 'node:path'

import { channelId } from '../core/lib/channel.mjs'
import { FOUNDATION_ROOT } from '../core/lib/foundation.mjs'
import { loadConfigOrExit } from '../core/lib/project.mjs'
import { traceSettings } from '../trace/lib/config.mjs'
import { moments } from './lib/moments.mjs'
import { shotBlock } from './lib/scenario.mjs'
import { characterText, sheetPrompt } from './lib/sheet.mjs'

const USAGE = 'usage: yt prompt sheet <video folder> <shot-id> [--json]'
const fail = (m, code = 1) => {
  console.error(`yt prompt: ${m}`)
  process.exit(code)
}

const [sub, ...rest] = process.argv.slice(2)
const json = rest.includes('--json')
const pos = rest.filter((a) => a !== '--json')
if (sub !== 'sheet' || pos.length !== 2) fail(USAGE, 2)
const [video, id] = pos
const root = path.resolve(video)
if (!fs.existsSync(path.join(root, 'video.json'))) fail(`no video.json in ${root}`)
const { config } = loadConfigOrExit(root, 'yt prompt')
const scenario = path.join(root, config.scenario ?? 'scenario.md')
if (!fs.existsSync(scenario)) fail(`no scenario at ${scenario}`)
const shot = shotBlock(fs.readFileSync(scenario, 'utf8'), id)
if (!shot) fail(`no shot **${id}** in ${scenario}`)
const ch = config.character
if (!ch?.file || !ch?.name) fail('the channel names no character: set character.name, character.file and character.art in its config.json')
const chDir = path.join(FOUNDATION_ROOT, 'channels', channelId(JSON.parse(fs.readFileSync(path.join(root, 'video.json'), 'utf8'))))
const file = path.resolve(chDir, ch.file)
if (!fs.existsSync(file)) fail(`no character file at ${file}`)
const line = shot.fields[ch.name.toLowerCase()] ?? ''
const poses = moments(line, { house: shot.fields.house ?? '', name: ch.name })
let out
try {
  out = sheetPrompt({ shot, poses, character: { name: ch.name, text: characterText(fs.readFileSync(file, 'utf8'), ch.name), art: ch.art ? path.resolve(chDir, ch.art) : null }, attach: traceSettings(config, { root }).prompt.attach })
} catch (e) {
  fail(e.message)
}
for (const f of out.attachments) if (!fs.existsSync(f)) console.error(`warning: attachment ${f} does not exist`)
if (json) console.log(JSON.stringify({ shot: id, poses, ...out }, null, 2))
else console.log(`${id}: ${poses.length} poses\n\n\`\`\`\n${out.prompt}\n\`\`\`\n\nAttachments:\n${out.attachments.map((f) => `- ${f}`).join('\n')}`)
