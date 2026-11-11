# Compare critic rounds

After each editing round the critic scores the cut again. `yt critic` stores every round and shows what moved since the last one: did beat 7 get better after the fix, did a new leave point appear.

## Run a round

1. Start the critic agent on the new `cut.json` and `brief.md` only. It follows `skills/story-principles/cold-viewer.md`, the one fixed prompt, and writes a round file (JSON) next to its report.
2. Check the file, if you like: `yt critic check round.json`. It stores nothing.
3. Store it: `yt critic add round.json`. It checks the round against the schema and the cut, appends it, and prints the comparison with the last round.

```
yt critic add round.json
yt critic compare 3     # round 3 against round 2
yt critic list          # one line per round: date, cut fingerprint, total
```

A round is refused, and nothing is stored, when a score is out of range, a time is not `m:ss.s`, or a beat label is not in `cut.json`.

## Read the comparison

- `up` and `down` lines: beats whose score changed, with the timeline time and the critic's one line.
- `new leave point`: a beat where a first-time viewer now leaves and did not before. `leave point gone` is the other way.
- `new beat` and `gone beat`: the cut changed shape. Beats are matched by label, because numbers shift when beats move. Renaming a label breaks its history.
- The last line says when the cut fingerprint is unchanged. Then a score that moved is the critic's noise, not your edit. Treat one beat moving by a point as noise either way; two rounds in a row is a note.

## Where the rounds live

`critic/rounds.jsonl` in the video folder, one round per line, only ever appended. Commit it with the video. The rounds are judgment about drafts, with no secrets in them, and the history is the point: it shows what each edit did. Keep a round out of the file only if the critic was given more than the cut and the brief.

The tool never calls a model. The critic writes the JSON, the tool stores and compares.

The round format is in [critic-round.md](../reference/critic-round.md). Changing the prompt: edit `cold-viewer.md` and raise its `Template version`. The tool warns when a round was scored with another version, since scores across versions are not strictly comparable.
