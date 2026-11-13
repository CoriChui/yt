import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PALETTE_EXEMPT, colourLiterals, paletteProblems } from '../lib/palette.mjs'

const realHfDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'hf')

test('the HyperFrames scenes and the shared stage write no colour literal', () => {
  assert.deepEqual(paletteProblems(realHfDir), [])
})

test('the exempt list is IntoTheScreen and its 3D stage, nothing else', () => {
  assert.deepEqual([...PALETTE_EXEMPT], ['IntoTheScreen/', '_shared/three-stage.js'])
})

test('colourLiterals finds hex, rgb, rgba, hsl and hsla literals', () => {
  const text = ["a = '#f00'", "b = '#ff0000'", "c = '#ff000080'", "d = 'rgb(1, 2, 3)'", "e = 'rgba(0,0,0,.5)'", "f = 'hsl(0 0% 0%)'", "g = 'hsla(10, 5%, 5%, 1)'"].join('\n')
  assert.deepEqual(colourLiterals(text), [
    { line: 1, literal: '#f00' }, { line: 2, literal: '#ff0000' }, { line: 3, literal: '#ff000080' },
    { line: 4, literal: 'rgb(1, 2, 3)' }, { line: 5, literal: 'rgba(0,0,0,.5)' }, { line: 6, literal: 'hsl(0 0% 0%)' },
    { line: 7, literal: 'hsla(10, 5%, 5%, 1)' },
  ])
})

test('an id selector, an HTML entity, a comment and a computed rgba are not literals', () => {
  assert.deepEqual(colourLiterals("#root{}\n'&#39;'\n// #ff0000\n`rgba(${r}, ${g}, ${b}, ${a})`"), [])
})

test('a stray literal in a scene folder fails with its file, line and the fix', () => {
  const dir = mkdtempSync(join(tmpdir(), 'palette-'))
  mkdirSync(join(dir, 'Foo'))
  mkdirSync(join(dir, 'IntoTheScreen'))
  writeFileSync(join(dir, 'Foo', 'scene.mjs'), "const a = look.ink\nconst b = '#123456'\n")
  writeFileSync(join(dir, 'IntoTheScreen', 'scene.mjs'), "const b = '#123456'\n")
  assert.deepEqual(paletteProblems(dir), ['Foo/scene.mjs:2 #123456: take colours from the look (hf/_shared/look.mjs), never a literal'])
})

test('named CSS colours are literals as values, in quotes or after a colon, any case', () => {
  assert.deepEqual(colourLiterals("a = 'white'\nb = \"Black\"\nc = `red`\nstyle: color: gray;\nd { border: 1px solid GREY; }\ne = { fill: 'navy' }"), [
    { line: 1, literal: 'white' }, { line: 2, literal: 'Black' }, { line: 3, literal: 'red' },
    { line: 4, literal: 'gray' }, { line: 5, literal: 'GREY' }, { line: 6, literal: 'navy' },
  ])
})

test('transparent, currentColor, inherit, identifiers and prose are not named colours', () => {
  const text = "a { background: transparent; color: currentColor; border-color: inherit; white-space: nowrap }\nconst whiteSpace = 1, blackout = 2\n// a red line\n/* the white one\n   and the black one */\nlabel = 'red line'\nx = { note: 'the red one' }"
  assert.deepEqual(colourLiterals(text), [])
})

test('modern colour functions, uppercase hex and multi-line calls are found with their start line', () => {
  const text = "a = 'OKLCH(0.5 0.1 20)'\nb = 'lab(50 1 2)'\nc = 'hwb(1 2% 3%)'\nd = 'color-mix(in srgb, var(--a), var(--b))'\ne = 'color(display-p3 1 0 0)'\nf = '#ABCDEF'\ng = `rgb(\n  1,\n  2,\n  3)`"
  assert.deepEqual(colourLiterals(text).map(h => h.line), [1, 2, 3, 4, 5, 6, 7])
  assert.equal(colourLiterals(text)[6].literal, 'rgb( 1, 2, 3)')
})

test('comments are stripped without moving line numbers; a URL slash pair is not a comment', () => {
  const text = "/* old: #fff\n   rgb(0,0,0) */\nconst u = 'http://x.test/a' // #000\nconst c = '#123456' /* #abc */\n<!-- #bbb -->"
  assert.deepEqual(colourLiterals(text), [{ line: 4, literal: '#123456' }])
})

