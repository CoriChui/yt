# DOT · Animated YouTube Channel & Production System

The owner's brief, pasted into the session on 2026-11-25. Kept as written. Where the repo already decides something differently (HyperFrames scene layout, colours from the look, no `dot-studio` repo), the spec in `workspace/features/dot-rig/spec.md` says so.

## 1. Project vision

We are building an original animated YouTube channel exploring the future of humanity, artificial intelligence, technology, work, economics and society through absurdist comedy and speculative storytelling.

This is not another generic AI news channel or faceless educational channel. The goal is to build a recognizable animated entertainment brand with its own character, personality, fictional universe and intellectual property.

**Channel promise:** The future is going to be weird. Dot goes there first.

Creative references:

- Casually Explained: deadpan humour and simplicity.
- Sam O'Nella Academy: absurdist educational storytelling.
- Life Noggin: recurring animated protagonist.
- Sisyphus 55: mature, philosophical themes.
- exurb1a: existential humour and speculative storytelling.
- Kurzgesagt: educational depth and visual consistency.

We should develop our own original visual identity rather than imitate any particular creator.

## 2. Main character: Dot

Dot is an ordinary individual experiencing extraordinary technological changes.

In each episode, Dot experiences a possible future on behalf of the audience. Dot can become a software engineer, doctor, taxi driver, unemployed worker, entrepreneur or simply someone trying to survive in an increasingly strange world.

### Personality

- Intelligent but imperfect.
- Curious and observant.
- Slightly cynical and sceptical.
- Calm, deadpan and unintentionally funny.
- Relatable to ordinary adults.
- Occasionally existential.
- Neither excessively optimistic nor pessimistic.

The contrast between Dot's ridiculous appearance and intelligent narration is central to the comedy.

### Permanent visual identity

- Imperfect circular or blob-shaped body.
- Burnt orange fill: #F45B32.
- Black, irregular, hand-drawn outlines.
- Asymmetrical and expressive eyes.
- Small, understated mouth.
- Thin, flexible, disproportionately long limbs.
- Deliberately awkward anatomy.
- Optional signature crooked tie.
- Minimalist, nonsensical appearance.

The character must be instantly recognizable, even as a small silhouette or thumbnail.

Avoid polished corporate mascots, children's cartoon aesthetics, excessive cuteness, realistic anatomy and glossy 3D rendering.

The more absurd and unconventional the character looks, while remaining simple and memorable, the better.

(Approved design: `dot-canonical.svg`, rules in `CHARACTER.md`.)

## 3. Visual direction

**One orange Dot in an absurd black-and-white universe.**

### Colour palette

- Dot: #F45B32
- Ink: #252525
- Paper: #F7F5EF
- Secondary shading: #A6A6A6

Dot should normally be the only orange character or object in the scene. The surrounding world should primarily consist of monochrome hand-drawn illustrations.

### Artistic style

- Independent editorial cartoons.
- Rough pen-and-ink illustrations.
- Imperfect geometry.
- Newspaper comic aesthetics.
- Surreal and absurdist visual metaphors.
- Subtle paper grain.
- Limited animation.
- Exaggerated movements and reactions.
- Intelligent, adult-oriented visual humour.
- Generous negative space when appropriate.

The character should remain simple. The world around Dot can become increasingly surreal and visually complex. Colour may occasionally be used as a narrative device, but it should be intentional.

### Animation principles

- Subtle line boil.
- Squash and stretch.
- Irregular, flexible limbs.
- Abrupt reactions.
- Awkward pauses.
- Deliberately imperfect movements.
- Exaggerated proportions.
- Unexpected transformations.
- Strong comedic timing.

Render videos at 30 fps, while experimenting with stepped character animation at approximately 10–15 fps. Avoid making the result look like a website with animated SVG icons.

## 4. Technical stack

HyperFrames must remain the sole core composition and rendering framework. Do not introduce Remotion.

