# Spec: music that follows the story, from stems, at any length

Status: approved by the owner on 2026-11-14 ("Approve"). Reviewed by the yt session: approved, notes folded in.

## Intent

The owner asked (2026-11-14, nes-rebuild session, plan `nes-rebuild/workspace/features/yt-audio/plan.md`, W7, decisions D2
and D4) to finish yt's music. yt's music (merged 2026-11-13) is built and tested but has never been used for real: no
track has been filed, and the Resolve volume probe has never run. Episode 1 of nes-rebuild then used music for real, in its
own cut tool, and found what yt is missing:

- The owner wanted no beats under the voice ("there are beats played starting from 01:08"). Subtracting the drum stem from
  the full mix did not work (the mix is mastered, the drums were 3 dB louder after); summing the other stems did.
- A 2:12 track had to cover 5 minutes. A short calm loop repeated 13 times was "too monotonous"; one long repeat at a
  matched bar of the drumless full arrangement worked. yt today lets a short track just stop, with no warning.
- One track per chapter (calm for the research, lo-fi "happy and soft" for the art chapter on), each picking up where it
  stopped after a break for the game's own sound.
- Music under the whole voice, ducked deeper while speaking and lifting in the pauses; the owner then asked for it to be
  "dynamic, the best option for the use case" (D2).

## Goals

