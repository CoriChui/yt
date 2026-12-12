#!/usr/bin/env node
// yt fal models                                  the models yt knows, their endpoint ids and unit prices (live, from fal)
// yt fal run <model> --prompt "<text>" [--image <file> ...] [--end-image <file>] [--seed N] [--set key=value ...]
//        [--out <dir>] [--name <file stem>] [--yes] [--dry]
//   Runs one model on fal.ai through the queue (submit, poll, download) and saves the result in <out>, by default
//   ~/Movies/yt/<slug>/fal/ for the video folder you are in. Local images are uploaded to fal first. The key is read from
//   the Keychain (service fal-api-key) at call time and never printed or stored. Every call is appended to <out>/fal-log.jsonl
//   (model, endpoint, payload without images, seed, estimated cost, seconds, file), so spend can be totalled with `yt fal spend`.
//   --dry prints the payload and the estimated cost and calls nothing. A job estimated at more than $0.50 needs --yes.
// yt fal spend [--out <dir>]                     total of the estimated costs in the log
// See skills/fal/SKILL.md. Models: image, edit, wan3, seedance-flash, seedance-mini, kling, hailuo, wan22.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { keychainSecret } from '../core/lib/keychain.mjs'
import { resolveProjectRoot } from '../core/lib/project.mjs'

const QUEUE = 'https://queue.fal.run/'
const PRICE_API = 'https://api.fal.ai/v1/models/pricing?endpoint_id='
const MAX_FREE_COST = 0.5
const EXTRA_IMAGE_PRICE = 0.0045 // edit model: each input image after the first
export const MAX_EDIT_IMAGES = 10

// Field names and enums are from fal's own OpenAPI schemas, checked 2026-12-07. Defaults here are the cheap draft settings.
export const MODELS = {
  image: { endpoint: 'bytedance/seedream/v5/pro/text-to-image', kind: 'image', defaults: { image_size: 'landscape_16_9', output_format: 'png' }, note: 'Seedream 5 Pro, text to image. No seed field.' },
  edit: { endpoint: 'bytedance/seedream/v5/pro/edit', kind: 'edit', images: 'image_urls', defaults: { image_size: 'landscape_16_9', output_format: 'png', enhance_prompt_mode: 'standard' }, note: 'Seedream 5 Pro edit. Changes one element, keeps the rest. Up to 10 images, the first is the one edited. No seed.' },
  wan3: { endpoint: 'alibaba/wan-3.0/image-to-video', kind: 'video', image: 'start_image_url', endImage: 'end_image_url', seconds: true, defaults: { resolution: '480p', duration: 5, audio: false, enable_prompt_expansion: false }, note: 'Wan 3.0. Start and end frame. Has a seed.' },
  'seedance-flash': { endpoint: 'bytedance/seedance-2.5/flash/image-to-video', kind: 'video', image: 'image_url', endImage: 'end_image_url', tokens: true, defaults: { resolution: '480p', duration: '5', generate_audio: false }, note: 'Seedance 2.5 Flash. Hero moments. No seed field.' },
  'seedance-mini': { endpoint: 'bytedance/seedance-2.0/mini/image-to-video', kind: 'video', image: 'image_url', endImage: 'end_image_url', tokens: true, defaults: { resolution: '480p', duration: '5', generate_audio: false }, note: 'Seedance 2.0 Mini. Cheapest Seedance.' },
  kling: { endpoint: 'fal-ai/kling-video/v3/turbo/standard/image-to-video', kind: 'video', image: 'image_url', seconds: true, defaults: { duration: '5' }, note: 'Kling 3 Turbo. Dearer per second.' },
  hailuo: { endpoint: 'fal-ai/minimax/hailuo-02/standard/image-to-video', kind: 'video', image: 'image_url', seconds: true, defaults: { resolution: '768P', duration: '6', prompt_optimizer: false }, note: 'Hailuo 02 Standard.' },
  wan22: { endpoint: 'fal-ai/wan/v2.2-a14b/image-to-video/turbo', kind: 'video', image: 'image_url', perVideo: true, defaults: { resolution: '480p' }, note: 'Wan 2.2 Turbo. Flat price per video.' },
}

const fail = (m, code = 1) => {
  console.error(`yt fal: ${m}`)
  process.exit(code)
}

