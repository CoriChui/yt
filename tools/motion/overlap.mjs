// Check the visible boxes of a marked subject and text on a paused HyperFrames timeline.
import { createRequire } from 'node:module'
import { extname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { isRecording } from '../../hooks/lib/context.mjs'
import { loadConfig } from '../core/lib/project.mjs'
import { chromePath } from './lib/hf.mjs'

const require = createRequire(import.meta.url)
export const USAGE = 'usage: yt motion overlap <index.html | motion.json --only shot [--final]> --hero "<selector>" --text "<selector>" [--timeline-start S]'

async function sampleProject(file, selectors, executablePath) {
  const { launch } = require('puppeteer-core')
  const browser = await launch({
    executablePath,
    headless: true,
    args: ['--disable-background-networking', '--mute-audio', '--hide-scrollbars'],
    timeout: 15000,
    protocolTimeout: 30000,
  })
  try {
    const page = await browser.newPage()
    await page.setOfflineMode(true)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('requestfailed', request => {
      if (/^https?:/i.test(request.url())) errors.push('the scene needs an external resource, use local project files')
    })
    await page.goto(pathToFileURL(file).href, { waitUntil: 'load', timeout: 15000 })
    const metadata = await page.evaluate(() => {
      const root = document.querySelector('[data-composition-id="root"]')
      if (!root || typeof window.__timelines?.root?.seek !== 'function') {
        throw new Error('expected a HyperFrames root with a seekable timeline')
      }
      const { width, height, fps, duration } = root.dataset
      return { width: +width, height: +height, fps: +fps, duration: +duration }
    })
    const { width, height, fps, duration } = metadata
    if (![width, height].every(n => Number.isInteger(n) && n > 0) ||
        ![fps, duration].every(n => Number.isFinite(n) && n > 0)) {
      throw new Error('the HyperFrames root must declare width, height, fps and duration')
    }
    const viewport = page.viewport()
    if (viewport?.width !== width || viewport?.height !== height) {
      await page.setViewport({ width, height })
      // Some scenes read the viewport when their timeline is created.
      errors.length = 0
      await page.reload({ waitUntil: 'load', timeout: 15000 })
    }
    const hits = await page.evaluate(async ({ hero, text, fps, frames }) => {
      await document.fonts.ready
      const root = document.querySelector('[data-composition-id="root"]')
      const timeline = window.__timelines.root
      const pick = (selector, role) => {
        const found = root.querySelectorAll(selector)
        if (found.length !== 1) throw new Error(`${role} selector must match one element in the root, found ${found.length}: ${selector}`)
        return found[0]
      }
      const subject = pick(hero, 'hero')
      const label = pick(text, 'text')
      if (subject.contains(label) || label.contains(subject)) throw new Error('pick separate hero and text elements')
      function visible(element) {
        if (getComputedStyle(element).visibility !== 'visible') return false
        for (let node = element; node; node = node.parentElement) {
          const style = getComputedStyle(node)
          if (style.display === 'none' || +style.opacity === 0 || style.contentVisibility === 'hidden') return false
        }
        return true
      }
      const intervals = []
      timeline.pause()
      for (let frame = 0; frame < frames; frame++) {
        timeline.seek(frame / fps, false)
        if (!visible(subject) || !visible(label)) continue
        const a = subject.getBoundingClientRect()
        const b = label.getBoundingClientRect()
        const bounds = root.getBoundingClientRect()
        const w = Math.min(a.right, b.right, bounds.right) - Math.max(a.left, b.left, bounds.left)
        const h = Math.min(a.bottom, b.bottom, bounds.bottom) - Math.max(a.top, b.top, bounds.top)
        if (w <= 0 || h <= 0) continue
        const area = w * h
        const last = intervals.at(-1)
        if (last?.end === frame) {
          last.end++
          last.area = Math.max(last.area, area)
        } else intervals.push({ start: frame, end: frame + 1, area })
      }
      return intervals
    }, { ...selectors, fps, frames: Math.max(1, Math.round(fps * duration)) })
    if (errors.length) throw new Error(errors[0])
    return { fps, duration, hits }
  } finally {
    await browser.close()
  }
}

export async function main(args) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      hero: { type: 'string' },
      text: { type: 'string' },
      only: { type: 'string' },
      final: { type: 'boolean' },
      'timeline-start': { type: 'string' },
      help: { type: 'boolean' },
    },
  })
  if (values.help) {
    console.log(USAGE)
    return true
  }
  const [input] = positionals
  const kinds = ['.html', '.json']
  const kind = extname(input ?? '')
  if (positionals.length !== 1 || !kinds.includes(kind) || !values.hero?.trim() || !values.text?.trim() ||
      (kind === '.json' ? !values.only?.trim() : values.only || values.final)) throw new Error(USAGE)
  const offset = Number(values['timeline-start'] ?? 0)
  if (!Number.isFinite(offset) || offset < 0) throw new Error('--timeline-start must be a nonnegative number of seconds')
  const executablePath = chromePath()
  if (!executablePath) throw new Error('no headless Chrome for HyperFrames, run yt doctor to check the setup')
  const inspect = file => sampleProject(file, { hero: values.hero, text: values.text }, executablePath)
  const file = resolve(input)
  let report
  if (kind === '.html') {
    if (isRecording(loadConfig(null).config, null)) throw new Error('OBS is recording, check the scene after recording')
    report = await inspect(file)
  } else {
    // Scene builds can decode media, so this uses the usual recording guard and render lock.
    const { main: prepare } = await import('./render.mjs')
    report = await prepare([file, '--only', values.only, ...(values.final ? ['--final'] : [])], { inspect })
  }
  const { fps, duration, hits } = report
  const time = s => (s + offset).toFixed(3)
  const clock = values['timeline-start'] === undefined ? 'shot time' : 'timeline time'
  if (!hits.length) {
    console.log(`No visible box overlap for ${values.hero} and ${values.text} at ${fps} fps.`)
    return true
  }
  for (const { start, end, area } of hits) {
    console.log(`${time(start / fps)}–${time(Math.min(end / fps, duration))} s (${clock}): ${values.hero} overlaps ${values.text} for ${end - start} frame(s), up to ${Math.round(area)} px²`)
  }
  return false
}
