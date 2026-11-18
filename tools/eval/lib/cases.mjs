// The agent-step eval set: one case is a folder with case.json (schema/eval-case.schema.json).
// The right answer of a case is a recorded owner verdict, so a case without a record file is refused.
import { existsSync, readFileSync } from 'node:fs'
import { isAbsolute, join, relative } from 'node:path'

import { validate } from '../../core/lib/validate.mjs'

/** Read one case folder. Never throws: every fault is a line in problems. */
export function readCase(dir) {
  const file = join(dir, 'case.json')
  if (!existsSync(file)) return { case: null, problems: [`case.json is missing in ${dir}`] }
  let kase
  try { kase = JSON.parse(readFileSync(file, 'utf8')) } catch { return { case: null, problems: [`case.json in ${dir} is not JSON`] } }
  const problems = validate('eval-case', kase).map((m) => m.replace(/^eval-case\.json: /, ''))
  if (problems.length) return { case: kase, problems }
  const rec = join(dir, kase.record.file)
  const rel = relative(dir, rec)
  if (isAbsolute(kase.record.file) || rel.startsWith('..')) problems.push(`record.file ${kase.record.file} must be inside the case folder`)
  else if (!existsSync(rec)) problems.push(`record.file ${kase.record.file} is not in the case folder`)
  return { case: kase, problems }
}