Use: HyperFrames, HTML, CSS, SVG, JavaScript / TypeScript, GSAP, reusable external compositions, transparent PNG textures and illustrations, FFmpeg where necessary, a coding agent for implementation and production assistance.

AI image generation can be used to create environmental illustrations, props, textures and reference artwork. Seedance or other generative video tools are optional for particularly complex cinematic or surreal sequences. They must not become the primary character animation system.

Inspect the existing repository, HyperFrames version, documentation and established conventions before implementing anything. Do not assume an API exists without verifying it.

## 5. Core architectural principle

**Do not regenerate Dot. Animate Dot.**

Every episode and shot must reuse the same canonical character assets. Separate the system into three layers:

1. Character design and rig.
2. Reusable character animation.
3. Episode-specific scene composition.

AI should generate performance instructions, storytelling, scene compositions and environmental assets, not independently redesign the protagonist.

## 6. Character rig

A reusable Dot composition with independently controllable elements: body silhouette, body texture, eyes, pupils, eyelids, eyebrows, mouth, left and right arms, hands, left and right legs, feet, clothing, accessories, props, shadows.

Use SVG for controllable geometry and transparent raster textures where necessary to preserve the handmade appearance. Do not sacrifice the original artwork's personality by simplifying it into generic geometric shapes. Support multiple expressions, poses, camera angles and wardrobe variations while preserving the same underlying character identity.

Expression library: neutral, sceptical, sarcastic, confused, shocked, exhausted, happy, sad, angry, terrified, disappointed, existential crisis, awkward smile, eye roll, blank stare.

Movement library:

- Basic: idle, blink, walk, run, jump, sit, stand, turn, look around.
- Narration: talk, explain, point, nod, shake head, gesture, shrug.
- Comedy: facepalm, eye roll, awkward silence, double take, dramatic collapse, slow realization.
- Interactions: drink coffee, type, read, hold objects, use a phone, push and pull objects.
- Absurdist: melt, stretch, flatten, inflate, disintegrate, explode, teleport, grow ridiculously long limbs, transform into unexpected shapes.

Start with a small, high-quality animation library and expand it organically.

## 7. Character API

A custom character animation API on top of HyperFrames and GSAP. Conceptual interface:

```
dot.setExpression("skeptical");
dot.lookAt("camera");
dot.blink();
dot.walkTo({ x: 800, y: 540 });
dot.pointAt({ x: 1400, y: 300 });
dot.talk({ duration: 4 });
dot.shrug();
dot.drinkCoffee();
dot.eyeRoll();
dot.facepalm();
dot.setWardrobe("engineer");
dot.holdProp("coffee");
dot.melt();
dot.stretch();
dot.teleport();
```

These are proposed custom methods, not assumed built-in HyperFrames APIs. All animations must be deterministic, seekable and compatible with frame-by-frame rendering. Avoid uncontrolled randomness, wall-clock timers and state that depends on previously rendered frames. Support multiple Dot instances and other characters in the same composition without ID collisions or shared-state problems.

## 8. Suggested repository architecture

The brief suggested a `dot-studio/` tree (characters/dot with rig, expressions, movements, wardrobe, lip-sync and assets; animations; compositions; effects; assets; episodes). Adapt it to the existing project rather than reorganizing. In this repo the rig is a HyperFrames scene in `tools/motion/hf/Dot/` and episodes are yt video folders.

## 9. Scene composition

Each episode is composed from: script and narration, storyboard, shot descriptions, character performances, environmental assets, camera movements, sound effects, music, transitions, data visualizations where relevant. Use structured scene instructions where useful, for example:

```
{
  "scene": "office_2040",
  "duration": 8,
  "background": "automated_office",
  "character": {
    "id": "dot",
    "wardrobe": "engineer",
    "expression": "skeptical",
    "actions": [
      { "time": 0, "type": "walk" },
      { "time": 2, "type": "lookAt", "target": "robot" },
      { "time": 4, "type": "eyeRoll" }
    ]
  },
  "camera": { "type": "slowPushIn" }
}
```

