// JSON Schema validation for the foundation's config files, with short messages
// shaped like "video.json: /recording/fps must be integer".
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { FOUNDATION_ROOT } from './foundation.mjs'

// ajv loads on the first validation, not on import: the guard hook imports this module and must
// answer fast outside video folders, where nothing is validated.
let ajv = null
function getAjv() {
  if (!ajv) {
    const AjvModule = createRequire(import.meta.url)('ajv')
    const Ajv = AjvModule.default ?? AjvModule
    ajv = new Ajv({ allErrors: true, allowUnionTypes: true })
  }
  return ajv
}
const compiled = new Map()

const FILES = { video: 'video.json', 'hook-candidates': 'hook/candidates.json', cut: 'cut.json', 'voice-changes': 'voice-changes.json', 'packaging-candidates': 'packaging/candidates.json' }

function validator(name) {
  if (!compiled.has(name)) {
    const schema = JSON.parse(readFileSync(join(FOUNDATION_ROOT, 'schema', `${name}.schema.json`), 'utf8'))
    // A channel config reuses the video schema's sections by $ref, so that schema is registered under its file name first.
    if (name === 'channel') getAjv().addSchema(JSON.parse(readFileSync(join(FOUNDATION_ROOT, 'schema', 'video.schema.json'), 'utf8')), 'video.schema.json')
    compiled.set(name, getAjv().compile(schema))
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
