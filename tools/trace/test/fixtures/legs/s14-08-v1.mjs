// S14-08 v1 (rejected 2026-12-05 for stilt legs), its leg data only: body.json's outline and legs, drawn down to y 1040,
// camera 1.4 about (1330, 875), so the frame's foot (y 1021) cuts the legs with no foot in frame.
import fs from 'node:fs'
const body = JSON.parse(fs.readFileSync(new URL('s14-08-body.json', import.meta.url), 'utf8'))
export const seconds = 4.0
export const spec = { page: './page.mjs', camera: [{ at: 0, seconds: 0, scale: 1.4, x: 1330, y: 875 }], data: { body, legBottom: 1040 } }
