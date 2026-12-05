// S14-06 as approved (2026-12-05), its leg data only: lying face down, both legs trailing along the floor behind him.
import fs from 'node:fs'
const fig = JSON.parse(fs.readFileSync(new URL('s14-06-figure.json', import.meta.url), 'utf8'))
export const seconds = fig.seconds
export const spec = { page: './page.mjs', camera: fig.camera, data: { body: { outline: fig.outline }, LEGS: fig.LEGS } }
