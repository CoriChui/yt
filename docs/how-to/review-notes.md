# Review a cut with notes from your phone

Use this to watch the built cut and leave notes where something is wrong, then hand all of them to the editor as one numbered batch. Everything stays on your network. No hosted service is involved.

```
cd <video folder>
yt build                         # the page plays the cut's preview video
yt cut review                    # prints a link, keeps running
```

Open the link on a phone on the same Wi-Fi. Ctrl-C on the computer stops it. The server stops by itself after `review.idleMinutes` (60) with no request.

## On the phone

- The preview video is at the top. Pause on the frame you mean and tap "Note at this frame".
- Under it, one tile per beat with its still, timeline time and voice line. Tap a tile to note that beat at its start.
- A sheet opens with the timeline time filled in. Change it if you want, type the note, tap "Save note".
- Saved notes are listed under the beats, numbered. If the computer cannot be reached, the text stays in the box.

All times are timeline times, the same ones the QA flags and the Resolve timeline use. The page turns the preview's own time into the timeline time for you.

## Read the notes

```
yt cut review --notes            # one numbered batch, in the order they were taken
yt cut review --notes --clear    # the same, then moves the file aside for the next round
```

The notes live in `<output>/review-notes.json` as `{ "notes": [{ "at", "text", "beat", "savedAt" }] }`. `--clear` renames the file with the time in its name. It never deletes it.

Give the editor the printed batch, whole. It reads like this:

```
1. 0:12.4 (beat 3) the title comes in late
2. 1:05.5 still for too long, something should move
```

## The options page

`yt cut preview <spec.json>` (see [preview options](preview-options.md)) has the same notes at the bottom of its page, next to each option's current clip and new sketch. Under each option, "Pin this frame of Now" takes the time of the video you are watching, and "Pin this moment of Option" takes the time in the sketch, counted from where the option starts. Write the note, add it, and "Copy all as one batch" puts the numbered list on the clipboard. That page is a file on disk, so its notes live in the browser until you copy them.

## Limits and safety

- The link has a random token that changes on every run. The server answers nothing without it.
- It listens on the address in `review.host` (`0.0.0.0`, so a phone can reach it) and the port in `review.port` (`0`, any free one). Set `review.host` to `127.0.0.1` to keep it on this computer.
- It refuses to start while OBS records (it cuts a still of every beat with ffmpeg) and when the preview is not this cut (same stamp check as the options page).
- A note is at most 2000 characters and a time must fall inside the cut.
- Only the preview video, the beat stills and the notes are served.
