// Shared input and response checks for a visual QA run.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const usage = 'usage: yt qa run [--video <folder>] [--part <name> | --from <s> --to <s>]'

export function parseArgs(args) {
  if (args[0] !== 'run') throw new Error(usage)
  const values = {}
  for (let i = 1; i < args.length; i++) {
    const key = args[i]
    if (!['--video', '--part', '--from', '--to'].includes(key) || key in values || !args[i + 1] || args[i + 1].startsWith('--')) throw new Error(usage)
    values[key] = args[++i]
  }
  if (values['--part'] && (values['--from'] !== undefined || values['--to'] !== undefined)) throw new Error(usage)
  if ((values['--from'] === undefined) !== (values['--to'] === undefined)) throw new Error(usage)
  const from = values['--from'] === undefined ? null : Number(values['--from'])
  const to = values['--to'] === undefined ? null : Number(values['--to'])
  if (from !== null && (!Number.isFinite(from) || !Number.isFinite(to) || from < 0 || to <= from)) throw new Error(usage)
  return { video: values['--video'] ?? null, part: values['--part'] ?? null, from, to }
}

// Each bullet is kept in full, including indented continuation lines.
export function bullets(text, source) {
  const result = []
  for (const line of String(text).split(/\r?\n/)) {
    const match = /^-\s+(.+)/.exec(line)
    if (match) result.push({ id: `${source}:${result.length + 1}`, text: match[1] })
    else if (/^\s+\S/.test(line) && result.length) result.at(-1).text += ` ${line.trim()}`
  }
  return result
}

export function checklist({ rules, requirements = '', videoRules = '' }) {
  return [...bullets(rules, 'qa'), ...bullets(requirements, 'shot'), ...bullets(videoRules, 'video')]
}

export function readChecklist(root, rulesFile, videoRules = '') {
  let requirements = ''
  try { requirements = readFileSync(join(root, 'shot-requirements.md'), 'utf8') } catch (e) { if (e.code !== 'ENOENT') throw e }
  return checklist({ rules: readFileSync(rulesFile, 'utf8'), requirements, videoRules })
}

export function verdictProblems(answer, rules, frames, { textOnly = false } = {}) {
  if (!answer || !Array.isArray(answer.verdicts)) return ['verdicts must be a list']
  const errors = []
  const ids = new Set(rules.map(r => r.id))
  const seen = new Set()
  const available = new Set(frames)
  for (const v of answer.verdicts) {
    if (!v || !ids.has(v.id)) { errors.push('unknown rule'); continue }
    if (seen.has(v.id)) errors.push(`duplicate rule ${v.id}`)
    seen.add(v.id)
    if (!['pass', 'fail', 'n.a.'].includes(v.verdict)) errors.push(`invalid verdict for ${v.id}`)
    if (typeof v.reason !== 'string' || !v.reason.trim() || /[\r\n]/.test(v.reason)) errors.push(`invalid reason for ${v.id}`)
    if (v.verdict !== 'n.a.' && !((textOnly || v.verdict === 'pass') && v.frame === null && v.needsFrame === false) && !available.has(v.frame)) errors.push(`invalid frame for ${v.id}`)
    if (v.verdict === 'n.a.' && v.frame !== null && !available.has(v.frame)) errors.push(`invalid frame for ${v.id}`)
  }
  for (const id of ids) if (!seen.has(id)) errors.push(`missing rule ${id}`)
  return errors
}
