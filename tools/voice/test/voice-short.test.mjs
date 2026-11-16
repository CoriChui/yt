import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const yt = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'yt', 'yt.mjs')

// A video folder with a long cut and a Short. yt voice works on the long cut only, until the Short booth lands.
function folder() {
  const dir = mkdtempSync(join(tmpdir(), 'yt-voice-short-'))
  const base = join(dir, 'Movies')
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'tiny', title: 'Tiny', pitch: { id: 'p' }, paths: { outputBase: base } }))
  const cut = { name: 'Tiny', fps: 30, width: 320, height: 180, media: { A: join(dir, 'clip.mp4') }, beats: [{ label: 'Hook', src: 'A', in: 0, dur: 2, voice: 'It worked.' }] }
  writeFileSync(join(dir, 'cut.json'), JSON.stringify(cut))
  mkdirSync(join(dir, 'shorts', 'demo'), { recursive: true })
  writeFileSync(join(dir, 'shorts/demo/cut.json'), JSON.stringify({ ...cut, name: 'Demo', width: 1080, height: 1920 }))
  return { dir, out: join(base, 'tiny') }
}

for (const args of [
  ['booth', 'shorts/demo/cut.json'],
  ['approve', '--base', 'shorts/demo/cut.json'],
  ['claims', '--cut', 'shorts/demo/cut.json'],
  ['clone', 'read', 'shorts/demo/cut.json', '--dry-run'],
  ['clone', 'mark', 'shorts/demo/cut.json'],
]) {
  test(`yt voice ${args.join(' ')} refuses a Short and writes nothing`, () => {
    const { dir, out } = folder()
    const r = spawnSync(process.execPath, [yt, 'voice', ...args], { cwd: dir, encoding: 'utf8', timeout: 20000, env: { ...process.env, YT_PROJECT: '' } })
    assert.equal(r.status, 1, r.stdout + r.stderr)
    assert.match(r.stderr, /is a Short; yt voice works on the long cut only for now \(a Short's lines and hooks come in a later plan\)/)
    assert.ok(!existsSync(join(out, 'audio', 'booth.json')))
    assert.ok(!existsSync(join(dir, 'voice-approved.json')))
  })
}
