---
name: video-qa
description: Checks a cut in a yt video folder before the owner sees it, and works an owner's glitch report end to end (locate by timeline time, find why QA missed it, fix the cause, add a rule, rebuild, gate, look at frames). Use in a yt video folder when a cut is about to go to Resolve or the owner reports a visual glitch.
---

# Video QA

A scripted edit can be checked like code. Every glitch the owner can see is either in the data that drives a shot (the plan: camera path, highlight boxes, timings) or in the rendered pixels. Check both, gate the import on the result, and turn every glitch a person finds by eye into a rule, so the same kind never reaches them twice.

**Nothing goes to the owner (a Resolve import, a preview) until the QA gate passes and you have looked at the frames you changed.**

The tools: `yt cut qa [--changed | --beats 3,5] [--gate]` writes `<output>/qa/<cut>-qa.html` and `.json`; `yt build` runs the whole round in order. Every flag carries the beat's timeline time.

## The loop for an owner's glitch report

1. **Locate by time, not number.** The owner gives timeline times. Map the time to the beat in the cut list. If the beat has no such element, find the one that does and say which one you took.
2. **Ask why QA missed it.** Run `yt cut qa --beats <n>` first. If a rule fired and was waived or ignored, that is the bug. If no rule covers it, the missing rule is part of the fix.
3. **Fix the cause, not the instance.** One leaked path means the pattern list is incomplete; one blinking label means the drawing code has a state bug other shots share.
4. **Add the rule.** A deterministic check plus a test that fails on the old render or plan. Confirm it fires on the real example before the fix lands (keep a copy of the old render).
5. **Re-render only what changed**, then `yt build`.
6. **Look.** Pull frames across the whole changed beat (every 0.25 s around the problem) and view them.
7. **Import, then read the import report** (items, offline clips, markers), and give the owner the new timeline's exact name.
8. **Log it** in `scratchpad.md`: time, what, cause, fix.

## Gate order

render (only changed shots), timeline, preview, `yt cut qa --gate` (exit 0), look at changed frames, import, check the import report. A stale preview makes the gate meaningless; rebuild it first. `yt build` keeps this order.

## What the rule families catch

- Plan: camera drift or reversal, highlight flicker, one-sample jumps, a box count that morphs, a target not found.
- Text at edges: a push-in cutting lines.
- Highlights: a box on the wrong text.
- Marks: a mark visible before it draws, two marks on one word, outline glyph artefacts.
- Content: stuck beats, nearly empty frames, a hard cut inside a beat, near-duplicate beats, the same graphic twice, an element arriving in a beat's last half second.
- Footage: frame drops and choppy sources (it says which).
- Sound: a loudness jump between neighbouring beats.
- Privacy: account name, local paths, leak words, in any script.
- Structure: numbered sequences with gaps, missing renders, length mismatches.
- Regression: a fix changing other beats.

## Triage

- **Real glitch:** fix it, re-check that beat with `--beats`, look at frames.
- **Known and accepted:** a waiver in the cut list (`qa.allow` with a one-line, specific `why`).
- **Privacy: never waived, always covered.** A solid patch in the surrounding colour, trimmed so pane borders stay. Never blur private text: blur stays readable.
- **Taste** (boring, untrustworthy, two shots that don't connect): QA can only list candidates. Show the owner frames; don't claim a pass.

## Common mistakes

- Fixing the reported beat only. Fix the shared cause and look for the same pattern elsewhere.
- Importing because the gate is green. Look at the changed frames first.
- Trusting beat numbers. Confirm by timeline time or content.
- A new glitch fixed without a rule and a failing test.
- Running heavy renders while OBS records. `yt build` refuses; don't work around it.
