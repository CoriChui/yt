# Make a rough cut

One round of the edit turns a cut list into a Resolve timeline with every clip in place. This page is the way in. Each step has its own page.

## One round

1. Write or change `cut.json`. The fields are in [the cut list reference](../reference/cut-list.md).
2. Add a push-in or an underline where a line must be seen: [add-focus-moves.md](add-focus-moves.md). Add a designed shot where a card or a picture helps: [render-motion-graphics.md](render-motion-graphics.md).
3. Fix a few beats without a full build: [fix-one-beat.md](fix-one-beat.md). To choose between ways of doing a stretch before rendering any: [preview-options.md](preview-options.md).
4. Run `yt build` from the video folder. It runs every check and the QA gate, builds the timeline and the preview, and with `--resolve` imports it. [edit-a-video.md](edit-a-video.md) lists the steps and how to give notes. [check-the-cut.md](check-the-cut.md) says what each gate means and how to waive one.
5. Once the voice is recorded, time the cut to it: [time-the-voice.md](time-the-voice.md). Every voice line must be one the owner approved: [approve-voice-lines.md](approve-voice-lines.md).
6. Import into Resolve: [import-into-resolve.md](import-into-resolve.md). Music: [add-music.md](add-music.md).

## Rules that people look for here

- A bare count of things needs no picture. "Three agents" or "a hundred lines" can be spoken without showing the number. Percentages, money, durations, multipliers and scores still need one. The details are in [check-the-cut.md](check-the-cut.md), and the decision is [0004](../decisions/0004-bare-counts-need-no-picture.md).
- A highlight is an underline and nothing else. Nothing is dimmed ([0003](../decisions/0003-highlight-is-an-underline.md)).
- Times are timeline times. A report prints `beat 3 "label" at 0:07.5 (source A 1:27:51)`: the first time is the timeline.

## When something goes wrong

[known-problems.md](known-problems.md) lists what has gone wrong before and what to do. [keep-token-use-down.md](keep-token-use-down.md) says how to hand work to a fresh agent. The QA rules are in `skills/video-qa/SKILL.md`, and their settings in [tune-qa-rules.md](tune-qa-rules.md).

Why a preview or an import file can be refused as old: [cut-stamps.md](../explanation/cut-stamps.md).
