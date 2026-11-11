# 0004. A bare count of things needs no picture

Status: accepted
Date: 2026-11-10

## Context and problem

The rule in `AGENTS.md` says a number is spoken only when the picture shows it. Applied to every number, it asked for a picture behind "three agents" or "a hundred lines".

## Decision

A number with a plural noun is a bare count of things and needs no picture. Measurements still do: percentages, money, time spans and durations, multipliers, scores, points, versions, and a number with no noun after it. Rates such as "sixty times a second" are skipped too.

## Consequences

The phrases that are skipped are `story.numberAllow` in `config/defaults.json`. A `video.json` can add or drop entries. The check is `number-without-picture` in `yt cut story` and the honesty check. Commit 1986788 made the change. Where to find the rule: [check-the-cut.md](../how-to/check-the-cut.md).