export function parseArgs(argv) {
  const o = { set: {}, flags: new Set(), pos: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const val = () => {
      if (i + 1 >= argv.length) throw new Error(`${a} needs a value`)
      return argv[++i]
    }
    if (a === '--prompt') o.prompt = val()
    else if (a === '--image') {
      const v = val()
      o.image = o.image ?? v // the first one, for models that take a single image
      ;(o.images ??= []).push(v)
    }
    else if (a === '--end-image') o.endImage = val()
    else if (a === '--seed') o.seed = Number(val())
    else if (a === '--out') o.out = val()
    else if (a === '--name') o.name = val()
    else if (a === '--set') {
      const kv = val()
      const eq = kv.indexOf('=')
      if (eq < 1) throw new Error('--set needs key=value')
      let v = kv.slice(eq + 1)
      try { v = JSON.parse(v) } catch { /* a plain string */ }
      o.set[kv.slice(0, eq)] = v
    } else if (a === '--yes' || a === '--dry') o.flags.add(a.slice(2))
    else if (a.startsWith('--')) throw new Error(`unknown flag ${a}`)
    else o.pos.push(a)
  }
  return o
}

/** The payload for a model: defaults, then --set, then the seed and the prompt. Image fields are filled in by the caller. */
export function buildPayload(model, { prompt, seed, set = {} }) {
  const m = MODELS[model]
  const p = { prompt, ...m.defaults, ...set }
  if (seed != null && !Number.isNaN(seed)) p.seed = seed
  return p
}

/** Rough cost in dollars from a unit price. Token models are billed by tokens, so no estimate (null). */
export function estimate(model, payload, price, images = 0) {
  const m = MODELS[model]
  if (price == null) return null
  if (m.kind === 'edit') return price * (payload.num_images ?? 1) + EXTRA_IMAGE_PRICE * Math.max(0, images - 1)
  if (m.kind === 'image') return price * (payload.num_images ?? 1)
  if (m.perVideo) return price
  if (m.seconds) return price * Number(payload.duration ?? 5)
  return null
}

const apiKey = () => keychainSecret({ service: 'fal-api-key', account: null })
const headers = (key) => ({ Authorization: `Key ${key}`, 'Content-Type': 'application/json' })

async function call(url, key, body) {
  const r = await fetch(url, { method: body ? 'POST' : 'GET', headers: headers(key), body: body ? JSON.stringify(body) : undefined })
  const text = await r.text()
  if (!r.ok) throw new Error(`${r.status} ${text.slice(0, 400)}`)
  return JSON.parse(text)
}

async function unitPrice(endpoint, key) {
  // the pricing endpoint rate-limits (429) after a few quick calls, so wait and try again
  for (let i = 0; i < 4; i++) {
    try {
      const d = await call(PRICE_API + endpoint, key)
      return d.prices?.[0] ?? null
    } catch (e) {
      if (!String(e.message).startsWith('429')) return null
      await new Promise((r) => setTimeout(r, 1500 * (i + 1)))
    }
  }
  return null
}

const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' }

/** Uploads a local image to fal's CDN and returns its URL. Falls back to a data URI (worked in earlier runs) if the upload is refused. */
export async function upload(file, key) {
  const buf = fs.readFileSync(file)
  const type = MIME[path.extname(file).toLowerCase()]
  if (!type) throw new Error(`${file}: only png, jpg and webp images`)
  try {
    const init = await call('https://rest.fal.ai/storage/upload/initiate?storage_type=fal-cdn-v3', key, { file_name: path.basename(file), content_type: type })
    const put = await fetch(init.upload_url, { method: 'PUT', headers: { 'Content-Type': type }, body: buf })
    if (!put.ok) throw new Error(`PUT ${put.status}`)
    return init.file_url
  } catch {
    return `data:${type};base64,${buf.toString('base64')}`
  }
}

function outDir(o) {
  if (o.out) return path.resolve(o.out)
  const root = resolveProjectRoot({ cwd: process.cwd(), env: process.env })
  if (!root) fail('not in a video folder: pass --out <dir>', 2)
  const slug = JSON.parse(fs.readFileSync(path.join(root, 'video.json'), 'utf8')).slug
  return path.join(os.homedir(), 'Movies', 'yt', slug, 'fal')
}

