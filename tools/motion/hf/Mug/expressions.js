// The Mug's six expressions, as drawn on channels/ai-stories/mug/sheets/expressions.png (owner-approved 2026-12-03).
// Each: the lid heights (a number in drawing units, null for wide open), the pupils' offsets from their canonical
// place, the brow paths, the marks it snaps on, and how far it drops the mug (shocked). The mouth is MOUTHS[name],
// shown only while the face is out from behind the mug. Plain ES module, bundled into the page.
export const EXPRESSIONS = Object.freeze({
  deadpan: { lids: { l: 280, r: 280 }, pupils: { l: { dx: 0, dy: 0 }, r: { dx: 0, dy: 0 } }, brows: { l: 'M150 252 Q182 244 214 250', r: 'M238 250 Q272 244 304 248' }, marks: [] },
  sceptical: { lids: { l: 286, r: 274 }, pupils: { l: { dx: 8, dy: 0 }, r: { dx: 8, dy: 0 } }, brows: { l: 'M150 260 Q182 256 214 260', r: 'M238 240 Q270 220 304 234' }, marks: [] },
  worried: { lids: { l: 276, r: 276 }, pupils: { l: { dx: -6, dy: -2 }, r: { dx: -6, dy: -2 } }, brows: { l: 'M150 256 Q180 248 212 238', r: 'M240 238 Q272 248 304 256' }, marks: ['sweat'] },
  shocked: { lids: { l: null, r: null }, pupils: { l: { dx: -6, dy: 0 }, r: { dx: -6, dy: 0 } }, pupilR: 4, brows: { l: 'M152 222 Q182 206 212 220', r: 'M240 220 Q270 206 300 222' }, marks: ['shock'], mugDrop: 26 },
  smug: { lids: { l: 287, r: 287 }, pupils: { l: { dx: 2, dy: 0 }, r: { dx: 2, dy: 0 } }, brows: { l: 'M150 254 Q182 248 214 252', r: 'M238 246 Q272 234 304 240' }, marks: [] },
  exhausted: { lids: { l: 293, r: 293 }, pupils: { l: { dx: -4, dy: 4 }, r: { dx: -4, dy: 4 } }, brows: { l: 'M148 262 Q178 248 212 250', r: 'M240 250 Q274 248 306 262' }, marks: ['bags', 'sigh'] },
})
