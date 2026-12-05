// S14-08 as approved (2026-12-05), its leg data only: the same legs, camera 2.0 about (1120, 516) crops them under the collar.
import fs from 'node:fs'
const body = JSON.parse(fs.readFileSync(new URL('s14-08-body.json', import.meta.url), 'utf8'))
export const seconds = 4.0
export const spec = { page: './page.mjs', camera: [{ at: 0, seconds: 0, scale: 2.0, x: 1120, y: 516 }], data: { body, legBottom: 1040 } }
