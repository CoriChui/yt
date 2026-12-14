#!/usr/bin/env node
// yt shotreq: every line of the video's shot-requirements.md maps to a check (docs/how-to/hold-shot-requirements.md).
//   yt shotreq list                       each line, its id and its mapped check (unmapped ones marked)
//   yt shotreq map <id> --machine <rule,rule> | --judge | --both <rule,rule>  --why "<one sentence>"
//   yt shotreq checklist                  the lines the critic must give a verdict on
//   yt shotreq stamp                      stamp judge/shot-requirements.json with the cut's hash (after the critic wrote it)
//   yt shotreq check                      the gate's answer now (exit 1 when it is closed)
import { readFileSync } from 'node:fs'

import { loadConfig, resolveProjectRoot } from '../core/lib/project.mjs'
import { defaultList } from '../core/lib/short.mjs'
import { cutStampOf } from '../roughcut/lib/stamp.mjs'
import { shotReqGate } from './lib/gate.mjs'
import { mapStatus, readMap, writeMap } from './lib/map.mjs'
import { stampVerdict } from './lib/verdict.mjs'

const [sub, ...rest] = process.argv.slice(2)
const root = resolveProjectRoot({ cwd: process.cwd(), env: process.env })
if (!root) { console.error('yt shotreq: run it in a video folder'); process.exit(1) }
const flag = (n) => { const i = rest.indexOf(n); return i >= 0 ? rest[i + 1] : undefined }
const s = mapStatus(root)
if (!s.present) { console.log('yt shotreq: no shot-requirements.md in this video'); process.exit(0) }
const byId = new Map(readMap(root).lines.map((e) => [e.id, e]))

if (sub === 'list') {
  for (const l of s.lines) { const e = byId.get(l.id); console.log(`${l.id}  ${e ? `${e.check}${e.rules?.length ? ` [${e.rules.join(', ')}]` : ''}` : 'UNMAPPED'}  ${l.text.slice(0, 110)}`) }
  for (const e of s.stale) console.log(`${e.id}  STALE (line gone or reworded)  ${String(e.text ?? '').slice(0, 80)}`)
  process.exit(s.ok ? 0 : 1)
} else if (sub === 'map') {
  const id = rest[0]
  const line = s.lines.find((l) => l.id === id)
  if (!line) { console.error(`yt shotreq map: no line ${id} (yt shotreq list)`); process.exit(1) }
  const check = flag('--machine') !== undefined ? 'machine' : rest.includes('--judge') ? 'judge' : flag('--both') !== undefined ? 'both' : null
  if (!check) { console.error('yt shotreq map <id> --machine <rules> | --judge | --both <rules> --why "..."'); process.exit(1) }
  const rules = (flag('--machine') ?? flag('--both') ?? '').split(',').map((x) => x.trim()).filter(Boolean)
  const entry = { id, text: line.text, check, ...(rules.length ? { rules } : {}), why: flag('--why') ?? '' }
  const next = [...readMap(root).lines.filter((e) => e.id !== id), entry]
  writeMap(root, s.lines.map((l) => next.find((e) => e.id === l.id)).filter(Boolean))
  const after = mapStatus(root)
  if (after.invalid.length) { console.error(`yt shotreq map: ${after.invalid.join('; ')}`); process.exit(1) }
  console.log(`yt shotreq: ${id} -> ${check}${rules.length ? ` ${rules.join(', ')}` : ''}`)
} else if (sub === 'checklist') {
  for (const l of s.judged) console.log(`${l.id}  ${l.text}`)
} else if (sub === 'stamp' || sub === 'check') {
  const { config } = loadConfig(root)
  const file = defaultList(root, process.cwd())
  const raw = JSON.parse(readFileSync(file, 'utf8'))
  if (sub === 'stamp') { stampVerdict(root, cutStampOf({ raw, file, root })); console.log('yt shotreq: verdict stamped for this cut'); process.exit(0) }
  const g = shotReqGate({ root, raw, file })
  console.log(g.ok ? `yt shotreq: ok, ${s.lines.length} lines mapped, ${s.judged.length} judged` : `yt shotreq: ${g.message}`)
  process.exit(g.ok ? 0 : 1)
} else { console.error('usage: yt shotreq list | map <id> ... | checklist | stamp | check'); process.exit(1) }
