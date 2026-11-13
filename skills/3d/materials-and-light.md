# Materials and light

The surface craft behind `tools/motion/hf/_shared/three-stage.js`, in our own words, with the stage's numbers. Three.js is pinned at 0.186.0. The numbers are start values; change them in a scene's call, and only move a default in the stage when the owner liked the change on more than one shot.

## Colour management

- The renderer writes sRGB (`outputColorSpace`) and tone maps once. `ThreeStage.renderer` sets both. Three's own default is no tone mapping, so a renderer you make yourself must set it.
- A texture that holds colour (a picture, a canvas drawn as colour) gets `colorSpace = SRGBColorSpace`, or it comes out washed out. A texture that holds data (roughness, normals, occlusion, a mask) keeps the default.
- The real pixels are the exception. `ThreeStage.pixelScreen` reads them with no colour conversion and writes them straight to the canvas, so the source bytes come out unchanged. Never pass real footage through a lit material.
- `new THREE.Color('#26272b')` stores linear numbers. A shader that writes the canvas directly needs the sRGB numbers back (`color.getRGB(target, SRGBColorSpace)`), as `ThreeStage.sweepRoom` does inside the stage.
- `toneMapped: false` keeps an exact colour (an emitter, a halo, the contact blob). The stage's own shader materials (the room, the screen) never include the tone mapping step, so light and tone mapping leave them alone.
- Old names are gone in this version: `colorSpace`, not `encoding`; `outputColorSpace`, not `outputEncoding`.

## Materials

Metalness and roughness carry most of the look. Metalness is 0 for plastic, glass and rubber, and 1 for bare metal; in between only with a map. Roughness runs from 0 (a mirror) to 1 (fully diffuse). Anything large on screen sits at 0.45 or more. Pick the cheapest material that looks right; the hero needs `MeshStandardMaterial` or `MeshPhysicalMaterial`, since only those take the environment's reflections.

- Moulded plastic, `ThreeStage.plastic`: `MeshPhysicalMaterial`, roughness 0.8, a faint clearcoat (0.22, clearcoat roughness 0.38) like a lacquered shell, and a seeded speckle in the roughness (a 256 px grey noise, values 150 to 190, repeated 3 by 3) so highlights break up instead of sliding as one smear. The seed is fixed (1987), so every render is the same. IntoTheScreen's body grey is `#4a4c52`.
- Satin plastic, `ThreeStage.satin`: `MeshStandardMaterial`, roughness 0.42, for bezels and knobs.
- Rubber, `ThreeStage.rubber`: roughness 0.85, for feet and slots.
- Glass over a screen, `ThreeStage.glass`: not real refraction. Transmission costs an extra pass and smears what sits behind it. The stage's glass is black and blends additively, so it only adds the room's and the lights' reflections on top of the screen. Roughness 0.14, specular 0.55, index 1.9, no depth write. A smoother glass (0.06) put the key's glint on top of the game's text in the first IntoTheScreen stills. `glass.fade(k)` scales its specular from 1 to 0; fade it out as the push lands.
- Metal: none in the stage yet. Metal shows only its surroundings, so with no environment it reads black. Keep it small (a screw head, a trim), roughness 0.35 or more, never a chrome hero.
- Emitters, `ThreeStage.emitter`: a basic material in its exact colour, never tone mapped. `ThreeStage.halo` adds a small additive glow sprite (opacity 0.55). One per frame.
- Share one material between meshes that look the same. Transparent materials draw after the opaque ones, sorted by object, so keep them rare and give additive layers no depth write.
- Colour and roughness values can change at any time. A setting that is compiled into the shader (transparency, blending, a new map) needs `needsUpdate = true`, so set them all before the first compile.

## The environment

- Built in code: three's `RoomEnvironment` prefiltered once through `PMREMGenerator` (`pmrem.fromScene(room, 0.04)`), then both disposed. `ThreeStage.environment` does this.
- The stage sets the room's strength once, `scene.environmentIntensity` 0.45, so the plastic, the satin and the glass all reflect the same dim room. Do not tune reflections per material. If one surface shines too much, raise its roughness, or fade it (the glass). The glass's fade once also scaled its `envMapIntensity`; the renders were the same without that line, so it was removed.
- `scene.environmentRotation` turns the reflections. IntoTheScreen turns it from -0.7 to 0.5 radians over the push.
- No downloaded HDR. If a shot ever needs one, ask the owner; it would ship as a project file, so it is in the render key and works offline.

## Lights

- Directional and hemisphere intensities are plain multipliers. Point and spot lights are physical (inverse square falloff), so their useful values run into the hundreds. The stage uses only directional and hemisphere lights.
- `ThreeStage.lightRig` places everything from the hero's middle (`target`):
  - key: warm `#ffe2c4` at 2.1, from (-3.2, 4.6, 4.2), the only light that casts a shadow;
  - rim: cool `#a9c8ff` at 2.6, from (3.6, 2.8, -3.4), behind on the right, to draw the edge;
  - fill: a hemisphere light, sky `#c9d2e0` at 0.35, its ground colour the room's edge colour.
- Every light is compiled into every lit material. Adding or removing a light, or turning a shadow on or off, recompiles. Set the rig up before `compileAsync` and change only intensities after.

## Shadows

- Three switches: `renderer.shadowMap.enabled`, `castShadow` on the light, and `castShadow` and `receiveShadow` on the meshes.
- The stage uses `PCFShadowMap` with `shadow.radius` 6. The key is a small studio light, so its shadow should have a soft edge, and the radius widens the filter only with this map type. Pick no other type.
- Keep a directional shadow's box tight around the hero: the stage uses plus or minus 2.2 m, near 1, far 14, a 2048 map and radius 6 for a soft edge.
- The stage uses `normalBias` 0.02 and `bias` -0.0004. The rounded shell meets the key at a grazing angle, and these keep its lit faces free of stripes while the shadow still starts right at the feet. If you see stripes on a new device, raise `normalBias` a little; if its shadow comes loose from the feet, bring `bias` back towards 0.
- The ground is a `ShadowMaterial` floor (it shows only the shadows it receives, opacity 0.42) plus a radial-gradient blob under the object. Three has no contact shadow class; the blob is the cheap way, and it does the grounding that ambient occlusion would.

## Tone mapping and passes

- ACES Filmic in the stage. AgX is the other choice. One per video, exposure about 1.
- With a composer, the buffers are linear and tone mapping plus the sRGB step happen once, in the last pass. An edge smoothing pass that wants sRGB input goes after it; one that works in linear goes before. The stage has no composer.
- Grain sits on the finished frame, after tone mapping. The stage draws it in two passes (add the bright half, subtract the dark half) and leaves alpha alone. A pass that changed alpha once made the canvas see-through and laid a grey veil over every frame, so the 3D canvas also sits on black.

Sources: rewritten from threejs-skills by CloudAI-X (https://github.com/CloudAI-X/threejs-skills, MIT licence), checked against the stage's own code.
