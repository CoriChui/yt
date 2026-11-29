// The page side of the Dot scene, bundled by scene.mjs into vendor/dot.js: window.Dot.
import { drawDot } from './draw.js'
import { dimAt, drawLayers, drawStrokes, layersAt, strokesAt } from './layers.js'
import { cameraAt, poseAt, reflectionOf } from './pose.js'

window.Dot = { poseAt, drawDot, cameraAt, layersAt, drawLayers, dimAt, reflectionOf, strokesAt, drawStrokes }
