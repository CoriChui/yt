// The page side of the Mug scene, bundled by scene.mjs into vendor/mug.js: window.Mug.
import { drawMug } from './draw.js'
import { poseAt } from './pose.js'

window.Mug = { poseAt, drawMug }
