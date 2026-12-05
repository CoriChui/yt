// yt audio sfx gen (mocked HTTP and Keychain) and yt audio sfx inbox <zip|folder>, on temp folders only.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { loadConfig } from '../../core/lib/project.mjs'
import { sfx } from '../sfx.mjs'
import { bundleInfo, fileBundle, licenceProof } from '../lib/sfx-bundle.mjs'
import { SFX_GEN, fileGenerated, generate, genOptions, nameFromPrompt, requestBody } from '../lib/sfx-gen.mjs'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'yt-sfxgen-'))
const KEY = 'test-key-not-real'

/** a real short mp3, so the index can measure it */
function mp3(seconds = 0.4) {
  const f = path.join(tmp(), 'a.mp3')
  const r = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `sine=frequency=440:duration=${seconds}`, '-c:a', 'libmp3lame', '-b:a', '128k', f])
  assert.equal(r.status, 0, String(r.stderr))
  return fs.readFileSync(f)
}
const reply = (status, body) => ({ ok: status === 200, status, arrayBuffer: async () => body, text: async () => String(body) })

test('genOptions checks the prompt, length, influence and name; the name comes from the prompt', () => {
  assert.deepEqual(genOptions({ prompt: ' Ceramic clink, close up ' }), { prompt: 'Ceramic clink, close up', seconds: null, loop: false, influence: 0.5, name: 'ceramic-clink-close-up', plan: null })
  assert.equal(genOptions({ prompt: 'x', plan: ' Creator ' }).plan, 'Creator')
  assert.throws(() => genOptions({ prompt: 'x', plan: 'a|b' }), /--plan/)
  assert.throws(() => genOptions({ prompt: '' }), /prompt is empty/)
  assert.throws(() => genOptions({ prompt: 'x', seconds: 40 }), /--seconds must be 0.5 to 30/)
  assert.throws(() => genOptions({ prompt: 'x', influence: 2 }), /--influence/)
  assert.throws(() => genOptions({ prompt: 'x', name: 'Bad Name' }), /--name/)
  assert.equal(nameFromPrompt('!!!'), 'sound')
  assert.deepEqual(requestBody(genOptions({ prompt: 'p', seconds: 2, loop: true, influence: 0.3 })), { text: 'p', model_id: 'eleven_text_to_sound_v3', prompt_influence: 0.3, duration_seconds: 2, loop: true })
})

test('generate posts to the sound API with the key in the header, and falls back from 192k to 128k on a refusal', async () => {
  const calls = []
  const body = Buffer.alloc(1000, 1)
  const fetch = async (url, init) => { calls.push({ url, init }); return calls.length === 1 ? reply(403, `format not allowed for ${init.headers['xi-api-key']}`) : reply(200, body) }
  const r = await generate(genOptions({ prompt: 'zip' }), { fetch, secret: () => KEY })
  assert.equal(r.format, 'mp3_44100_128')
  assert.equal(calls[0].url, `${SFX_GEN.url}?output_format=mp3_44100_192`)
  assert.equal(calls[0].init.method, 'POST')
  assert.equal(calls[0].init.headers['xi-api-key'], KEY)
  assert.equal(JSON.parse(calls[1].init.body).model_id, 'eleven_text_to_sound_v3')
})

test('generate: a server error stops at once, and no message carries the key', async () => {
  let n = 0
  await assert.rejects(generate(genOptions({ prompt: 'zip' }), { fetch: async () => { n++; return reply(500, `boom ${KEY}`) }, secret: () => KEY }), (e) => {
    assert.match(e.message, /HTTP 500/)
    assert.ok(!e.message.includes(KEY))
    return true
  })
  assert.equal(n, 1)
  await assert.rejects(generate(genOptions({ prompt: 'zip' }), { fetch: async () => reply(200, ''), secret: () => { throw new Error('none') } }), /no ElevenLabs key in the Keychain/)
})

