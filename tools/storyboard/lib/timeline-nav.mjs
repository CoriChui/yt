// Pure maths for the storyboard timeline: lane layout, click and key steps, playhead.
// No imports and no module state: navSource() returns the text of these functions so the
// page runs exactly the code the tests run. Each function names only its arguments and
// the other functions here. Every x on the page goes through timeToX, never a linear scale.

/** Block widths proportional to seconds, raised to minBlockPx; x is the running sum. */
export function laneLayout(beats, { pagePx, minBlockPx }) {
  let total = 0
  for (let i = 0; i < beats.length; i++) if (beats[i].end > total) total = beats[i].end
  const scale = total > 0 ? pagePx / total : 0
  const blocks = []
  let x = 0
  for (let i = 0; i < beats.length; i++) {
    const w = Math.max(minBlockPx, (beats[i].end - beats[i].start) * scale)
    blocks.push({ x, w })
    x += w
  }
  return { widthPx: x, blocks }
}

/** Index of the last beat whose start is <= t, clamped to the first and last beat. */
export function beatAt(beats, t) {
  let at = 0
  for (let i = 0; i < beats.length; i++) if (beats[i].start <= t) at = i
  return at
}

/** Index of the block holding x (the last block starting at or before x), clamped. A click uses this. */
export function beatAtX(layout, x) {
  let at = 0
  for (let i = 0; i < layout.blocks.length; i++) if (layout.blocks[i].x <= x) at = i
  return at
}

/** Lane x for a timeline time: block x plus the fraction of the block, clamped to the lane. */
export function timeToX(layout, beats, t) {
  if (!beats.length) return 0
  const i = beatAt(beats, t)
  const b = beats[i]
  const k = layout.blocks[i]
  const len = b.end - b.start
  let f = len > 0 ? (t - b.start) / len : 0
  if (f < 0) f = 0
  if (f > 1) f = 1
  const x = k.x + f * k.w
  return x < 0 ? 0 : x > layout.widthPx ? layout.widthPx : x
}

/** Timeline time for a lane x (inverse of timeToX), clamped to [0, total]. */
export function xToTime(layout, beats, x) {
  if (!beats.length) return 0
  let total = 0
  for (let i = 0; i < beats.length; i++) if (beats[i].end > total) total = beats[i].end
  const cx = x < 0 ? 0 : x > layout.widthPx ? layout.widthPx : x
  const i = beatAtX(layout, cx)
  const b = beats[i]
  const k = layout.blocks[i]
  let f = k.w > 0 ? (cx - k.x) / k.w : 0
  if (f < 0) f = 0
  if (f > 1) f = 1
  const t = b.start + f * (b.end - b.start)
  return t < 0 ? 0 : t > total ? total : t
}

/** Previous or next beat index, clamped at both ends. */
export function stepBeat(i, dir, count) {
  const j = i + dir
  return j < 0 ? 0 : j > count - 1 ? count - 1 : j
}

/** Draft video time v to timeline time: find the beat by previewStart, then offset inside it. */
export function videoToTimeline(draftBeats, v) {
  if (!draftBeats.length) return 0
  let at = 0
  for (let i = 0; i < draftBeats.length; i++) if (draftBeats[i].previewStart <= v) at = i
  const b = draftBeats[at]
  const t = b.start + (v - b.previewStart)
  return t < b.start ? b.start : t > b.end ? b.end : t
}

/** Timeline time t to draft video time: the part of the beat holding t, clamped to the last part when the draft has fewer parts than the cut has beats. */
export function timelineToVideo(draftBeats, beats, t) {
  if (!draftBeats.length) return 0
  const i = Math.min(beatAt(beats, t), draftBeats.length - 1)
  const b = draftBeats[i]
  const start = beats[i] ? beats[i].start : b.start
  return b.previewStart + Math.min(Math.max(t - start, 0), b.previewLen)
}

/** x for a scene label: at its scene's start, or at the left edge of the view while the scene is partly scrolled out, never past its end. */
export function labelX(x0, x1, textW, scrollLeft) {
  const follow = Math.min(scrollLeft + 4, x1 - textW - 4)
  return Math.max(x0 + 4, follow)
}

/** The new scrollTop of a box so a row shows, moving as little as possible (none when it already shows). */
export function scrollToRow(viewTop, viewH, rowTop, rowH) {
  if (rowTop < viewTop) return rowTop
  if (rowTop + rowH > viewTop + viewH) return rowTop + rowH - viewH
  return viewTop
}

/** A row's top inside a scroll box's content, from the two rects and the box's scrollTop (offsetTop would measure from the table). */
export function rowTopIn(rowRectTop, boxRectTop, scrollTop) {
  return rowRectTop - boxRectTop + scrollTop
}

/** Whether a selection may scroll the page: only one the user made (click or key). Load and playback move the list box only. */
export function movesPage(source) {
  return source === 'user'
}

/** The JS text of the functions above, for the page. */
export function navSource() {
  return [laneLayout, beatAt, beatAtX, timeToX, xToTime, stepBeat, videoToTimeline, timelineToVideo, labelX, scrollToRow, rowTopIn, movesPage]
    .map((fn) => fn.toString())
    .join('\n\n')
}
