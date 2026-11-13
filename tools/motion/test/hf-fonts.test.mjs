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
import { FONT_RATIO } from '../lib/layout.mjs'
import { hfSceneHash } from '../lib/cache.mjs'
import { loadConfig } from '../../core/lib/project.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const FONTS = path.join(here, '..', 'hf', '_shared', 'fonts')
const { config } = loadConfig(null)
const sha256 = buf => crypto.createHash('sha256').update(buf).digest('hex')
const inter = FACES.find(f => f.family === 'Inter')
const mono = FACES.find(f => f.family === 'JetBrains Mono')

const made = []
after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }) })

test('every embedded face is listed with its sha256, licence file and source, and nothing else is in fonts/', () => {
  assert.deepEqual(FACES.map(f => f.family), ['Inter', 'JetBrains Mono'])
  const want = new Set(['fonts.json'])
  for (const f of FACES) {
    const bytes = fs.readFileSync(path.join(FONTS, f.file))
    assert.equal(sha256(bytes), f.sha256, `${f.file} matches its sha256`)
    // the licence names the same holder as the font's own name table; one writes "(c)" and the other does not
    const licence = fs.readFileSync(path.join(FONTS, f.licence), 'utf8').replace(/\s*\(c\)/gi, '')
    assert.ok(licence.includes('SIL OPEN FONT LICENSE'), `${f.licence} is the OFL`)
    assert.ok(licence.includes(f.copyright), `${f.licence} carries "${f.copyright}"`)
    assert.match(f.licenceUrl, /^https:\/\/raw\.githubusercontent\.com\//)
    assert.match(f.source.url, /^https:\/\/github\.com\/[^/]+\/[^/]+\/releases\/download\//)
    assert.match(f.source.tag, /^v\d/)
    assert.ok(f.source.url.includes(`/${f.source.tag}/`), 'the URL is the tag\'s own release asset')
    assert.match(f.source.downloaded, /^\d{4}-\d{2}-\d{2}$/)
    assert.ok(f.source.path, 'the path inside the release archive')
    assert.ok(f.version && f.weight[0] < f.weight[1])
    want.add(f.file).add(f.licence)
  }
  const there = fs.readdirSync(FONTS).filter(n => !n.startsWith('.')).sort()
  assert.deepEqual(there, [...want].sort())
})

test('faceOf takes the first family of a stack and refuses one that is not embedded', () => {
  assert.equal(faceOf("Inter, -apple-system, sans-serif", 'font').family, 'Inter')
  assert.equal(faceOf("'JetBrains Mono', Menlo, monospace", 'mono').family, 'JetBrains Mono')
  assert.equal(faceOf('"JetBrains Mono"', 'mono').family, 'JetBrains Mono')
  assert.throws(() => faceOf('Georgia, serif', 'font'), { message: 'look.motion.font is "Georgia, serif": a HyperFrames shot draws only the embedded faces (Inter, JetBrains Mono). Put one of them first.' })
  assert.throws(() => faceOf('Menlo, monospace', 'mono'), { message: 'look.motion.mono is "Menlo, monospace": a HyperFrames shot draws only the embedded faces (Inter, JetBrains Mono). Put one of them first.' })
  assert.throws(() => faceOf("-apple-system, Inter", 'font'), /look\.motion\.font/)
})

test('the default stacks start with the embedded faces and keep the old system faces after them', () => {
  assert.equal(config.look.motion.font, "Inter, -apple-system, 'Helvetica Neue', Arial, sans-serif")
  assert.equal(config.look.motion.mono, "'JetBrains Mono', Menlo, monospace")
  assert.equal(faceOf(config.look.motion.font, 'font'), inter)
  assert.equal(faceOf(config.look.motion.mono, 'mono'), mono)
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
