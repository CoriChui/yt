// A copy of the shipped library for a test, with the recipes folder emptied: a recipe saved on purpose
// (or a stray file) in the real folder must never change what a test counts or overwrites.
import { cpSync, mkdirSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { libraryDir } from '../lib/library/catalog.mjs'

export function copyLibrary(dest, src = libraryDir({})) {
  const recipes = join(src, 'recipes')
  cpSync(src, dest, { recursive: true, filter: (p) => dirname(p) !== recipes || basename(p) === '.gitkeep' })
  mkdirSync(join(dest, 'recipes'), { recursive: true })
}
