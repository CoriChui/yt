// three.js with the post-processing passes the starter scenes use: the same pinned three as three.mjs, plus the composer,
// render pass, bokeh (depth of field), output pass, shader pass and RoomEnvironment, as one browser script (window.THREE).
// Use it when a 3D scene wants depth of field or its own full-frame shader; the plain stage (three.mjs) does not carry them.
import { build } from 'esbuild'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const ENTRY = `import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { BokehPass } from 'three/examples/jsm/postprocessing/BokehPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
window.THREE = Object.assign({}, THREE, { RoomEnvironment, EffectComposer, RenderPass, BokehPass, OutputPass, ShaderPass });`

let bundle = null // one bundle a process; the same pinned sources always give the same bytes

/** { 'vendor/three-post.min.js' } as a project file. */
export async function threePostFiles() {
  bundle ??= Buffer.from((await build({
    stdin: { contents: ENTRY, resolveDir: here, loader: 'js' },
    bundle: true, format: 'iife', minify: true, platform: 'browser', target: 'es2022', write: false, logLevel: 'silent',
  })).outputFiles[0].contents)
  return { 'vendor/three-post.min.js': bundle }
}

/** The script tag for page({ head }). */
export const threePostHead = () => '<script src="./vendor/three-post.min.js"></script>'
