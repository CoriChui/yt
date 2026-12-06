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

const FILES = { video: 'video.json', 'hook-candidates': 'hook/candidates.json', cut: 'cut.json', 'voice-changes': 'voice-changes.json', 'voice-draft': 'voice-draft.json', 'voice-facts': 'voice-facts.json', 'voice-pass': 'voice-pass.json', 'packaging-candidates': 'packaging/candidates.json', 'short-packaging': 'packaging.json' }

function validator(name) {
  if (!compiled.has(name)) {
    const schema = JSON.parse(readFileSync(join(FOUNDATION_ROOT, 'schema', `${name}.schema.json`), 'utf8'))
    // A channel config reuses the video schema's sections by $ref, so that schema is registered under its file name first.
    if (name === 'channel') getAjv().addSchema(JSON.parse(readFileSync(join(FOUNDATION_ROOT, 'schema', 'video.schema.json'), 'utf8')), 'video.schema.json')
    compiled.set(name, getAjv().compile(schema))
  }
  return compiled.get(name)
}

const extra = e => (e.keyword === 'additionalProperties' ? `: ${e.params.additionalProperty}` : '')
const messages = (check, file) => check.errors.map(e => `${file}: ${e.instancePath ? `${e.instancePath} ` : ''}${e.message}${extra(e)}`)

/** Like validate, but each problem is { path, key, message }: `path` is the JSON pointer of the value at fault ('' for the file itself), `key` the missing key of a `required` problem. */
export function validateIssues(schemaName, obj) {
  const check = validator(schemaName)
  if (check(obj)) return []
  const file = FILES[schemaName] ?? `${schemaName}.json`
  return check.errors.map(e => ({
    path: e.keyword === 'additionalProperties' ? `${e.instancePath}/${e.params.additionalProperty}` : e.instancePath,
    key: e.keyword === 'required' ? e.params.missingProperty : null,
    message: `${file}: ${e.instancePath ? `${e.instancePath} ` : ''}${e.message}${extra(e)}`,
  }))
}

export function validate(schemaName, obj) {
  const check = validator(schemaName)
  if (check(obj)) return []
  return messages(check, FILES[schemaName] ?? `${schemaName}.json`)
}

/**
 * Checks one part of a file against one definition of its schema, with the messages of a whole-file check: `wrap`
 * places the part where it sits in the file (e.g. ['shorts', 'style']). video.json's shorts.style is checked this way.
 */
export function validatePart(schemaName, definition, wrap, part) {
  const key = `${schemaName}#${definition}@${wrap.join('.')}`
  if (!compiled.has(key)) {
    const def = JSON.parse(readFileSync(join(FOUNDATION_ROOT, 'schema', `${schemaName}.schema.json`), 'utf8')).definitions[definition]
    const schema = wrap.reduceRight((inner, k) => ({ type: 'object', required: [k], properties: { [k]: inner } }), def)
    compiled.set(key, getAjv().compile(schema))
  }
  const check = compiled.get(key)
  const obj = wrap.reduceRight((inner, k) => ({ [k]: inner }), part)
  return check(obj) ? [] : messages(check, FILES[schemaName] ?? `${schemaName}.json`)
}
