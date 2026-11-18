// Static checks on the light table page: it works offline, draws every preview kind, and keeps compose logic in compose.mjs.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { libraryDir } from '../lib/library/catalog.mjs'

const UI = fileURLToPath(new URL('../library/ui/', import.meta.url))
const read = (f) => readFileSync(join(UI, f), 'utf8')
const PAGE = ['index.html', 'styles.css', 'app.js', 'previews.js', 'live.js', 'filter.js']

test('the page files exist and every local file they name is there', () => {
  for (const f of PAGE) assert.ok(existsSync(join(UI, f)), `${f} is missing`)
  const html = read('index.html')
  const refs = [...html.matchAll(/(?:src|href)="([^"#][^"]*)"/g)].map((m) => m[1])
  for (const css of read('styles.css').matchAll(/url\((["']?)([^"')]+)\1\)/g)) if (!css[2].startsWith('data:')) refs.push(css[2])
  for (const imp of read('app.js').matchAll(/from '\.\/([^']+)'/g)) refs.push(imp[1])
  assert.ok(refs.length > 4)
  for (const r of refs) {
    if (r === 'compose.mjs' || /^(data:|#|%23)/.test(r)) continue // compose.mjs is served from tools/motion/lib/library
    assert.ok(existsSync(join(UI, r)), `${r} is named by the page but not in ui/`)
  }
})

test('the page loads nothing from the network', () => {
  for (const f of PAGE) {
    const urls = [...read(f).matchAll(/https?:\/\/[^\s"'()]+/g)].map((m) => m[0]).filter((u) => !u.startsWith('http://www.w3.org/'))
    assert.deepEqual(urls, [], `${f} names a network address`)
  }
})

test('every vendored font has its licence next to it', () => {
  const files = readdirSync(join(UI, 'fonts'))
  const fonts = files.filter((f) => f.endsWith('.woff2'))
  const licences = files.filter((f) => /^OFL-.+\.txt$/.test(f)).map((f) => f.slice(4, -4))
  assert.ok(fonts.length >= 3)
  for (const f of fonts) assert.ok(licences.some((l) => f.startsWith(l)), `${f} has no OFL file`)
})

test('previews.js draws every preview kind the library declares', () => {
  const declared = Object.keys(JSON.parse(readFileSync(join(libraryDir({}), 'previews.json'), 'utf8')).kinds)
  const drawn = [...read('previews.js').matchAll(/^KINDS\.([a-z]+) = \{/gm)].map((m) => m[1])
  assert.deepEqual([...drawn].sort(), [...declared].sort())
})

test('generate, clashes and suggestions come from compose.mjs, not the page', () => {
  const app = read('app.js')
  assert.match(app, /import \{[^}]*\bcompose\b[^}]*\bclashesOf\b[^}]*\bsuggest\b[^}]*\} from '\.\/compose\.mjs'/)
  for (const name of ['compose', 'clashesOf', 'suggest', 'safeId']) {
    assert.doesNotMatch(app, new RegExp(`function ${name}\\b|(const|let) ${name}\\s*=`), `app.js defines its own ${name}`)
  }
})

test('the page copy has no em-dashes', () => {
  for (const f of PAGE) assert.ok(!read(f).includes('\u2014'), `${f} has an em-dash`)
})

test('the loupe marks an unverified number next to its source', () => {
  assert.match(read('app.js'), /x\.tag === 'UNVERIFIED' \? '<i class="unv">Unverified<\/i> ' : ''/)
  assert.match(read('styles.css'), /\.nums \.unv\{/)
})

test('the loupe lists a component\'s variants', () => {
  assert.match(read('app.js'), /m\.variants\?\.length \? `<div class="lsec"><h3>Variants<\/h3>/)
})
