// A video folder with one Short (shorts/town/) for the Short packaging and reels tests.
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const yt = join(here, '..', '..', 'yt', 'yt.mjs')

export const DOC = {
  title: 'I Gave Orion One Prompt: Build a Harbour Town',
  intro: ['Orion built a whole harbour town from one sentence.'],
  link: 'https://youtu.be/abc123',
  hashtags: ['#AI', '#Orion', '#Shorts'],
  synthetic: { answer: 'no', why: 'All real footage.' },
}

export function shortFolder({ doc = DOC, synthetic } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'yt-short-pack-'))
  const root = join(dir, 'video')
  const sdir = join(root, 'shorts', 'town')
  mkdirSync(sdir, { recursive: true })
  const words = join(dir, 'private-words.txt')
  writeFileSync(words, 'wonderland\n')
  writeFileSync(join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { outputBase: join(dir, 'Movies') }, packaging: { privacyWordsFile: words } }))
  const beat = { scene: 'A', label: 'one', placeholder: 5, voice: 'Hi.', ...(synthetic ? { synthetic } : {}) }
  writeFileSync(join(root, 'cut.json'), JSON.stringify({ name: 'P', fps: 30, media: {}, beats: [{ ...beat, synthetic: undefined }] }))
  writeFileSync(join(sdir, 'cut.json'), JSON.stringify({ name: 'S', fps: 30, width: 1080, height: 1920, media: {}, beats: [beat] }))
  if (doc) writeFileSync(join(sdir, 'packaging.json'), JSON.stringify(doc, null, 2))
  const run = (cwd, ...a) => spawnSync(process.execPath, [yt, 'packaging', ...a], { cwd, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
  return { dir, root, sdir, out: join(dir, 'Movies', 'v'), run: (...a) => run(root, ...a) , runIn: (...a) => run(sdir, ...a) }
}

