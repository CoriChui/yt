import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'

import puppeteer from 'puppeteer-core'

import { threeFiles, threeHead } from '../hf/_shared/three.mjs'
import { chromePath, writeProject } from '../lib/hf.mjs'

// A single node hinges 90 degrees around X in one second.
function hingeGlb({ external = false } = {}) {
  const halfSqrt = Math.SQRT1_2
  const data = Buffer.alloc(40)
  const samples = [0, 1, 0, 0, 0, 1, halfSqrt, 0, 0, halfSqrt]
  samples.forEach((value, i) => data.writeFloatLE(value, i * 4))
  const gltf = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: 'Hinge' }],
    animations: [{ name: 'Open', channels: [{ sampler: 0, target: { node: 0, path: 'rotation' } }], samplers: [{ input: 0, output: 1 }] }],
    buffers: [{ byteLength: data.length, ...(external ? { uri: 'hinge.bin' } : {}) }],
    bufferViews: [{ buffer: 0, byteLength: 8 }, { buffer: 0, byteOffset: 8, byteLength: 32 }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 2, type: 'SCALAR', min: [0], max: [1] },
      { bufferView: 1, componentType: 5126, count: 2, type: 'VEC4' },
    ],
  }
  const json = JSON.stringify(gltf)
  const padded = Buffer.from(json.padEnd(Math.ceil(Buffer.byteLength(json) / 4) * 4))
  const chunk = (bytes, kind) => {
    const header = Buffer.alloc(8)
    header.writeUInt32LE(bytes.length)
    header.write(kind, 4)
    return Buffer.concat([header, bytes])
  }
  const chunks = [chunk(padded, 'JSON'), ...(external ? [] : [chunk(data, 'BIN\0')])]
  const header = Buffer.alloc(12)
  header.write('glTF')
  header.writeUInt32LE(2, 4)
  header.writeUInt32LE(header.length + chunks.reduce((bytes, c) => bytes + c.length, 0), 8)
  return Buffer.concat([header, ...chunks])
}

const chrome = chromePath()
test('a local GLB clip gives the same poses on reverse and repeated HyperFrames seeks', { skip: !chrome && 'no HyperFrames headless Chrome', timeout: 30000 }, async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'yt-glb-prop-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const bundled = await threeFiles({ glb: true })
  const plain = await threeFiles()
  assert.equal(plain['vendor/three.min.js'].includes('window.ThreeGLB'), false)
  writeProject(dir, {
    ...bundled,
    'index.html': `<!doctype html>${threeHead()}`,
    '_assets/prop.glb': hingeGlb(),
    '_assets/external.glb': hingeGlb({ external: true }),
  })

  const browser = await puppeteer.launch({ headless: true, executablePath: chrome, args: ['--no-sandbox', '--allow-file-access-from-files'] })
  try {
    const page = await browser.newPage()
    const allowed = pathToFileURL(dir + path.sep).href
    await page.setRequestInterception(true)
    page.on('request', request => request.url().startsWith(allowed) ? request.continue() : request.abort())
    await page.goto(new URL('index.html', allowed).href)
    const poses = await page.evaluate(async () => {
      const ready = window.ThreeGLB.loadProp('_assets/prop.glb', { clip: 'Open' })
      window.ThreeStage.ready('root', ready)
      const results = []
      window.ThreeStage.onSeek(async time => {
        const prop = await ready
        prop.seek(time)
        results.push(prop.object.getObjectByName('Hinge').rotation.x)
      })
      for (const time of [-0.5, 0.5, 1, 2, 0.5, 0, 1]) {
        let draw
        window.dispatchEvent(new CustomEvent('hf-seek', { detail: { time, waitUntil: run => { draw = run } } }))
        await draw
      }
      return results
    })
    assert.deepEqual(poses.map(radians => Math.round(radians * 180 / Math.PI)), [0, 45, 90, 90, 45, 0, 90])
    assert.equal(poses[0], poses[5])
    assert.equal(poses[1], poses[4])
    assert.equal(poses[2], poses[3])
    assert.equal(poses[2], poses[6])
    assert.equal(await page.evaluate(async () => {
      const prop = await window.ThreeGLB.loadProp('_assets/prop.glb')
      return prop.object.getObjectByName('Hinge').rotation.x
    }), 0)
    await assert.rejects(page.evaluate(() => window.ThreeGLB.loadProp('_assets/prop.glb', { clip: 'Close' })), /no animation named "Close"/)
    await assert.rejects(page.evaluate(() => window.ThreeGLB.loadProp('_assets/external.glb', { clip: 'Open' })), /embed all buffers and textures/)
    await assert.rejects(page.evaluate(() => window.ThreeGLB.loadProp('../prop.glb')), /inside the shot project/)
  } finally {
    await browser.close()
  }
})
