// Where yt eval keeps its frozen copies of videos: <outputBase>/_eval (~/Movies/yt/_eval by default).
import { join } from 'node:path'

export function evalRoot(config) {
  const base = config?.paths?.outputBase
  if (!base) throw new Error('config paths.outputBase is not set, so there is no place for the eval folder')
  return join(base, '_eval')
}
