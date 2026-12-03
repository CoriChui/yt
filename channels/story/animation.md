# Story channel: how Dot moves and how a scene is made

The owner's rules from episode 1 (2026-11-26 to 2026-11-28) and the episode 2 brief. Until now they lived only in session memory, so a fresh agent never saw them. Every scenario, scene brief, still and plate prompt follows them. The look itself is `dot/CHARACTER.md`.

## How Dot moves

- Dot never glides, hovers or slides into place in a held pose. Every move from A to B is a whole action with the limbs doing the work: real steps, knees bending on stairs, hands that grip. He sits in water, lies on a surface, and props sit in real perspective. Looking like a layer pasted on the plate is a defect (owner, 2026-11-27).
- A sideways walk across the frame is the side-view stroll (`stroll` with travel, episode 1 scene 8): body round, eyes the way he goes, legs stepping in profile with the knees bending and the feet planted. Front-on steps are only for short shuffles toward or away from the camera. A walk away from the camera stays from behind (owner, 2026-11-27).
- Check contact in every still: feet on the ground, gloves on the prop, the body in the water.
- A new Dot shape gets a still for the owner before it is animated (episode 2 brief, 2026-12-03).

## Dot is quiet

- Default to no sound from Dot. Add one only at a story turn. Murmurs, grunts, hums and one-word phrases, never real speech (owner, 2026-11-28: "silence him where possible").
- No mouth move where there is no sound. Cut the rig's `talk` move wherever a line is cut.
- His voice is the ElevenLabs voice "Dot toad" (its id is in `dot-ep1/sound/el/dot-voice-id.txt`). Any other character gets its own designed voice, murmured too. A made voice gets the synthetic-content box (channel rules).

## Plates and props

- Plates (backgrounds and props seen from one fixed view) are ChatGPT images in the plates' style.
- The owner opens a new ChatGPT chat for each prompt, so every prompt stands alone: the style in full (thick, slightly uneven black ink, white and light grey fills, flat cartoon, 16:9) and every object it needs. Never "the same kitchen" or "as before". When it must match a plate, attach that plate itself and say what to keep (owner, 2026-11-27).
- A prompt never says where to save the image. The owner drops it in the chat, and the session files it in the episode's `plates/` or `props/` under the name the scenes expect (owner, 2026-11-26).
- Props that are held, turned, tilted or laid in perspective are drawn in code as SVG in the plates' style, or a cut prop is warped with a real perspective transform. Never a prompt (owner, 2026-11-27).
- Screens, text, lights, rain, steam and anything else that moves is code over the plate, never in it.
- Name every file by its full path. Many plates share a name across episodes and build folders (owner, 2026-11-28).
