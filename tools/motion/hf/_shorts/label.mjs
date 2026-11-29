// A stack panel's label (lib/short-label.mjs boxes): the name of a panel, drawn on the page in the style's plate and the ink
// role (the stage colour when the style has no plate). It shows with its beat and holds still.
import { frameOf } from '../../lib/short-time.mjs'
import { between, fr, plateCss, pos, role, typeStyle } from './html.mjs'

/** labels: [{ text, x, y, padX, padY, size }] in page pixels; the box x, y is the plate, the text sits inside it. */
export function labelsHtml(labels, style, { at, until, fps = 30 }) {
  return (labels ?? []).map((l) => {
    const plate = style.typePlate ? plateCss(style) : `;padding:${l.padY}px ${l.padX}px;margin:${-l.padY}px ${-l.padX}px;background:${role('stage')}`
    return `<div style="${pos(l.x + l.padX, l.y + l.padY)};${typeStyle(l.size, 'ink')}${plate}"${fr(between(frameOf(at, fps), frameOf(until, fps)))}>${l.text}</div>`
  }).join('')
}
