// The faces a HyperFrames shot draws with: the files, their licences, the font stack rule, the glyph check and the
// width ratios. fonts.json was measured once from the upstream files; these tests read it, they never need fontTools.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { FACES, faceOf, fontCss, fontFiles, missingGlyphs } from '../hf/_shared/fonts.mjs'
import { ratioOf } from '../hf/_shared/look.mjs'
import { FONT_RATIO } from '../lib/layout.mjs'
import { hfSceneHash } from '../lib/cache.mjs'
import { loadConfig } from '../../core/lib/project.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const FONTS = path.join(here, '..', 'hf', '_shared', 'fonts')
const { config } = loadConfig(null)
const sha256 = buf => crypto.createHash('sha256').update(buf).digest('hex')
const inter = FACES.find(f => f.family === 'Inter')
const mono = FACES.find(f => f.family === 'JetBrains Mono')
const martian = FACES.find(f => f.family === 'Martian Mono')

const made = []
after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }) })

test('every embedded face is listed with its sha256, licence file and source, and nothing else is in fonts/', () => {
  assert.deepEqual(FACES.map(f => [f.family, f.style]), [['Inter', 'normal'], ['JetBrains Mono', 'normal'], ['Martian Mono', 'normal'], ['Instrument Serif', 'normal'], ['Instrument Serif', 'italic']])
  const want = new Set(['fonts.json'])
  for (const f of FACES) {
    const bytes = fs.readFileSync(path.join(FONTS, f.file))
    assert.equal(sha256(bytes), f.sha256, `${f.file} matches its sha256`)
    // the licence names the same holder as the font's own name table; one writes "(c)" and the other does not
    const licence = fs.readFileSync(path.join(FONTS, f.licence), 'utf8').replace(/\s*\(c\)/gi, '')
    assert.ok(licence.toUpperCase().includes('SIL OPEN FONT LICENSE'), `${f.licence} is the OFL`)
    // Martian Mono's file says "Copyright 2020 ..." and its upstream licence text says 2021: the holder is the same, the year is not compared
    const noYear = t => t.replace(/Copyright \d{4}/g, 'Copyright')
    assert.ok(noYear(licence).includes(noYear(f.copyright)), `${f.licence} carries "${f.copyright}"`)
    assert.match(f.licenceUrl, /^https:\/\/raw\.githubusercontent\.com\//)
    if (f.source.copiedFrom) {
      // a face copied from the ep1 project's own folder (read only there), with the upstream release it matches
      assert.match(f.source.copiedFrom, /^nes-rebuild\/tools\/hyperframes\/fonts\//)
      assert.match(f.source.release, /^https:\/\/github\.com\/[^/]+\/[^/]+\/releases\/tag\/v\d/)
    } else if (f.source.tag) {
      // a release: the tag's own asset
      assert.match(f.source.url, /^https:\/\/github\.com\/[^/]+\/[^/]+\/releases\/download\//)
      assert.match(f.source.tag, /^v\d/)
      assert.ok(f.source.url.includes(`/${f.source.tag}/`), 'the URL is the tag\'s own release asset')
    } else {
      // a repo with no releases (Instrument Serif): the file at one pinned commit
      assert.match(f.source.commit, /^[0-9a-f]{40}$/)
      assert.ok(f.source.url.startsWith(`https://raw.githubusercontent.com/`) && f.source.url.includes(`/${f.source.commit}/${f.source.path}`), f.source.url)
    }
    assert.match(f.source.downloaded, /^\d{4}-\d{2}-\d{2}$/)
    assert.ok(f.source.path, 'the path inside the release archive or the repo')
    assert.ok(f.version && f.weight[0] <= f.weight[1])
    assert.ok(['normal', 'italic'].includes(f.style))
    want.add(f.file).add(f.licence)
  }
  const there = fs.readdirSync(FONTS).filter(n => !n.startsWith('.')).sort()
  assert.deepEqual(there, [...want].sort())
})

test('faceOf takes the first family of a stack and refuses one that is not embedded', () => {
  assert.equal(faceOf("Inter, -apple-system, sans-serif", 'font').family, 'Inter')
  assert.equal(faceOf("'JetBrains Mono', Menlo, monospace", 'mono').family, 'JetBrains Mono')
  assert.equal(faceOf('"JetBrains Mono"', 'mono').family, 'JetBrains Mono')
  assert.throws(() => faceOf('Georgia, serif', 'font'), { message: 'look.motion.font is "Georgia, serif": a HyperFrames shot draws only the embedded faces (Inter, JetBrains Mono, Martian Mono, Instrument Serif). Put one of them first.' })
  assert.throws(() => faceOf('Menlo, monospace', 'mono'), { message: 'look.motion.mono is "Menlo, monospace": a HyperFrames shot draws only the embedded faces (Inter, JetBrains Mono, Martian Mono, Instrument Serif). Put one of them first.' })
  assert.throws(() => faceOf("-apple-system, Inter", 'font'), /look\.motion\.font/)
})

test('the default stacks start with the embedded faces and keep the old system faces after them', () => {
  assert.equal(config.look.motion.font, "Inter, -apple-system, 'Helvetica Neue', Arial, sans-serif")
  assert.equal(config.look.motion.mono, "'JetBrains Mono', Menlo, monospace")
  assert.equal(faceOf(config.look.motion.font, 'font'), inter)
  assert.equal(faceOf(config.look.motion.mono, 'mono'), mono)
})

test('the 06 look draws with Martian Mono; the old look keeps Inter and JetBrains Mono for Remotion and old lists', () => {
  const { hf } = config.look.motion
  assert.equal(faceOf(hf.font, 'font'), martian)
  assert.equal(faceOf(hf.mono, 'mono'), martian)
})

test('missingGlyphs lists what a face does not draw', () => {
  assert.deepEqual(missingGlyphs('ship it 🚀', inter), ['🚀'])
  assert.deepEqual(missingGlyphs('Café, “quoted” × 2 at 15:04 → Привет', inter), [])
  assert.deepEqual(missingGlyphs('🚀 a 🚀\tb\n🎉', mono), ['🚀', '🎉'], 'each once, in order, whitespace ignored')
  assert.deepEqual(missingGlyphs('', inter), [])
})

test('fontCss declares each face from its file with its weight range and font-display block', () => {
  const css = fontCss()
  const blocks = css.match(/@font-face\s*\{[^}]*\}/g)
  assert.equal(blocks.length, FACES.length)
  FACES.forEach((f, i) => {
    const b = blocks[i]
    assert.ok(b.includes(`font-family:'${f.family}'`), b)
    assert.ok(b.includes(`url(./fonts/${f.file})`), b)
    assert.ok(b.includes(`font-weight:${f.weight[0]} ${f.weight[1]}`), b)
    assert.ok(b.includes(`font-style:${f.style}`), b)
    if (f.stretch) assert.ok(b.includes(`font-stretch:${f.stretch[0]}% ${f.stretch[1]}%`), b)
    else assert.ok(!b.includes('font-stretch'), b)
    assert.ok(b.includes('font-display:block'), b)
  })
  const files = fontFiles()
  assert.deepEqual(Object.keys(files).sort(), FACES.map(f => `fonts/${f.file}`).sort())
  for (const f of FACES) assert.equal(sha256(files[`fonts/${f.file}`]), f.sha256)
})

test('FONT_RATIO is the ratio measured from the embedded faces, and mono is wider than sans', () => {
  assert.deepEqual(FONT_RATIO, { sans: inter.ratio, mono: mono.ratio })
  assert.ok(FONT_RATIO.mono > FONT_RATIO.sans)
  assert.equal(inter.ratioWeight, 600)
  assert.equal(mono.ratioWeight, 400)
  for (const r of Object.values(FONT_RATIO)) assert.ok(r > 0.3 && r < 0.8)
})

test('a font file under _shared counts in a HyperFrames key', () => {
  const hf = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-hf-fonts-')))
  made.push(hf)
  fs.mkdirSync(path.join(hf, 'A'))
  fs.writeFileSync(path.join(hf, 'A', 'scene.mjs'), "import { fontCss } from '../_shared/fonts.mjs'\nexport const build = () => fontCss()\n")
  fs.mkdirSync(path.join(hf, '_shared', 'fonts'), { recursive: true })
  fs.writeFileSync(path.join(hf, '_shared', 'fonts.mjs'), 'export const fontCss = () => ""\n')
  fs.writeFileSync(path.join(hf, '_shared', 'fonts', 'x.woff2'), Buffer.from([0x77, 0x4f, 0x46, 0x32, 1, 2, 3]))
  // hfSceneHash keeps its answer per folder for the run, so the edited folder is hashed as a fresh copy
  const copy = () => { const c = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-hf-fonts-copy-'))); made.push(c); fs.cpSync(hf, c, { recursive: true }); return c }
  const a = hfSceneHash(copy(), 'A')
  assert.equal(hfSceneHash(copy(), 'A'), a, 'the same files give the same hash')
  fs.writeFileSync(path.join(hf, '_shared', 'fonts', 'x.woff2'), Buffer.from([0x77, 0x4f, 0x46, 0x32, 1, 2, 4]))
  assert.notEqual(hfSceneHash(copy(), 'A'), a)
})

// Instrument Serif: an optional accent face (look.motion.serif), always in italic; the 06 look does not use it
const serifItalic = FACES.find(f => f.family === 'Instrument Serif' && f.style === 'italic')

test('Instrument Serif comes in normal and italic, each with its own file, measured ratio and the OFL', () => {
  const serifs = FACES.filter(f => f.family === 'Instrument Serif')
  assert.deepEqual(serifs.map(f => [f.style, f.file]), [['normal', 'InstrumentSerif-Regular.woff2'], ['italic', 'InstrumentSerif-Italic.woff2']])
  for (const f of serifs) {
    assert.equal(f.licence, 'OFL-InstrumentSerif.txt')
    assert.deepEqual(f.weight, [400, 400])
    assert.ok(f.ratio > 0.3 && f.ratio < 0.4, `${f.style} ratio ${f.ratio}: a narrow serif`)
  }
})

test('faceOf finds a face by family and style, and says when the style is missing', () => {
  assert.equal(faceOf("'Instrument Serif', Georgia, serif", 'serif', 'italic'), serifItalic)
  assert.equal(faceOf("'Instrument Serif', Georgia, serif", 'serif').style, 'normal')
  assert.equal(faceOf('Inter', 'font').style, 'normal')
  assert.throws(() => faceOf('Inter', 'serif', 'italic'), { message: 'look.motion.serif is "Inter": Inter is embedded only upright; the italic faces are Instrument Serif.' })
})

test('missingGlyphs on the serif names what it does not draw', () => {
  assert.deepEqual(missingGlyphs('one line', serifItalic), [])
  assert.deepEqual(missingGlyphs('one 🚀', serifItalic), ['🚀'])
})

test('the 06 look sets no serif; the embedded italic serif stays available for a video that names it', () => {
  assert.ok(!('serif' in config.look.motion.hf))
  assert.equal(faceOf("'Instrument Serif', Georgia, serif", 'serif', 'italic'), serifItalic)
})

// Martian Mono: the one face of the 06 look, always at width 112.5%
test('Martian Mono is embedded as version 1.000 with its licence, both axes, the width the look uses and a measured ratio', () => {
  assert.equal(martian.version, 'Version 1.000')
  assert.equal(martian.file, 'MartianMono-VF.ttf')
  assert.equal(martian.licence, 'OFL-MartianMono.txt')
  assert.deepEqual(martian.weight, [100, 800])
  assert.deepEqual(martian.stretch, [75, 112.5])
  assert.equal(martian.useStretch, 112.5)
  assert.deepEqual(martian.weights, [400, 500, 700])
  assert.equal(martian.style, 'normal')
  assert.match(martian.source.copiedFrom, /MartianMono-VF\.ttf$/)
  assert.equal(martian.source.tag, undefined)
  // a monospace face is as wide in every weight; at 112.5% an advance is 750 of 1000 units
  assert.equal(martian.ratio, 0.75)
  assert.equal(martian.ratioWeight, 400)
  assert.deepEqual(missingGlyphs('Café “quoted” → Привет 15:04', martian), [])
  assert.deepEqual(missingGlyphs('ship 🚀', martian), ['🚀'])
})

test('ratioOf gives the ratio of the look\'s own face, and the Inter and JetBrains Mono ones for the old look', () => {
  const { hf, ...old } = config.look.motion
  assert.equal(ratioOf(old, 'font'), inter.ratio)
  assert.equal(ratioOf(old, 'mono'), mono.ratio)
  assert.equal(ratioOf({ ...old, ...hf }, 'font'), 0.75)
  assert.equal(ratioOf({ ...old, ...hf }, 'mono'), 0.75)
  // no look, or a face that is not embedded: the sans and mono numbers of FONT_RATIO (the check that follows names the face)
  assert.equal(ratioOf(undefined, 'font'), FONT_RATIO.sans)
  assert.equal(ratioOf({ font: 'Arial', mono: 'Menlo' }, 'mono'), FONT_RATIO.mono)
})
