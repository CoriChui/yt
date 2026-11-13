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
