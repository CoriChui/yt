import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { libraryDir } from '../lib/library/catalog.mjs'
import { copyLibrary } from './library-copy.mjs'
import { startLibrary, staticFile } from '../lib/library/server.mjs'

const setup = async (opts = {}) => {
  const dir = mkdtempSync(join(tmpdir(), 'motion-srv-'))
  copyLibrary(join(dir, 'lib'))
  const ui = join(dir, 'ui')
  mkdirSync(join(ui, 'fonts'), { recursive: true })
  writeFileSync(join(ui, 'index.html'), '<!doctype html><title>t</title>')
  writeFileSync(join(ui, 'app.js'), 'export {}')
  writeFileSync(join(ui, 'fonts', 'a.woff2'), 'font')
  writeFileSync(join(dir, 'secret.txt'), 'secret')
  const s = await startLibrary({ dir: join(dir, 'lib'), uiDir: ui, ...opts })
  return { dir, ui, lib: join(dir, 'lib'), s, base: s.url }
}
// raw request, so a path like /../ is sent as written
const raw = (url, { method = 'GET', body, path } = {}) =>
  new Promise((resolve, reject) => {
    const u = new URL(url)
    const req = http.request({ host: u.hostname, port: u.port, path: path ?? u.pathname, method, headers: body ? { 'content-type': 'application/json' } : {} }, (res) => {
      let t = ''
      res.on('data', (c) => (t += c))
      res.on('end', () => resolve({ code: res.statusCode, type: res.headers['content-type'], text: t }))
    })
    req.on('error', reject)
    if (body !== undefined) req.write(typeof body === 'string' ? body : JSON.stringify(body))
    req.end()
  })

test('serves the page, the ui files, compose.mjs and the three api lists', async () => {
  const { s, base } = await setup()
  try {
    assert.equal(new URL(base).hostname, '127.0.0.1')
    const page = await raw(base)
    assert.equal(page.code, 200)
    assert.match(page.type, /text\/html/)
    assert.equal((await raw(`${base}app.js`)).type.startsWith('text/javascript'), true)
    assert.equal((await raw(`${base}fonts/a.woff2`)).type, 'font/woff2')
    const c = await raw(`${base}compose.mjs`)
    assert.equal(c.code, 200)
    assert.match(c.text, /export function compose/)
    const comps = JSON.parse((await raw(`${base}api/components`)).text)
    assert.ok(comps.components.length >= 60)
    assert.deepEqual(comps.problems, [])
    assert.ok(JSON.parse((await raw(`${base}api/previews`)).text).kinds.camera)
    assert.deepEqual(JSON.parse((await raw(`${base}api/recipes`)).text).recipes, [])
  } finally {
    await s.close()
  }
})

test('a path without the token is a 404, and the bare token redirects to its folder', async () => {
  const { s, base } = await setup()
  try {
    const u = new URL(base)
    assert.equal((await raw(base, { path: '/' })).code, 404)
    assert.equal((await raw(base, { path: '/wrongtoken/api/components' })).code, 404)
    const r = await raw(base, { path: u.pathname.replace(/\/$/, '') })
    assert.equal(r.code, 302)
  } finally {
    await s.close()
  }
})

test('path traversal never leaves the ui folder', async () => {
  const { s, base, dir, ui } = await setup()
  try {
    const u = new URL(base)
    const tries = ['/../secret.txt', '/%2e%2e/secret.txt', '/..%2fsecret.txt', '/%2e%2e%2fsecret.txt', '/fonts/../../secret.txt', '/fonts/..%5c..%5csecret.txt', '/%00', '/.hidden', '/api/../secret.txt']
    for (const t of tries) {
      const r = await raw(base, { path: `${u.pathname.replace(/\/$/, '')}${t}` })
      assert.ok([404, 302, 400].includes(r.code) && !r.text.includes('secret'), `${t} gave ${r.code}`)
    }
    // a link inside the ui folder that points outside is refused
    symlinkSync(join(dir, 'secret.txt'), join(ui, 'link.txt'))
    assert.equal((await raw(`${base}link.txt`)).code, 404)
    assert.equal(staticFile(ui, ['..', 'secret.txt']), null)
    assert.equal(staticFile(ui, ['fonts']), null)
  } finally {
    await s.close()
  }
})

test('POST api/recipes saves a recipe with the composed prompt and answers the use line', async () => {
  const { s, base, lib } = await setup()
  try {
    const r = await raw(`${base}api/recipes`, { method: 'POST', body: { name: 'Pixel intro', target: 'hyperframes', lengthSec: 5, components: ['pixel-art', 'steps-ease'] } })
    assert.equal(r.code, 200)
    const out = JSON.parse(r.text)
    assert.equal(out.use, 'yt motion use pixel-intro')
    assert.match(out.recipe.prompt, /HyperFrames scene, 5 s/)
    assert.deepEqual(JSON.parse(readFileSync(join(lib, 'recipes', 'pixel-intro.json'), 'utf8')), out.recipe)
    assert.equal(JSON.parse((await raw(`${base}api/recipes`)).text).recipes.length, 1)
  } finally {
    await s.close()
  }
})

test('POST api/recipes refuses an overwrite unless asked, and refuses bad input', async () => {
  const { s, base, lib } = await setup()
  try {
    const body = { name: 'Same', components: ['flat-stage'] }
    assert.equal((await raw(`${base}api/recipes`, { method: 'POST', body })).code, 200)
    const again = await raw(`${base}api/recipes`, { method: 'POST', body: { ...body, note: 'new' } })
    assert.equal(again.code, 409)
    assert.equal(JSON.parse(readFileSync(join(lib, 'recipes', 'same.json'), 'utf8')).note, undefined)
    assert.equal((await raw(`${base}api/recipes`, { method: 'POST', body: { ...body, note: 'new', overwrite: true } })).code, 200)
    assert.equal(JSON.parse(readFileSync(join(lib, 'recipes', 'same.json'), 'utf8')).note, 'new')
    for (const bad of [{ name: 'x', id: '../escape', components: ['flat-stage'] }, { name: 'x', components: ['ghost'] }, { components: ['flat-stage'] }, { name: 'x', components: [] }, { name: 'x', id: 'a/b', components: ['flat-stage'] }]) {
      const r = await raw(`${base}api/recipes`, { method: 'POST', body: bad })
      assert.equal(r.code, 400, JSON.stringify(bad))
    }
    assert.equal((await raw(`${base}api/recipes`, { method: 'POST', body: 'not json' })).code, 400)
    assert.equal(existsSync(join(lib, '..', 'escape.json')), false)
    assert.deepEqual(readdirSync(join(lib, 'recipes')).sort(), ['.gitkeep', 'same.json'])
    assert.equal((await raw(`${base}api/recipes`, { method: 'PUT', body: {} })).code, 404)
  } finally {
    await s.close()
  }
})

test('the server stops itself after the idle minutes', async () => {
  const { s } = await setup({ idleMinutes: 0.0005 })
  await Promise.race([s.closed, new Promise((_, rej) => setTimeout(() => rej(new Error('did not stop')), 3000))])
})
