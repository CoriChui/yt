# 0005. yt cut beat runs through to the contact sheet

Status: accepted
Date: 2026-11-11

## Context and problem

The beat loop of the older guide planned the beats, rendered three stills and stopped, and a second run with a flag rendered the drafts and wrote the sheet.

## Decision

By default `yt cut beat` plans the beats, checks them, renders the drafts and writes the contact sheet in one run. `--stills` stops early, after three stills per beat.

## Consequences

The steps are in `tools/roughcut/beat.mjs` and described in [fix-one-beat.md](../how-to/fix-one-beat.md).
