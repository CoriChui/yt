# Add a rule for this video

Use this when the owner complains about the same kind of thing twice and you want the checks to catch it next time. The rule is kept in the video folder, with the owner's words and the date.

## Add it

```
yt rules add-video "<the owner's words>" --kind <kind> [options]
yt rules list-video
```

The rule goes into `rules/video-rules.json` in the video folder. The date is today's local date. Ids are v1, v2 and so on. `yt cut qa` runs every rule over `motion.json` and `cut.json` and raises one warning named `video-rule` per hit. The evidence names the rule id and quotes the owner. Add `--severity error` to make a hit an error. A waiver can name `video-rule` like any QA rule.

## What a rule can see

A selector says which things the rule looks at. Times are seconds from the start of the shot (or the beat).

- `events:ping,ring` the entries of a shot's `props.events`, by their `k`. From `t` to `end`. No `end` means until the shot ends.
- `shots:StripCard` the shot itself, by composition, name or `props.kind`. From `props.at` (else 0) to `props.out` (else `props.seconds`).
- `overlay` the beat's `overlay` in `cut.json`, from `at` to the end of the beat.

`--part <name>` limits a rule to one part (the shot's `part`, else the beat's `section`).

## Kinds

- `min-hold --select <sel> --min <s>`: it stays up at least this long.
- `ends-before-cut --select <sel> [--cut-props a,b]`: it never runs across a cut. Cuts are the numbers in `props.cuts` and in the props you name. It also flags one that runs past the end of its shot.
- `no-overlap --a <sel> --b <sel>`: the two never share a frame in the same beat.
- `max-count --select <sel> --max <n> [--per part|beat|video] [--mode total|alive]`: at most n. `alive` counts what is on screen at once.
- `side-colour --select <sel> [--colours a=#hex,b=#hex | json]`: one colour per side per part. With a map, the colour must match it. The JSON form can key the map by part, with `*` for all parts. Items carry `side` and `colour` (events), or `props.side` and `props.colour` or `props.sides` (shots).
- `manual --why "<what a person checks>"`: no check runs. `yt doctor` lists every manual rule as not enforced, with the count.

A rule uses one selector source. To cover events and cards, add two rules.

## What already exists

These QA rules stay as they are, and a video rule does not replace them: `mark-off-sprite` and `highlight-off-object` (a mark on the right thing), `loss-mark-pile` (X marks alive at once), the pixel mark checks in `qa-marks.mjs`. `max-count --mode alive` is the generic form of the pile check.

## Limits

A rule can only judge what is written in `motion.json` and `cut.json`. If a video draws its marks into rendered pieces and not into `props.events`, a mark rule has nothing to read. Write the marks into the shot's props, or keep the rule as `manual`.

Code: `tools/rules/lib/video-rules.mjs`. Tests: `tools/rules/test/video-rules.test.mjs`.
