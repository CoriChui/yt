# Agent Devlog rules

These rules load after the shared rules in AGENTS.md, for videos on the Agent Devlog channel. Where a check enforces a rule, the check is named in brackets.

## Honesty

- Every claim on screen points to real footage, a log, a report, or a render from real code. [yt build: honesty, line vs picture]
- Check every voice line against the record: times from session logs, numbers from test or judge runs, who typed what from the panes.
- A capture gap is said once, in the voice or the description.
- A made-up picture (an illustration of bytes, a layout, numbers) says "illustration" inside the graphic's own heading.

## Disclosure

- No AI-use disclosure: no line in the voice, no sentence in the description. The owner's call for the whole channel (2026-11-15).

## Recording

- OBS must be recording before any on-camera action, including starting agent sessions. Check its status before typing into a recorded pane. [yt rec preflight]
- Preflight must be all clear before every on-camera step. [yt rec preflight]
- Before any new kind of shot, run the 10-second picture and sound test. Never claim a source records sound without measuring it. [yt rec test]
- A sequence that was filmed is never re-run on camera as if for the first time, and the owner is never asked to repeat one. Show the result and log the rest.
- Give the owner every on-camera command written in full. Never "press up arrow".
- Inside a sandbox the recorder may be out of reach. "Can't reach OBS from here" is not evidence that nothing was recorded.

## The story

- The first 20 seconds show the artifact working or the odd thing happening, plus one sentence naming a question about the result, in words a stranger gets.
- Show the thing being built, working: on screen by 0:20, 30% or more of the runtime, and the last thing we see. [yt build: story]
- Name and show the tools.
- Real chronology is kept. Do not reverse it for a better opening.
- One exception: a single preview of the finished artifact, 5 s at most, inside the first 20 s, with the voice saying plainly it is the end result. Tag the beat `preview: true`. [yt cut honesty]

## Look and sound

- About 75% real footage plus simple designed visuals.
- Real footage proves, designed pictures explain. Use the real page, the real code or the real terminal over a designed stand-in. Screen and game footage sits alone on the backdrop, cropped to its picture.
- Dim-and-mark is allowed on designed text holds (the old text drops to about 30%, the new line lights). On footage a highlight stays an underline only, per decision 0003.
- How fast the video cuts is picked per video, not fixed by the channel (owner, 2026-12-12). The owner picks fast, medium or slow at the storyboard stop with the lead's pick beside it, and `yt cut story` reads the shot lengths from it. See `docs/how-to/pick-the-pace.md`. [yt cut story]
- Punch in on the detail and go back wide as a rhythm, not only when a line names a thing. Show one result from 2 to 4 angles in a row, each a different moment (never the same moment from two cameras back to back, see AGENTS.md). Cut away quickly to the doc, the code, the prompt or a reaction.
- A slow push is allowed on a still or a hold, up to the `motion.drift` cap (`motion.peakDrift` on a peak). Wipes, whips and push-ins run through the video inside the channel's transition budget (`motion.transitions.budget`), each with a cause.
- Big numbers over the picture ("1,112 ROOMS") and system labels ("PHASE 2") are allowed as designed type, when the number or the name comes from the record.
- Labels on game footage only when it isn't clear what or whose a thing is. A unit or a side plainly in frame needs no tag (owner, 2026-12-14: "we have too much unnecessary labels, show only when it's not clear").
- No marks by default, rings and brackets too: a mark goes on game footage only where it is unclear what or whose a thing is, and its `why` in motion.json says what is unclear without it (owner, 2026-12-15: "make corner frame highlights when you show units instead of round pulse ... round circles only for buildings", after C351 "keep a mark only where unclear what/whose"). Units get brackets, never rings. `yt motion check` warns on a mark with no `why` and on a ring on a unit. `yt cut unmark <beat>` takes a beat's marks off. [yt motion check]
- Reply cards are small: a lower third or a side panel. The footage stays visible and the real text stays (owner, 2026-12-14: "i don't like these bigass cards").
- No music on rule cards (owner, 2026-12-14: "there is unnecessary music like sound at 4:29 at the start of engineer round", then "should go too").
- Every game shot fills the frame width the same way: crop each one to the full width (owner, 2026-12-14, picked "crop every game shot to fill the full width"). This sets how "cropped to its picture" above is done for game footage.
- No camera pushes or kicks on footage, and none on reveals (owner, 2026-12-14: "again these camera push in jerks in the ending, remove them"). The slow push above stays for stills and designed holds only. `yt cut lint` refuses `fx.drift` on a footage beat. [yt cut lint]
