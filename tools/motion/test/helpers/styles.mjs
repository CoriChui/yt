// The fixture Shorts styles the tests draw with. Neither is a look anyone picked: a real style comes from each
// video's own bakeoff and lives in its video.json shorts.style.
import fs from 'node:fs'

const read = (name) => JSON.parse(fs.readFileSync(new URL(`../fixtures/styles/${name}.json`, import.meta.url), 'utf8'))

export const plainStyle = () => read('plain')
export const steppedStyle = () => read('stepped')
