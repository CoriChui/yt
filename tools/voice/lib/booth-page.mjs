// The booth's page (booth-page.html next to this file), read when asked so an edit shows on reload. The page is a plain HTML file
// because it is mostly script; it imports ./follow.mjs and ./rules.mjs (booth-rules.mjs) from the booth server.
import fs from 'node:fs'

export const boothPage = () => fs.readFileSync(new URL('./booth-page.html', import.meta.url), 'utf8')
