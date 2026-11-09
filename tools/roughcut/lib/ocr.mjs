// On-device text recognition for frames (Apple Vision, macOS only), through a tiny Swift program
// that is compiled on first use into the cache folder and rebuilt when its source changes.
// YT_OCR_BIN points at another program with the same output (tests use a fake). Results are cached
// per file and second; the key has the file's full path, size and modification time, so a
// replaced recording with the same name is read again.

import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const SOURCE = path.join(here, '..', 'ocr', 'ocr.swift');
export const DEFAULT_CACHE_DIR = path.join(os.homedir(), 'Library', 'Caches', 'yt');

/** Short id of the OCR program's source: part of every cache key, so results are redone when the OCR changes. */
export function ocrVersion() {
  return crypto.createHash('sha256').update(fs.readFileSync(SOURCE)).digest('hex').slice(0, 12);
}

/** Path to the OCR program: YT_OCR_BIN, or the compiled helper (compiled if needed). */
export function ocrBinary({ cacheDir = DEFAULT_CACHE_DIR } = {}) {
  if (process.env.YT_OCR_BIN) return process.env.YT_OCR_BIN;
  const bin = path.join(cacheDir, `ocr-${ocrVersion()}`);
  if (fs.existsSync(bin)) return bin;
  fs.mkdirSync(cacheDir, { recursive: true });
  const r = spawnSync('swiftc', ['-O', SOURCE, '-o', bin], { encoding: 'utf8' });
  if (r.error) throw new Error(`swiftc not found (install the Xcode command line tools): ${r.error.message}`);
  if (r.status !== 0) throw new Error(`could not compile the OCR helper:\n${r.stderr}`);
  return bin;
}

const options = (o) => (typeof o === 'number' ? { jobs: o } : o ?? {});

/** Text lines per image: Map(path -> lines[]). opts: { jobs, languages, bin, cacheDir } (a number means jobs). */
export async function ocrImages(images, opts) {
  const boxes = await ocrBoxes(images, opts);
  return new Map([...boxes].map(([p, lines]) => [p, lines.map((l) => l.text)]));
}

/** Like ocrImages, with each line's box: Map(path -> [{text, box: [x, y, w, h]}]), 0..1, origin top left. */
export async function ocrBoxes(images, opts) {
  const { jobs = 4, languages = [], bin = ocrBinary(options(opts)) } = options(opts);
  const lang = languages.flatMap((l) => ['--lang', l]);
  const out = new Map(images.map((p) => [p, []]));
  const chunks = Array.from({ length: Math.min(jobs, images.length) }, (_, k) => images.filter((_, i) => i % jobs === k));
  await Promise.all(
    chunks.map(
      (chunk) =>
        new Promise((resolve, reject) => {
          const p = spawn(bin, [...lang, ...chunk]);
          let buf = '';
          p.stdout.on('data', (d) => (buf += d));
          p.on('error', reject);
          p.on('close', (code) => {
            if (code !== 0) return reject(new Error(`OCR helper exited with ${code}`));
            for (const line of buf.split('\n')) {
              const [file, text, box] = line.split('\t');
              if (text !== undefined && out.has(file)) out.get(file).push({ text, box: box ? box.split(',').map(Number) : null });
            }
            resolve();
          });
        }),
    ),
  );
  return out;
}

/** A JSON cache of OCR lines keyed by "<ocr version>+<languages>:<path>:<size>:<mtime>@<second>". */
export function ocrCache(file, { languages = [] } = {}) {
  let data = {};
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    // no cache yet
  }
  const ids = new Map();
  const id = (media) => {
    if (!ids.has(media)) {
      const s = fs.statSync(media);
      ids.set(media, `${path.resolve(media)}:${s.size}:${Math.round(s.mtimeMs)}`);
    }
    return ids.get(media);
  };
  const version = `${ocrVersion()}+${languages.join(',')}`;
  return {
    key: (media, t) => `${version}:${id(media)}@${t.toFixed(1)}`,
    get: (k) => data[k],
    set: (k, lines) => (data[k] = lines),
    save: () => {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(data));
    },
  };
}