test('fileGenerated writes the mp3 and a full licence record, and never overwrites', () => {
  const lib = tmp()
  const o = genOptions({ prompt: 'Egg cup clink', seconds: 1 })
  const a = fileGenerated({ libraryDir: lib, bytes: Buffer.from('x'), format: 'mp3_44100_192', o, now: new Date(2026, 11, 5) })
  const b = fileGenerated({ libraryDir: lib, bytes: Buffer.from('y'), format: 'mp3_44100_192', o, now: new Date(2026, 11, 5) })
  assert.equal(a.record.file, 'elevenlabs/egg-cup-clink.mp3')
  assert.equal(b.record.file, 'elevenlabs/egg-cup-clink (2).mp3')
  const list = JSON.parse(fs.readFileSync(path.join(lib, 'inbox/manifest.json'), 'utf8'))
  assert.equal(list.length, 2)
  assert.equal(list[0].plan, null)
  assert.deepEqual(Object.keys(list[0]).sort(), ['duration_seconds', 'fetched', 'file', 'licence', 'licence_proof', 'licence_url', 'loop', 'model', 'output_format', 'pack_or_category', 'page_url', 'plan', 'prompt', 'prompt_influence', 'source', 'title'].sort())
  assert.equal(list[0].licence_proof, "generated on 2026-12-05 with eleven_text_to_sound_v3 on the owner's paid ElevenLabs plan")
  const c = fileGenerated({ libraryDir: lib, bytes: Buffer.from('w'), format: 'f', o: { ...o, plan: 'Creator' }, now: new Date(2026, 11, 5) })
  assert.equal(c.record.plan, 'Creator')
  assert.match(c.record.licence_proof, /^generated on 2026-12-05 .*paid ElevenLabs plan \(Creator\)$/)
  assert.equal(list[0].source, 'elevenlabs')
  assert.equal(list[0].fetched, '2026-12-05')
  assert.match(list[0].licence_url, /^https:\/\/elevenlabs\.io\//)
  fs.writeFileSync(path.join(lib, 'inbox/manifest.json'), '{')
  assert.throws(() => fileGenerated({ libraryDir: lib, bytes: Buffer.from('z'), format: 'f', o }), /not valid JSON/)
})

function ctxFor(lib, sfxGen) {
  const { config } = loadConfig(null)
  config.audio.sfx.library = lib
  return { config, root: null, sfxGen }
}
const failThrows = (m) => { throw new Error(m) }

test('yt audio sfx gen: the sound is filed and indexed with its licence', async () => {
  const lib = tmp()
  const sound = mp3()
  await sfx(ctxFor(lib, { fetch: async () => reply(200, sound), secret: () => KEY }), ['gen', 'a soft ceramic clink', '--seconds', '1', '--name', 'clink'], { fail: failThrows })
  assert.ok(fs.existsSync(path.join(lib, 'inbox/elevenlabs/clink.mp3')))
  const index = JSON.parse(fs.readFileSync(path.join(lib, 'index.json'), 'utf8'))
  const e = index.entries.find((x) => x.file === 'elevenlabs/clink.mp3')
  assert.ok(e, 'the index offers the generated sound')
  assert.equal(e.source, 'elevenlabs')
  await assert.rejects(async () => sfx(ctxFor(lib, {}), ['gen', 'two', 'words'], { fail: failThrows }), /put the prompt in quotes/)
})

/** a zip built by python: entries [name, bytes(hex) | text, utf8Flag]; names written raw when the flag is off */
function zipOf(file, entries) {
  const code = `import zipfile, sys, json
class Raw(zipfile.ZipInfo):
    def _encodeFilenameFlags(self): return self.raw, self.flag_bits
z = zipfile.ZipFile(${JSON.stringify(file)}, 'w')
for name, data, flag in json.loads(sys.argv[1]):
    raw = bytes.fromhex(name) if not flag else name.encode('utf-8')
    i = Raw(raw.decode('cp437') if not flag else name); i.raw = raw; i.flag_bits = 0x800 if flag else 0
    z.writestr(i, bytes.fromhex(data))
z.close()`
  const r = spawnSync('python3', ['-B', '-c', code, JSON.stringify(entries)], { encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  return file
}
const hex = (s) => Buffer.from(s).toString('hex')

test('bundleInfo knows the Sonniss GDC zips; any other bundle needs its licence named', () => {
  assert.deepEqual(bundleInfo('/d/Sonniss.com-GDC2024-GameAudioBundle3of9.zip'), { bundle: 'sonniss-gdc2024', source: 'sonniss', licence: 'Sonniss #GameAudioGDC Bundle Licensing Agreement (royalty-free, commercial, no attribution, no AI training)', licenceUrl: 'https://sonniss.com/gameaudiogdc', pageUrl: 'https://sonniss.com/gameaudiogdc' })
  assert.throws(() => bundleInfo('/d/Pack.zip'), /not a bundle yt knows/)
  assert.equal(bundleInfo('/d/Some Pack 2.zip', { source: 'Pack Co', licence: 'L', licenceUrl: 'https://x.test/l' }).bundle, 'some-pack-2')
  assert.equal(licenceProof([{ rel: 'a/readme.pdf', kind: 'pdf' }, { rel: 'License - GDC.pdf', kind: 'pdf' }], 'b'), 'b/License - GDC.pdf')
})

test('a bundle zip: names fixed (cp437 read as UTF-8, NFC, bad bytes to "-"), a record per sound, the zip kept in raw', () => {
  const dl = tmp(), lib = tmp()
  const zip = zipOf(path.join(dl, 'Sonniss.com-GDC2030-GameAudioBundle1of2.zip'), [
    [hex('Pack A - Café/Hit – Soft.wav'), hex('RIFF1234'), false],
    [Buffer.concat([Buffer.from('Pack A - Caf'), Buffer.from([0x82]), Buffer.from('/Odd.wav')]).toString('hex'), hex('RIFF5678'), false],
    ['Pack B/Café Door.wav', hex('RIFF9'), true],
    [hex('License - GDC Game Audio.pdf'), hex('%PDF'), false],
    [hex('Pack B/readme.txt'), hex('x'), false],
    [hex('../evil.wav'), hex('RIFF'), false],
  ])
  const r = fileBundle({ src: zip, libraryDir: lib, now: new Date(2030, 2, 1) })
  const files = r.added.map((x) => x.file).sort()
  assert.deepEqual(files, ['sonniss-gdc2030/Pack A - Caf-/Odd.wav', 'sonniss-gdc2030/Pack A - Café/Hit – Soft.wav', 'sonniss-gdc2030/Pack B/Café Door.wav'].map((f) => f.normalize('NFC')).sort())
  assert.ok(fs.existsSync(path.join(lib, 'inbox/sonniss-gdc2030/Pack A - Café/Hit – Soft.wav'.normalize('NFC'))))
  assert.deepEqual(r.unsafe, ['../evil.wav'])
  assert.ok(!fs.existsSync(path.join(lib, 'inbox/evil.wav')))
  const rec = r.added.find((x) => x.file.endsWith('Odd.wav'))
  assert.deepEqual(rec, { file: rec.file, source: 'sonniss', pack_or_category: 'Pack A - Caf-', page_url: 'https://sonniss.com/gameaudiogdc', bundle: 'Sonniss.com-GDC2030-GameAudioBundle1of2.zip', licence: 'Sonniss #GameAudioGDC Bundle Licensing Agreement (royalty-free, commercial, no attribution, no AI training)', licence_url: 'https://sonniss.com/gameaudiogdc', licence_proof: 'sonniss-gdc2030/License - GDC Game Audio.pdf', fetched: '2030-03-01' })
  assert.equal(r.zip.moved, true)
  assert.ok(fs.existsSync(path.join(lib, 'raw/sonniss-gdc2030/Sonniss.com-GDC2030-GameAudioBundle1of2.zip')))
  assert.ok(!fs.existsSync(zip))
  // again from raw: everything is there at the same size, nothing new is recorded, the zip stays put
  const again = fileBundle({ src: path.join(lib, 'raw/sonniss-gdc2030/Sonniss.com-GDC2030-GameAudioBundle1of2.zip'), libraryDir: lib })
  assert.equal(again.added.length, 0)
  assert.equal(again.skipped.length, 3)
  assert.equal(again.zip.moved, false)
  assert.equal(JSON.parse(fs.readFileSync(path.join(lib, 'inbox/manifest.json'), 'utf8')).length, 3)
})

test('a bundle with no licence PDF, and none recorded before, is refused after unpacking', () => {
  const dl = tmp(), lib = tmp()
  const zip = zipOf(path.join(dl, 'Sonniss.com-GDC2031-GameAudioBundle1of1.zip'), [[hex('P/a.wav'), hex('RIFF'), false]])
  assert.throws(() => fileBundle({ src: zip, libraryDir: lib }), /no licence PDF/)
  assert.ok(!fs.existsSync(path.join(lib, 'inbox/manifest.json')))
  assert.ok(fs.existsSync(zip), 'the zip stays where it was')
})

test('yt audio sfx inbox <folder>: an unpacked bundle with its licence flags is filed and indexed', async () => {
  const src = path.join(tmp(), 'My Pack'), lib = tmp()
  fs.mkdirSync(path.join(src, 'Doors'), { recursive: true })
  fs.writeFileSync(path.join(src, 'Doors', 'door.mp3'), mp3())
  fs.writeFileSync(path.join(src, 'EULA.pdf'), '%PDF')
  await sfx(ctxFor(lib), ['inbox', src, '--source', 'mypack', '--licence', 'My Pack licence', '--licence-url', 'https://example.test/licence'], { fail: failThrows })
  const list = JSON.parse(fs.readFileSync(path.join(lib, 'inbox/manifest.json'), 'utf8'))
  assert.deepEqual(list.map((x) => [x.file, x.pack_or_category, x.licence_proof]), [['my-pack/Doors/door.mp3', 'Doors', 'my-pack/EULA.pdf']])
  assert.ok(fs.existsSync(path.join(src, 'Doors', 'door.mp3')), 'a folder is copied, never moved')
  const index = JSON.parse(fs.readFileSync(path.join(lib, 'index.json'), 'utf8'))
  assert.ok(index.entries.some((e) => e.file === 'my-pack/Doors/door.mp3'))
  await assert.rejects(async () => sfx(ctxFor(lib), ['inbox', src], { fail: failThrows }), /not a bundle yt knows/)
})