1. **Dynamic music (D2).** A music cue with `dynamic: true` (default from `audio.music.dynamic.enabled`) follows the beats it
   plays under, from the cut's own story tags:
   - a beat marked `ownSound`: the music is off (the beat's own sound is the point);
   - a beat with a `peak` (a reveal or result): the music drops out `dropBeforeSec` (0.5 s) before it and comes back
     `returnAfterSec` after it starts, so the moment lands in silence;
   - `shows: "explain"`: `explainExtraDb` (-4 dB) deeper under speech;
   - other beats: the usual duck; the intro and the end play at the cue's full level.
   It is one more curve in `musicEnvelope` (the level is the lowest curve), so the preview, the studio and Resolve agree.
   The studio's music lane shows the dynamic dips and has a per-cue switch, which is the owner's override.
   Approvals: a dynamic cue's sound depends on the beats' `peak`, `shows` and `ownSound` tags, so `musicHash` includes those
   tags of the beats inside a dynamic cue's span (one line in cut-hash.mjs, agreed with its owner); retagging a beat then
   makes the approval stale.
2. **Duck numbers (D4).** `audio.music.duck.leadSec` (0.08): the dip starts this much before speech, so a first syllable is
   never under full music. The default `depthDb` becomes -12 (between yt's -10 and episode 1's -13; "from -10 on 2026-11-14, D4" in its why; no yt
   video has music cues yet, so only previews rebuild), set per video in
   video.json. Both with whys.
3. **Stems.** `yt audio music stems <track id> --keep bass,instruments,melody` sums the kept stems of a filed track into a new
   library entry (`<id>-no-drums` or named by `--as`), with a SOURCES line saying it is made from that recording's stems.
   The stems come from Epidemic's bundle download (the `/yt:music` step files them next to the track). Subtracting a stem
   from the full mix is never offered, with the reason in the how-to.
4. **Length.** `yt audio music extend <track id> --sec S` makes a version at least S long: it plays the track up to a
   point, then repeats a long stretch from a matched bar (the place where the music sounds most alike after both points,
   on the track's own bar grid from its BPM), with a short equal-power crossfade, preferring the longest stretch whose
   match is good (a minimum similarity in config). `--epidemic` asks Epidemic's edit tool for a length instead (the edit
   is filed as `--edit-of`, already supported). Lint warns about a cue whose track is shorter than its span ("stops at
   m:ss; extend it").
5. **Chapters.** A cue's `in` may be `"continue"`: it picks up the track where the last cue of the same track stopped
   (after a break for the game's own sound, or another chapter's track in between). Resolved to a number inside `readMusic`,
   so the music fingerprint (`musicHash` in cut-hash.mjs, which hashes readMusic's output) follows the resolved value.
   Shown in `yt audio music spots` and the studio.
6. **First real use.** File episode 1's two tracks into the music library through yt's own commands (Computer Wiz with its
   stems, then its drumless version made by goal 3, and All Is Good), with their SOURCES lines and the subscription
   condition. This is also the owner's open to-do "one real Epidemic download": record which file names the inbox saw.

## Owner steps (by hand, early)

- `yt cut probe-music` once in Resolve, and record decision 0007 (keyframes or baked). Until then music stays baked.
- Listen to the dynamic music on a real cut in the studio, and adjust the four numbers if needed.

## Non-goals

- Beat matching, tempo change, or mixing two tracks at once (crossfades between chapters stay fades).
- Music sources other than Epidemic.
- Ducking the clips' own sound in Resolve (plan W9, its own spec, after the probe).

## Settings (`audio.music`)

- `dynamic`: enabled true, dropBeforeSec 0.5, returnAfterSec 0.8, explainExtraDb -4, with whys (episode 1: the owner asked
  for dynamic; the reveal lands in silence; explanation needs the words clear).
- `duck`: leadSec 0.08 (new), depthDb -12 (was -10), with whys.
- `extend`: minSimilarity 0.93, crossfadeSec 1.2, minStretchSec 30, with whys (episode 1: 0.985 on a 22 s stretch was
  monotonous; 0.935 on a 92 s stretch was not heard).

## Tests

- dynamic: off under an ownSound beat, a drop before a peak and the return, deeper under explain, unchanged elsewhere, the
  per-cue switch, the same envelope in preview and Resolve form.
- lead: the dip starts leadSec before speech.
- stems: the kept stems summed (sample-exact on generated stems), the new entry and its SOURCES line, a missing stem named.
- extend: on a generated track with a known repeat, the join lands on a bar and the result is at least S long; a track
  with no good match is refused with the best similarity found; lint warns about a short track.
- continue: two cues of one track with a cue of another between, the second picks up where the first stopped; when the
  earlier cue changes, the continued cue's resolved `in` and the music hash both change.
- dynamic and approvals: retagging a beat (peak, shows, ownSound) inside a dynamic cue's span changes the music hash; the
  same retag under a non-dynamic cue does not.

## Docs

- `docs/how-to/add-music.md` and `pick-music.md`: dynamic music, stems, extend, continue, and the subtraction lesson.
- `commands/music.md`: the `/yt:music` step downloads the stem bundle for tracks that may need a drumless version.

## Size and order

Medium to large. Two merges: (1) dynamic music, the duck lead and depth, continue, the short-track lint; (2) stems, extend,
the first real filing.

## Outcome of the first real use (2026-11-14)

Filed into `~/Movies/yt/music` with yt's own commands, OBS off:

- Computer Wiz (838ded4c), 110 BPM, from the full mix in Epidemic's stem bundle, then its four stems with `stems --from`,
  then `stems --keep bass,instruments,melody` (Computer Wiz (no drums)), then `extend --sec 300` on that: 44 bars from
  24.2 s to 120.2 s at a match of 0.931, played twice, 5:24. Episode 1's hand-made version found 42 bars at 0.935.
- All Is Good (0748ca10), 80 BPM. The file had been renamed in episode 1, so it was filed under the bundle-style name
  `ES_All Is Good - Sarah, the Illstrumentalist.wav`; its real download name is not on record.

File names Epidemic gave (the Computer Wiz bundle through the MCP server): `ES_Computer Wiz - Marten Moses.wav` for the full
mix and `ES_Computer Wiz STEMS BASS - Marten Moses.wav` (DRUMS, INSTRUMENTS, MELODY) for the stems. A music track is named
after its artist, not "Epidemic Sound" as a sound effect is, so `inbox` missed it before this change. A browser download of a
music track has not been seen yet; the next one should confirm the same pattern.

SOURCES.md has the two recordings' lines. The two versions made here get theirs when a cue first uses them (`apply --write`).
