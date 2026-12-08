// Data script, run once: copies the stage-file wording and grade of each old creator-rules.md line into the
// principle that renders it (stageText, stageGrade), and restores Testing measure and Rejected whyNot texts.
// usage: node fill-stage-text.mjs <creator-rules.main.md>
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = new URL('../../../../', import.meta.url).pathname
const bankDir = join(root, 'rules/bank')
const aliases = JSON.parse(readFileSync(join(root, 'rules/aliases.json'), 'utf8'))
const files = readdirSyncSafe()
function readdirSyncSafe() {
  return ['after-upload', 'editing', 'formats-series', 'hooks', 'ideas', 'pacing-retention', 'shorts', 'sound-music', 'stakes-escalation', 'story-structure', 'style-brand', 'thumbnails', 'titles', 'voice-script']
}
const bank = {}
const byId = new Map()
for (const f of files) {
  bank[f] = JSON.parse(readFileSync(join(bankDir, `${f}.json`), 'utf8'))
  for (const p of bank[f]) byId.set(p.id, p)
}
const label = (p) => p.alias ?? p.id

let section = ''
let changed = 0
const folded = []
for (const raw of readFileSync(process.argv[2], 'utf8').split('\n')) {
  if (raw.startsWith('## ')) section = raw.slice(3)
  if (!raw.startsWith('- ')) continue
  let m
  let lab
  let grade
  let text
  let tail = ''
  if ((m = /^- (Gap \d+): (.*)$/.exec(raw))) {
    lab = m[1]
    text = m[2]
  } else if ((m = /^- (R\d+) \(grade ([A-D])(?:, [A-Z]+)?\): (.*)$/.exec(raw))) {
    lab = m[1]
    grade = m[2]
    text = m[3]
  } else continue
  const p = byId.get(aliases[lab])
  if (!p) continue
  if (label(p) !== lab) {
    folded.push(`${lab} (folded into ${label(p)})`)
    continue
  }
  if (section === 'Testing') {
    const i = text.indexOf(' Measure: ')
    p.stageText = text.slice(0, i)
    p.measure = text.slice(i + ' Measure: '.length)
  } else if (section === 'Rejected') {
    const i = text.indexOf(' Why not: ')
    p.stageText = text.slice(0, i)
    p.whyNot = text.slice(i + ' Why not: '.length)
  } else {
    const b = /^(.*?)( \[[^\]]*\])?$/.exec(text)
    p.stageText = b[1]
    if (b[2]) p.enforced = b[2].trim()
  }
  if (grade) p.stageGrade = grade
  changed++
}
for (const f of files) writeFileSync(join(bankDir, `${f}.json`), `${JSON.stringify(bank[f], null, 2)}\n`)
console.log(`filled ${changed} principles; folded: ${folded.join(', ') || 'none'}`)