This schema is conceptual. The objective is to eventually allow the coding agent to assemble an episode using reusable scene components instead of writing every animation from scratch.

## 10. Production workflow

1. Research the episode topic.
2. Write an original script with strong storytelling and humour.
3. Record human narration.
4. Generate timestamps and dialogue alignment.
5. Create the storyboard and shot list.
6. Identify reusable assets and animations.
7. Generate missing environmental illustrations and props.
8. Compose scenes in HyperFrames.
9. Add sound design, music and transitions.
10. Validate character consistency and animation quality.
11. Render and review the episode.
12. Export long-form videos and vertical Shorts.
13. Add useful new assets and animations to the shared library.

Prefer reusable components over one-off implementations where it makes practical sense. Do not overengineer the platform before producing actual episodes.

## 11. Generative AI strategy

Starting balance: 65% programmatic character animation, 30% generated illustrations animated in HyperFrames, 5% optional generated video. Flexible.

Use generative video for complex surreal transformations, dream sequences, large futuristic environments, robot crowds, impossible architecture, cinematic establishing shots. Whenever possible, generate these without Dot and composite the canonical Dot into the shot. When Dot must appear in generated footage, use approved canonical references and reject inconsistent results. Never rely exclusively on the previous generated shot as the reference for the next shot.

## 12. Content strategy

The channel is about what it means to be human in the future, rather than exclusively about AI.

Pillars: future of work 30%, everyday life in the future 25%, money, economics and society 20%, philosophy and existential questions 15%, future technology 10%.

Potential episodes:

1. What If Nobody Had to Work Anymore?
2. I Spent a Day in 2050.
3. My Boss Is an AI.
4. The Last Human Employee.
5. When Intelligence Becomes Free.
6. I Became a Software Engineer in 2040.
7. Being Average in a World of AI.
8. I Bought a Robot to Live My Life.
9. The First Trillionaire.
10. What If AI Made Everything Perfect?

Initially, titles should sell the premise rather than rely on audiences already knowing Dot.

Episode format: 6–10 minutes. An immediate curiosity-driven hook, Dot entering a speculative future, a relatable problem, absurd escalation, factually grounded technological explanation, unexpected consequences, a meaningful or comedic conclusion. Speculative scenarios must be clearly distinguished from factual claims. Dot experiences the future instead of simply explaining it.

## 13. Business objectives

A recognizable animated entertainment brand with long-term commercial potential. Possible revenue: YouTube ads, technology sponsorships, affiliates, educational products, newsletter, merchandise, illustrated books, webcomics, games and interactive experiences, character licensing. The long-term edge is original writing, character IP, technical knowledge, artistic identity and a reusable production system. AI is a production accelerator, not a substitute for originality.

## 14. Initial implementation milestone

Before a full episode, a 60–90-second animation showcase demonstrating: Dot's canonical appearance; idle and blinking; narration and lip-sync; walking; interaction with a monochrome environment; drinking coffee; sarcasm and eye rolling; shock and exaggerated reactions; wardrobe changes; an absurd transformation; camera movement; transitions between scenes; consistent appearance throughout.

Use it to evaluate visual identity, character consistency, handmade animation quality, expressiveness, comedic timing, rendering performance, reusability and production effort. Do not prioritize infrastructure completeness over artistic quality.

## 15. Immediate instructions for the coding agent

Inspect the existing repository and HyperFrames setup, then: identify reusable components and conventions; review the approved Dot artwork; propose a practical plan for the rig; establish CHARACTER.md and DESIGN.md as permanent design references; implement a minimal reusable character system; build the first showcase; render representative frames and inspect them; validate with the HyperFrames tooling; document how future sessions reuse the character and animation system.

Do not independently change the approved character design. Do not introduce Remotion. Do not build an unnecessarily complex general-purpose animation framework. We are building a small, AI-assisted animation studio specifically for Dot.
