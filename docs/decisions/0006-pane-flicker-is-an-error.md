# 0006. QA pane-flicker is an error

Status: accepted
Date: 2026-11-11

## Context and problem

A window frame that comes and goes in a shot covers the rest of the picture flat dark in the frames where it shows. The rule `pane-flicker` first raised a warning, and a warning does not close the gate.

## Decision

`pane-flicker` is an error, the owner's call. A pane stays for the whole shot, so a frame that comes and goes is a false read off a busy picture. The error blocks the gate.

## Consequences

The rule is in `tools/roughcut/lib/qa-plan.mjs` and listed in `skills/video-qa/rules.md`. It can be waived with a reason like any rule that is not about privacy ([check-the-cut.md](../how-to/check-the-cut.md)). Commit 2b0fcb3 made the change.
