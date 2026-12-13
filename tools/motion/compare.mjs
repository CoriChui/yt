// Compare aligned moments in a reference and a rendered shot without changing either input.
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import fs from 'node:fs'

const SCRIPT = path.join(import.meta.dirname, 'py', 'reference_compare.py')
export const USAGE = 'usage: yt motion compare <reference> <render> --out <sheet.png> [--reference-start S] [--render-start S] [--duration S] [--samples N]'

export function parseArgs(args) {
  const pos = [], opt = {}
  const names = new Set(['out', 'reference-start', 'render-start', 'duration', 'samples'])
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (!a.startsWith('--')) { pos.push(a); continue }
    const name = a.slice(2)
    if (!names.has(name) || Object.hasOwn(opt, name) || !args[i + 1] || args[i + 1].startsWith('--')) throw new Error(USAGE)
    opt[name] = args[++i]
  }
  if (pos.length !== 2 || !opt.out || path.extname(opt.out).toLowerCase() !== '.png') throw new Error(USAGE)
  for (const file of pos) if (!fs.existsSync(file) || !fs.statSync(file).isFile()) throw new Error(`no file at ${file}`)
  const number = (key, fallback, positive = false) => {
    const n = opt[key] === undefined ? fallback : Number(opt[key])
    if (!Number.isFinite(n) || (positive ? n <= 0 : n < 0)) throw new Error(`--${key} must be ${positive ? 'more than zero' : 'zero or more'}`)
    return n
  }
  const refStart = number('reference-start', 0), renderStart = number('render-start', 0)
  const duration = opt.duration === undefined ? null : number('duration', 0, true)
  const samples = number('samples', 6, true)
  if (!Number.isInteger(samples) || samples < 2 || samples > 12) throw new Error('--samples must be a whole number from 2 to 12')
  const out = path.resolve(opt.out)
  if (fs.existsSync(out)) throw new Error(`output already exists: ${out}`)
  return { reference: path.resolve(pos[0]), render: path.resolve(pos[1]), out, refStart, renderStart, duration, samples }
}

export function main(args) {
  const o = parseArgs(args)
  const r = spawnSync('python3', ['-B', SCRIPT, JSON.stringify(o)], { encoding: 'utf8', maxBuffer: 1024 * 1024 })
  if (r.error) throw new Error(`could not start python3: ${r.error.message}`)
  if (r.status !== 0) throw new Error((r.stderr || r.stdout).trim().split('\n').at(-1) || 'comparison failed')
  console.log(r.stdout.trim())
  return true
}
