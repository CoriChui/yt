# Preview spec

The JSON file that `yt cut preview <spec.json>` reads. How to use it: [preview-options.md](../how-to/preview-options.md).

```json
{
  "slug": "closing-card",
  "title": "Closing card: keep it or show the ring",
  "note": "One or two sentences for the top of the page.",
  "cut": "cut.json",
  "preview": null,
  "range": [1, 40],
  "shotSec": { "card": 3, "explain": 6 },
  "recommended": ["ring-first"],
  "options": [ ... ]
}
```

| Field | Meaning |
|---|---|
| `slug` | Required. Lowercase letters, digits and dashes. The page goes to `<output>/previews/<slug>/`. |
| `title`, `note` | Page heading and an intro line. |
| `cut` | The cut list, relative to the spec file. Default: `cut.json` in the video folder. |
| `preview` | The cut's preview video. Default: `<output>/preview/<cut>-focus.mp4`, else `<cut>.mp4`. |
| `range` | `[first, last]` beat numbers the pacing strip shows. Default: all. |
| `shotSec` | Seconds for a panel that gives `shows` and no `sec`, by kind of shot. |
| `recommended` | Option ids named on the page as the pick. Informational. |

## Option

```json
{
  "id": "ring-first",
  "title": "Ring first, then a short card",
  "idea": "The timer ends and the ring says so before a word is spoken.",
  "check": { "status": "holds", "source": "build/timer.test.js, the ring test", "note": "true to the build" },
  "replaces": [3],
  "estimate": { "artifact": 2, "card": 1.5 },
  "panels": [ ... ]
}
```

- `id`: unique in the spec. `title`: required.
- `idea`: optional. One sentence on what the shot tells, in words a stranger gets. The page shows it under the option's heading, above the clips. A spec without it still works. Motion shots should have one: see [design-a-motion-shot.md](../how-to/design-a-motion-shot.md).
- `check.status`: `holds`, `fails` or `unchecked`. `holds` and `fails` need `check.source`, what the check was run against. `note` is free text.
- `replaces`: the beat numbers the option takes the place of, in order. They need not be next to each other.
- `estimate`: optional. Seconds per kind of shot (`artifact`, `process`, `explain`, `card`, `person`) for the strip row, when the panels are not the real pacing.
- `panels`: the sketches, in order.

## Panel

```json
{ "sec": 2, "shows": "artifact", "voice": "At zero it rings.", "peak": "reveal",
  "check": { "status": "holds", "note": "in the test log" }, "kept": false, "draw": [ ... ] }
```

- `sec`: seconds on the timeline. `0` is a cut with no picture. Without `sec`, `shows` must have an estimate in `shotSec`.
- `shows`: the beat kind, as in the cut list (`artifact`, `process`, `explain`, `card`, `person`). Colours the strip block.
- `voice`: the line, spoken by the draft voice and shown as a subtitle.
- `peak`: marks the block on the strip (`reveal`, `fail`, `twist`, `difference`, `joke`, `quote`).
- `check`: a badge for this panel alone.
- `kept`: `true` says the panel is a beat kept as it is.
- `draw`: the parts of the sketch.

## Draw parts

The sheet is 320 x 180. A part with coordinates is drawn where it says. A part without them is placed for you: pictures (`screen`, `still`, `board`, `bars`, `ring`, `curve`, `arrow`) share the top in up to three columns, text lines stack under them, and a panel with only text is centred.

| type | fields |
|---|---|
| `box` | `x y w h`, `label`, `size`, `color`, `fill` |
| `line`, `arrow` | `x1 y1 x2 y2`, `color` (placed without coordinates, `arrow` takes `label`) |
| `curve` | `points` as `[[x, y], ...]`, `color`; without points, a line falling across the cell, with `label` |
| `screen` | `x y w h`, `label`, `color` |
| `still` | `path`: `"<video> @ <time> (note)"`; one grey frame of that video. `label` replaces the note |
| `board` | `slots` (a number, or a list of labels), `ticks` (`"match"`, `"fail"` or null per slot), `label` |
| `bars` | `rows`: `{ label, value, color }`, or two series, `{ label, a: { value, text }, b: { value, text } }` with `aColor` and `bColor` |
| `ring` | `n`, `m` (shows `n/m`), `color`, `label` |
| `text` | `text`, `x y` and `anchor`, `size`, `color` |

`color` is a name from `look.sketch.colors` (`ink`, `graphite` and whatever the config adds; the defaults are `accent`, `warm`, `match`, `fail`, `note`) or any CSS colour.

## Checks on the spec

The run stops and lists every problem when: the slug is missing or not lowercase, an option has no unique id or no title, an `idea` is not text, `check.status` is not one of the three, a checked option has no source, `replaces` is empty, out of range or out of order, an option has no panels, a panel has neither `sec` nor an estimate, a draw type is unknown, or `range` is not `[first, last]`.