test('a whole quoted string that is a colour word is flagged on purpose, even as text: scene text comes from props', () => {
  assert.deepEqual(colourLiterals("const who = 'Gold'\nconst tag = \"tan\"\nconst say = 'Gold medal'"), [{ line: 1, literal: 'Gold' }, { line: 2, literal: 'tan' }])
})

test('a relative colour passes only as a look variable with its own channels and an alpha', () => {
  const bad = ["a = 'rgb(from var(--ink) 255 0 0)'", "b = 'rgb(from white r g b)'", "c = 'hsl(from var(--ink) 120 s l)'", "d = 'rgb(from var(--ink) calc(r + 80) g b)'", "e = 'rgba(from #fff r g b / 0.5)'"].join('\n')
  // the last one is flagged twice: the relative colour, and the hex inside it
  assert.deepEqual(colourLiterals(bad).map(h => h.line), [1, 2, 3, 4, 5, 5])
  assert.equal(colourLiterals(bad)[5].literal, '#fff')
  assert.equal(colourLiterals(bad)[0].literal, 'rgb(from var(--ink) 255 0 0)')
  assert.equal(colourLiterals(bad)[3].literal, 'rgb(from var(--ink) calc(r + 80) g b)')
  // the kit's tint(): written out, and as the template it is in the source
  const good = ["a = 'rgb(from var(--light) r g b / 0.035)'", "b = 'rgb(from var(--shadow) r g b)'", "c = 'hsla(from var(--c-ink) h s l / .5)'", 'const tint = (v, a) => `rgb(from var(${v}) r g b / ${Math.round(a * 1000) / 1000})`'].join('\n')
  assert.deepEqual(colourLiterals(good), [])
})

test('css, html and js files are scanned, and the exempt stage path is skipped', () => {
  const dir = mkdtempSync(join(tmpdir(), 'palette-'))
  mkdirSync(join(dir, 'Foo'))
  mkdirSync(join(dir, '_shared'))
  writeFileSync(join(dir, 'Foo', 'a.css'), 'a {\n  color: #fff;\n}\n')
  writeFileSync(join(dir, 'Foo', 'b.html'), '<p>\n<i style="color: white">x</i></p>\n')
  writeFileSync(join(dir, 'Foo', 'c.js'), "var c = 'rgb(1,2,3)'\n")
  writeFileSync(join(dir, '_shared', 'three-stage.js'), "var c = '#ffffff'\n")
  const fix = 'take colours from the look (hf/_shared/look.mjs), never a literal'
  assert.deepEqual(paletteProblems(dir), [`Foo/a.css:2 #fff: ${fix}`, `Foo/b.html:2 white: ${fix}`, `Foo/c.js:1 rgb(1,2,3): ${fix}`])
})

test('a colour in a var() fallback is a literal: a name, a hex or a colour function after the first top-level comma', () => {
  const bad = [
    "a = 'color:var(--nope, red)'",
    'b = `rgb(from var(--nope, red) r g b)`',
    "c = 'background: var(--x, #fff)'",
    "d = 'fill: var(--x, rgb(${r}, ${g}, ${b}))'",
    "e = 'stroke: var(--x, var(--y, Navy))'",
    "f = 'color: var(--x,oklch(0.5 0.1 20))'",
  ].join('\n')
  const hits = colourLiterals(bad)
  for (let line = 1; line <= 6; line++) assert.ok(hits.some(h => h.line === line && h.literal.startsWith('var(')), `line ${line}: ${JSON.stringify(hits)}`)
  assert.ok(hits.some(h => h.literal === 'var(--nope, red)'))
  // a look variable, a plain fallback, a nested look variable, a template name and a font list are not literals
  const good = ["a = 'color: var(--ink)'", "b = 'width: var(--w, 10px)'", "c = 'color: var(--ink, var(--dim))'", 'd = `var(${v})`', "e = 'font: var(--font, Inter, sans-serif)'", "f = 'margin: var(--m, calc(1px + 2px))'", "g = \"a{font-family:var(--f, 'Red Hat Display')}\"", "h = 'a{color:var(--x, transparent)}'"].join('\n')
  assert.deepEqual(colourLiterals(good), [])
})

test('a string that is a var() name with a colour fallback is a literal, so a template var() cannot take one in', () => {
  const hits = colourLiterals("const v = '--nope, red'\nconst t = `rgb(from var(${v}) r g b)`\nconst w = '--ink, var(--dim)'")
  assert.deepEqual(hits, [{ line: 1, literal: '--nope, red' }])
})
