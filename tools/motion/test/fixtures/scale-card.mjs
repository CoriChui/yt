// A made-up card script for scale-check.test.mjs, with the contract the check expects: `--still t1,t2` writes one PNG per
// time named f<TT.TT>.png into $CW_STILLS, drawn at $CARD_SCALE times a 320x180 design box. CARD_BUG=flash places the
// flash in design units (not scaled), the mistake the check is for.
import { spawnSync } from 'node:child_process'
import path from 'node:path'

const S = Number(process.env.CARD_SCALE || 1)
const times = process.argv[process.argv.indexOf('--still') + 1].split(',').map(Number)
const bug = process.env.CARD_BUG === 'flash'
for (const t of times) {
  const boxes = [`drawbox=x=${40 * S}:y=${30 * S}:w=${100 * S}:h=${40 * S}:color=white@1:t=fill:replace=1`]
  // a flash that shows from 1 s on
  if (t >= 1) boxes.push(`drawbox=x=${bug ? 200 : 200 * S}:y=${bug ? 100 : 100 * S}:w=${60 * S}:h=${30 * S}:color=white@1:t=fill:replace=1`)
  const out = path.join(process.env.CW_STILLS, `f${t.toFixed(2).padStart(5, '0')}.png`)
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=c=black@0:s=${320 * S}x${180 * S},format=rgba,${boxes.join(',')}`, '-frames:v', '1', out])
  if (r.status !== 0) { console.error(String(r.stderr)); process.exit(1) }
}
