import { AnimationClip, AnimationMixer, LoadingManager, LoopOnce, MathUtils } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

/** Load a self-contained prop from the shot project, with an optional baked clip. */
export async function loadProp(url, { clip } = {}) {
  const model = new URL(url, document.baseURI)
  const project = new URL('.', document.baseURI)
  if (!model.href.startsWith(project.href) || !model.pathname.toLowerCase().endsWith('.glb')) {
    throw new Error(`${url}: use a .glb file inside the shot project`)
  }
  const manager = new LoadingManager().setURLModifier(resource => {
    if (resource === model.href || /^(blob|data):/.test(resource)) return resource
    throw new Error(`${url}: embed all buffers and textures in the GLB`)
  })
  const { scene, animations } = await new GLTFLoader(manager).loadAsync(model.href)
  if (clip === undefined) return { object: scene }

  const animation = AnimationClip.findByName(animations, clip)
  if (!animation) throw new Error(`${url}: no animation named "${clip}"`)

  const mixer = new AnimationMixer(scene)
  const action = mixer.clipAction(animation).setLoop(LoopOnce, 1)
  action.clampWhenFinished = true
  return {
    object: scene,
    seek(seconds) {
      // A seek to the end pauses LoopOnce. Reset the action so a later seek can go back.
      action.reset().play()
      mixer.setTime(MathUtils.clamp(seconds, 0, animation.duration))
    },
  }
}
