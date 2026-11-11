# Approve voice lines

Every voice line in a cut must be a line the owner approved. The QA rule `voice-approved` checks it on every `yt build`. An approved line that reverted, a line nobody approved and a beat with no approved line are errors. Without an approved list the rule says info and checks nothing.

## The files, in the video folder

- `voice-base.json`: a frozen copy of the cut from the moment you start tracking. Only its beats' `label` and `voice` are read. Never edit it.
- `voice-changes.json`: the owner's changes, in order. This is the one you edit. Shape: `schema/voice-changes.schema.json`.
- `voice-approved.json`: built by `yt voice approve` as `{ beat label: line }`. Never edit it by hand. Commit it with the changes file.

The format is in [voice-changes.md](../reference/voice-changes.md). The names are config (`voice.base`, `voice.changes`, `voice.approved` in `video.json`).

## Build the list

```
yt voice approve
yt voice approve --base cut.v3.json --changes voice-changes.json --out voice-approved.json
```

Without a changes file the list is the base cut's lines alone. A change that matches no line, a relabel of an unknown label, an add for a label that already has a line, or an entry that does not fit the schema stops the run and writes nothing.

## Record a change

Add an entry for every line the owner approves, cuts or moves, and put the owner's own words in `words`, the way `storyboard/approvals.jsonl` keeps theirs. `v` is the cut version the change was made in. `why` is the reason.

- Replace a line: `{ "from": "old line", "to": "new line", "v": 4, "words": "what the owner said" }`
- Replace a part of a line: add `"sub": true`; `from` is then a part of the line.
- A new beat's line: `{ "add": true, "label": "Beat label", "to": "the line", "v": 4, "why": "...", "words": "..." }`
- An owner cut: `{ "cut": true, "from": "the line", "v": 4, "why": "...", "words": "..." }`. Add `"label"` when the same text is in more than one beat and only one is cut.
- A line kept under a new label: `{ "relabel": { "from": "Old label", "to": "New label" }, "v": 4, "why": "...", "words": "..." }`

Then run `yt voice approve` again and `yt build`.

## Empty template

`voice-changes.json`:

```json
[]
```

## Waiving

A beat can waive the rule with `"qa": { "allow": ["voice-approved"], "why": "..." }`. Use it only when the owner said to keep the line for now, and say so in `why`.
