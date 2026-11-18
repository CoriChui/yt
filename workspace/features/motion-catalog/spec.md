# Motion catalog: the full research, and screen recordings

## Why

The motion library shows 81 components. The research behind it holds about 300 distinct ones, and the seed stopped at the 60 the first spec asked for. The channel's footage is mostly screen recordings, and the catalog has nothing made for them.

Owner, 2026-11-18: "Not only camera but for all categories focus on screen recordings. we got like 1k items from the research why there is only 81". Then "yes, start in a worktree" to the plan below.

## Goals

1. Import the rest of the research. One component per distinct move or look, not one per direction: Animista's 662 animations become about 95 groups, each with its directions listed as variants.
2. Screen recording components in every category it makes sense for, from a new research pass (report "Screen recording motion components" in the owner's reports folder).
3. A cross-category tag. Components get `tags` (array of strings). The first tag is `screen`. The light table gets a "Screen recording" chip that filters every category to tagged components, with its count.

## Rules that hold

- Each component names its source. Numbers carry MEASURED, CONVENTION, OPINION or UNVERIFIED as now. Nothing invented.
- Each component has a preview the page can draw. No blank frames. A new preview kind is fine when an existing one can't show the move.
- Channel rules are not changed by the catalog. A component that breaks one (typing ticks, label chips, blur over private text, idle drift) gets `rule: "warn"` and a `ruleNote` naming the rule, so the composer warns.
- Same JSON shape as today (`schema/motion-component.schema.json`), plus `tags` and an optional `variants` (array of strings).
- No duplicates: a name already in the catalog is extended, not copied.

## Not in scope

- Rendered example scenes per component (a separate, open question for the owner).
- Changing the page's look.

## Done

- The catalog holds every distinct item in the research, or a list of the ones skipped with the reason.
- The "Screen recording" chip works, and each category that has screen components shows them.
- `yt doctor` motion library check passes, tests pass, `yt motion library` opens offline.
