// Where a post's record goes and what the Short's cut says about synthetic media.
import fs from 'node:fs'
import path from 'node:path'

const real = (p) => {
  try {
    return fs.realpathSync(p)
  } catch {
    return path.resolve(p)
  }
}

/** Where the record goes: <output>/shorts/<name>/instagram.json for a file inside a Short, else <output>/instagram/<file name>.json. */
export function recordFolder(output, file) {
  const f = real(file)
  const shorts = real(path.join(output, 'shorts'))
  const rel = path.relative(shorts, f)
  if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
    const name = rel.split(path.sep)[0]
    if (rel.includes(path.sep)) {
      const dir = path.join(output, 'shorts', name)
      return { dir, short: name, record: path.join(dir, 'instagram.json') }
    }
  }
  const dir = path.join(output, 'instagram')
  return { dir, short: null, record: path.join(dir, `${path.basename(file, path.extname(file))}.json`) }
}

/** The record already written for this Short or folder, or null. */
export function readRecord(record) {
  try {
    return JSON.parse(fs.readFileSync(record, 'utf8'))
  } catch {
    return null
  }
}

export function writeRecord(record, data) {
  fs.mkdirSync(path.dirname(record), { recursive: true })
  fs.writeFileSync(record, JSON.stringify(data, null, 2) + '\n')
  return record
}

/** True when the Short's cut.json has a beat marked synthetic (the owner ticks the same box on YouTube). */
export function shortIsSynthetic(dir) {
  try {
    const cut = JSON.parse(fs.readFileSync(path.join(dir, 'cut.json'), 'utf8'))
    return (cut.beats ?? []).some((b) => b?.synthetic)
  } catch {
    return false
  }
}
