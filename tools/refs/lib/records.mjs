// Versioned JSON records of yt refs. A file made by hand (no schema_version) reads as version 1 with hand_made: true, so
// the study done before the tool existed loads like any other.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { writeJsonAtomic } from '../../outliers/lib/cache.mjs'

export const SCHEMA_VERSION = 1
const RUBRIC_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'config', 'refs-rubric.json')

/** The record in file, or null when there is none. kind names it in errors. */
export function readRecord(file, { kind = 'record' } = {}) {
  if (!fs.existsSync(file)) return null
  const v = JSON.parse(fs.readFileSync(file, 'utf8'))
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return v
  if (v.schema_version === undefined) return { ...v, schema_version: SCHEMA_VERSION, hand_made: true }
  if (v.schema_version > SCHEMA_VERSION) throw new Error(`yt refs: ${kind} ${file} has schema_version ${v.schema_version}; this yt reads up to ${SCHEMA_VERSION}`)
  return v
}

/** Writes value whole or not at all, pretty, with schema_version first when the value has none. */
export function writeRecord(file, value) {
  const v = Array.isArray(value) || value === null || typeof value !== 'object' || value.schema_version !== undefined ? value : { schema_version: SCHEMA_VERSION, ...value }
  writeJsonAtomic(file, v, { write: (f, text) => fs.writeFileSync(f, `${JSON.stringify(JSON.parse(text), null, 2)}\n`) })
}

let rubric = null
/** The rubric: {version, fields}. A field is {id, group, source, type, options?, v, question?, how?}. */
export function loadRubric() {
  rubric ??= JSON.parse(fs.readFileSync(RUBRIC_FILE, 'utf8'))
  return rubric
}

export function rubricField(id) {
  const f = loadRubric().fields.find((x) => x.id === id)
  if (!f) throw new Error(`yt refs: no rubric field "${id}"`)
  return f
}
