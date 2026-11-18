// The free take page (free-page.html next to this file), read when asked so an edit shows on reload.
import fs from 'node:fs'

export const freePage = () => fs.readFileSync(new URL('./free-page.html', import.meta.url), 'utf8')