async function run(o) {
  const [model] = o.pos
  const m = MODELS[model]
  if (!m) fail(`unknown model "${model ?? ''}". Models: ${Object.keys(MODELS).join(', ')}`, 2)
  if (!o.prompt) fail('--prompt is required', 2)
  const imgs = o.images ?? []
  if (m.kind === 'edit') {
    if (!imgs.length) fail(`${model} edits pictures: pass --image <file> (the first is the one edited)`, 2)
    if (imgs.length > MAX_EDIT_IMAGES) fail(`${model} takes at most ${MAX_EDIT_IMAGES} images, got ${imgs.length}`, 2)
    if (o.endImage) fail(`${model} takes no --end-image`, 2)
  } else if (imgs.length > 1) fail(`${model} takes one --image`, 2)
  if (m.kind === 'video' && !o.image) fail(`${model} is image to video: pass --image <file>`, 2)
  if (m.kind === 'image' && (o.image || o.endImage)) fail(`${model} is text to image and takes no --image`, 2)
  const payload = buildPayload(model, o)
  const key = apiKey()
  const price = await unitPrice(m.endpoint, key)
  const est = estimate(model, payload, price?.unit_price, imgs.length)
  const priceText = price ? `$${price.unit_price} per ${price.unit}` : 'price unknown'
  const estText = est != null ? `about $${est.toFixed(2)}` : 'billed by tokens, check the unit price'
  console.log(`${model} (${m.endpoint}): ${priceText}, ${estText}`)
  if (o.flags.has('dry')) {
    console.log(JSON.stringify({ ...payload, ...(m.kind === 'edit' ? { [m.images]: imgs.map((f) => `<${f}>`) } : o.image && { [m.image]: `<${o.image}>` }), ...(o.endImage && { [m.endImage]: `<${o.endImage}>` }) }, null, 2))
    return
  }
  if (est != null && est > MAX_FREE_COST && !o.flags.has('yes')) fail(`estimated $${est.toFixed(2)} is over $${MAX_FREE_COST}: add --yes to run it`, 2)
  if (m.kind === 'edit') {
    payload[m.images] = []
    for (const f of imgs) payload[m.images].push(await upload(path.resolve(f), key))
  } else if (o.image) payload[m.image] = await upload(path.resolve(o.image), key)
  if (o.endImage) {
    if (!m.endImage) fail(`${model} takes no --end-image`, 2)
    payload[m.endImage] = await upload(path.resolve(o.endImage), key)
  }
  const dir = outDir(o)
  fs.mkdirSync(dir, { recursive: true })
  const t0 = Date.now()
  let sub = await call(QUEUE + m.endpoint, key, payload)
  for (;;) {
    const st = await call(sub.status_url, key)
    if (st.status === 'COMPLETED') break
    await new Promise((r) => setTimeout(r, 5000))
  }
  const res = await call(sub.response_url, key) // a failed job throws here, with fal's message
  const file = res.video ?? res.images?.[0]
  if (!file?.url) fail(`no file in the result: ${JSON.stringify(res).slice(0, 300)}`)
  const ext = path.extname(new URL(file.url).pathname) || (m.kind === 'video' ? '.mp4' : '.png')
  const stem = o.name ?? `${model}-${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}`
  const dest = path.join(dir, stem + ext)
  const dl = await fetch(file.url)
  if (!dl.ok) fail(`download failed: ${dl.status}`)
  fs.writeFileSync(dest, Buffer.from(await dl.arrayBuffer()))
  const seconds = Math.round((Date.now() - t0) / 1000)
  const logged = { ...payload }
  if (m.kind === 'edit') logged[m.images] = imgs.map((f) => path.resolve(f))
  else for (const f of [m.image, m.endImage]) if (f && logged[f]) logged[f] = o.image && f === m.image ? path.resolve(o.image) : path.resolve(o.endImage)
  fs.appendFileSync(path.join(dir, 'fal-log.jsonl'), JSON.stringify({ at: new Date().toISOString(), model, endpoint: m.endpoint, payload: logged, seed: res.seed ?? payload.seed ?? null, estCost: est, seconds, file: dest }) + '\n')
  console.log(`${dest}\n${seconds}s, seed ${res.seed ?? payload.seed ?? 'none'}${est != null ? `, about $${est.toFixed(2)}` : ''}`)
}

async function models() {
  const key = apiKey()
  for (const [name, m] of Object.entries(MODELS)) {
    const p = await unitPrice(m.endpoint, key)
    console.log(`${name.padEnd(15)} ${m.endpoint}  ${p ? `$${p.unit_price}/${p.unit}` : 'price ?'}  ${m.note}`)
  }
}

function spend(o) {
  const log = path.join(outDir(o), 'fal-log.jsonl')
  if (!fs.existsSync(log)) return console.log('no calls logged yet')
  const rows = fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
  const total = rows.reduce((s, r) => s + (r.estCost ?? 0), 0)
  console.log(`${rows.length} calls, about $${total.toFixed(2)} (token-billed calls count as 0)`)
}

export async function main(argv) {
  const [sub, ...rest] = argv
  let o
  try {
    o = parseArgs(rest)
  } catch (e) {
    fail(e.message, 2)
  }
  try {
    if (sub === 'run') await run(o)
    else if (sub === 'models') await models()
    else if (sub === 'spend') spend(o)
    else fail('usage: yt fal models | run <model> --prompt "..." [--image f] | spend', 2)
  } catch (e) {
    fail(e.message)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2))
