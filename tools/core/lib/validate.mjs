// JSON Schema validation for the foundation's config files, with short messages
// shaped like "video.json: /recording/fps must be integer".
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import AjvModule from 'ajv'
import { FOUNDATION_ROOT } from './foundation.mjs'

const Ajv = AjvModule.default ?? AjvModule
const ajv = new Ajv({ allErrors: true, allowUnionTypes: true })
const compiled = new Map()

const FILES = { video: 'video.json', 'hook-candidates': 'hook/candidates.json', cut: 'cut.json' }

function validator(name) {
  if (!compiled.has(name)) {
    const schema = JSON.parse(readFileSync(join(FOUNDATION_ROOT, 'schema', `${name}.schema.json`), 'utf8'))
    compiled.set(name, ajv.compile(schema))
  }
  return compiled.get(name)
}

export function validate(schemaName, obj) {
  const check = validator(schemaName)
  if (check(obj)) return []
  const file = FILES[schemaName] ?? `${schemaName}.json`
  const extra = e => (e.keyword === 'additionalProperties' ? `: ${e.params.additionalProperty}` : '')
  return check.errors.map(e => `${file}: ${e.instancePath ? `${e.instancePath} ` : ''}${e.message}${extra(e)}`)
}
