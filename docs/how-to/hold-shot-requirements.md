# Hold a video's shot requirements

A video's `shot-requirements.md` is a list of the owner's lines about how shots look and move. Every line must map to a check, so a line is never held by eye only (owner, 2026-12-14: "I already told you to use all configuration programmatically, enforce it").

## The map

`shot-requirements.map.json` in the video folder has one entry per line (`tools/shotreq/lib/map.mjs`):

- `machine`: a QA rule of `yt cut qa` holds it. `rules` names the ids (the list is `RULES` in `tools/roughcut/lib/qa-waivers.mjs`, or `video-rule:<id>` from `rules/video-rules.json`).
- `judge`: only a viewer can say. The critic gives a verdict on it.
- `both`: a rule holds part of it and the critic judges the rest.

A line's id is a hash of its words (`sr-1a2b3c4d`). A new or reworded line has no entry, so `yt doctor` fails and `yt build` and `yt cut preview` refuse until it is mapped:

```
yt shotreq list
yt shotreq map sr-1a2b3c4d --machine footage-push --why "fx.drift on footage is an error"
yt shotreq map sr-5e6f7a8b --judge --why "marks must look precise, a viewer decides"
```

Lines under "Clashes", "Gaps" and "Suggested" headings, and the "Dropped:" list of an owner decision, are not requirements.

## The machine checks the data can answer

Existing rules (`footage-push`, `camera-kick`, `highlight-off-object`, `loss-mark-pile`, `overlay-covers-footage`, `heading-overlap` and others) plus three added for this: `footage-full-width` (game footage not cropped to the frame width), `repeat-mark` (the same kind and colour of mark on the same subject again within the next 3 beats, boxes and keyed marks included) and `label-repeat` (a label already shown within two beats). All three are warnings.

## The judgment stage

For `judge` and `both` lines, the yt:critic agent looks at the cut and its frames and writes `judge/shot-requirements.json`: `{ "verdicts": [{ "id", "verdict": "pass|fail|na", "evidence": "beat and frame" }] }`. `yt shotreq checklist` prints its lines and `yt shotreq stamp` stamps the file with the cut's hash. The gate (`tools/shotreq/lib/gate.mjs`) is closed when the file is missing, stamped for an earlier cut, skips a line, has a pass with no evidence, or has a fail the owner has not waived. A waiver is `{ "id", "why" }` in `judge/shot-requirements.waivers.json`, and `why` holds the owner's words in quotes.

Where the gate is held:

- `yt build` (draft and final) refuses. `yt build --for-review` still renders for the critic but imports nothing into Resolve.
- `yt cut preview` refuses. `yt cut preview --for-review` is the copy for the critic.
- `yt flow` keeps the cut stage open with the reason.
- `yt doctor` fails on a line with no mapped check.
