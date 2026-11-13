// The 3D files a three.js scene ships in its project: the pinned three.js as one browser script (window.THREE, with the
// two addons the stage uses) and the shared 3D stage (three-stage.js, window.ThreeStage). A scene adds
// { ...vendor(), ...await threeFiles() } to its files and loads them with threeHead() in page({ head }).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { build } from 'esbuild'

const here = path.dirname(fileURLToPath(import.meta.url))

// three plus RoomEnvironment (the soft studio the plastic reflects) and RoundedBoxGeometry (moulded shells)
const ENTRY = `import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
window.THREE = Object.assign({}, THREE, { RoomEnvironment, RoundedBoxGeometry });`

let bundle = null // one bundle a process; the same pinned sources always give the same bytes

/** { 'vendor/three.min.js', 'vendor/three-stage.js' } as project files. */
export async function threeFiles() {
  bundle ??= Buffer.from((await build({
    stdin: { contents: ENTRY, resolveDir: here, loader: 'js' },
    bundle: true, format: 'iife', minify: true, platform: 'browser', target: 'es2022', write: false, logLevel: 'silent',
  })).outputFiles[0].contents)
  return { 'vendor/three.min.js': bundle, 'vendor/three-stage.js': fs.readFileSync(path.join(here, 'three-stage.js')) }
}

/** The script tags for page({ head }): three.js, then the stage, then any of the scene's own scripts. */
export const threeHead = (...own) => ['vendor/three.min.js', 'vendor/three-stage.js', ...own].map(f => `<script src="./${f}"></script>`).join('')
