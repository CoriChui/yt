#!/usr/bin/env node
// Stands in for the OCR helper in tests: skips --lang pairs, then prints one line per image.
// FAKE_OCR_SMALL_TEXT replaces the text for an image path that holds 320x180 (the packaging phone check).
// The box is FAKE_OCR_BOX (x,y,w,h, 0..1) or 0.1,0.1,0.5,0.05. The text is FAKE_OCR_TEXT, or "LEAKWORD" for frames at or after FAKE_OCR_LEAK_FROM (frame number).
const args = process.argv.slice(2)
const langs = []
while (args[0] === '--lang') { langs.push(args[1]); args.splice(0, 2) }
for (const p of args) {
  const n = Number((p.match(/(\d+)\.png$/) ?? [])[1] ?? 0)
  const leak = process.env.FAKE_OCR_LEAK_FROM && n >= Number(process.env.FAKE_OCR_LEAK_FROM)
  const text = p.includes('320x180') && process.env.FAKE_OCR_SMALL_TEXT ? process.env.FAKE_OCR_SMALL_TEXT : process.env.FAKE_OCR_TEXT ?? 'TIMER 10'
  console.log(`${p}\t${leak ? 'LEAKWORD here' : text}\t${process.env.FAKE_OCR_BOX ?? '0.1,0.1,0.5,0.05'}`)
  if (langs.length) console.log(`${p}\tlangs ${langs.join(',')}\t0.1,0.2,0.5,0.05`)
}
