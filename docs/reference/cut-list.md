# The cut list

`cut.json` in the video folder says beat by beat which recording or render plays and where. The format is `schema/cut.schema.json`. `tools/roughcut/lib/cut.mjs` (`readCut`) reads it and turns each beat into a timeline clip. `yt cut lint` checks both and names every problem by beat number, label and timeline time. The sample's `cut.json` is a working example.

To write one in a round of the edit, see [make-a-rough-cut.md](../how-to/make-a-rough-cut.md).

## The top

- `name`: the timeline's name in Resolve. Each import adds the date and time.
- `fps`, `width`, `height`: the timeline. Defaults come from `config/defaults.json` (`timeline`: 60 fps, 3840 by 2160). `fps` is a whole number from 1 to 120.
- `media`: short keys to files, for example `"A": "~/Movies/yt/<slug>/raw/session.mp4"`. Beats and music cues use the keys. A relative path is read against the video folder (the one with `video.json`), also in a Short's list, wherever the command runs from.
- `mediaDates`: no longer read (2026-12-01: the footage date check is gone). Still accepted so older cut lists stay valid.
- `story`: `artifact`, `use` and `claim` in plain words, plus `thresholds` that override the story checks for this cut (names in [check-the-cut.md](../how-to/check-the-cut.md)).
- `terminals`: optional, the media keys of terminal recordings, `["A"]`. With `resolve.lut.terminals` on, the Resolve import sets the terminal-neutral LUT on their clips. See [import-into-resolve.md](../how-to/import-into-resolve.md#terminal-recordings-in-the-06-look).
- `music`: cues, see below.
- `sfx`: sound cues placed by timeline time, see [add-sound-cues.md](../how-to/add-sound-cues.md). A cue with `meme` (a vault id) is a meme sound: its `file` is a name in `<output>/memes/`, its source comes from the vault, and it is held at least 6 dB under the voice instead of 12.
- `cuts`: decisions from `scratchpad.md` that were cut on purpose, each `{ "decision": "D3", "why": "..." }`.
- `beats`: the list. At least one.

## A beat

Every beat has a `label`. `scene` is an optional short name and `note` goes into the beat's Resolve marker. Then one of three kinds.

- Footage: `src` (a `media` key), `in`, and `dur` or `out`. Never both. Optional `pad`, `speed` and `mute`.
- Placeholder: `placeholder`, the length in seconds. The timeline shows a slate that names the missing shot, and the gate fails until it is filled.
- Graphic: `"type": "graphic"`. The picture is the motion shot that names this beat (see [render-motion-graphics.md](../how-to/render-motion-graphics.md)).

Timecodes (`in`, `out`, `dur`, `pad`, `search`) are `h:mm:ss`, `m:ss` or seconds, decimals allowed.

- `in`: where the clip starts inside the recording.
- `pad`: starts the clip that many seconds earlier and keeps the end. Use it where the timecode is only approximate.
- `speed`: above 0, up to 30. A beat that has a speed and no `fx` becomes its own retimed clip, so no speed is set by hand in Resolve. Its timeline length is `dur / speed`.
- `mute`: the clip's own sound is not wanted.
- `meme`: a vault id. The beat is a meme clip: its `src` is a media key that points into `<output>/memes/`. `lint` fails an id that is not in the meme vault or a file that is missing. `honesty` skips it, `verify` does not apply, and the story checks count it as a reaction, never as the artifact. Its own sound is held at least `memes.maxBelowVoiceDb` (6) dB under the voice peak in the preview and in Resolve. `/yt:memes --apply` writes these beats; see [add-memes.md](../how-to/add-memes.md).
- `overlay`: a transparent clip drawn over the beat, such as a kinetic type card: `{ "src": "<media key>", "at": 1.2 }`. `at` is seconds into the beat's timeline time (after `speed`), so the card moves with the beat when the cut is retimed. `yt build --resolve` puts every beat's overlay on one video track named "Kinetic type" above the picture (V2, or V3 over the temporary captions) and cuts it at the beat's end. `yt cut preview` draws it over the beat. `lint` fails a key that is not in `media` and a clip that runs past its beat. Use a file with alpha, such as ProRes 4444 `.mov`.

## Fields the checks read

- `standin`: the beat's shot is not the real one yet, and why ("scripted play", "no sound"). The storyboard shows it as a stand-in with that reason and a final is refused (`standin-in-final`). Remove it when the real shot is in. A reason that starts with "new" ("new shot not built yet") makes the storyboard draw a stand-in tile in place of the clip's frame (`docs/how-to/judge-a-storyboard.md`).
- `reuse`: the id of a built shot this beat plays on purpose ("S02-01") when its own label names another shot. "built clip S02-01" in the note says the same. `lint` warns on a beat whose clip file carries another shot's id with neither mark, and on a media key shared by beats whose `standin` differs; `yt cut src <beat> <file>` gives one beat its own clip (`docs/how-to/repoint-one-beat.md`).
- `evidence`: what the picture really is: `footage`, `cast`, `log`, `report`, `render`, `illustration` or `demo-later`.
- `voice`: the spoken line. `voiceAt`: where it starts, in timeline seconds from the beat start (0 to 600). `yt audio retime --write` sets it.
- `verify` (a text or a list) and `search` (seconds around the clip to look in): text that must be on screen during the clip.
- `numbersShown`: numbers the picture shows that are not in `verify` or in the graphic's own text.
- `namesShown`: names from the voice line that the picture really shows but OCR can't read, such as a logo with no label: `["Three.js"]`. The line-vs-picture check and the timed picture check (`yt audio picture`) count them the way they count `numbersShown`. Use it for that one beat instead of a global `picture.ignoreWords` entry.
- `about`: what a highlight is about, when its words cannot match the voice literally.
- `fx`: the focus moves, described in [add-focus-moves.md](../how-to/add-focus-moves.md). `fx.chips` is refused by the schema: there are no on-screen label chips.
- `shows`: `artifact`, `process`, `explain`, `card` or `person`.
- `peak`: `reveal`, `fail`, `twist`, `difference`, `joke` or `quote`.
- `goal`: this beat says the goal. `built`: an artifact beat that shows the thing this video built. `over: "artifact"`: a card shown over the artifact. `hookEnd`: the last beat of the hook (needed when `resolve.hookAudioCheck` is on).
- `held`: label text for footage shown as a held picture on purpose.
- `section`: a name, set on the beat where a section of the video starts. The section runs to the next beat with a `section`. The first motion shot of the section (the one on the earliest beat) prints the 06 section rules; the rest do not. See [render-motion-graphics.md](../how-to/render-motion-graphics.md#the-06-devices).
- `synthetic`: realistic AI-made media in this beat a viewer could take for real, in a few words ("cloned voice on this line", "generated clip"). `yt packaging check` then warns the owner to tick the platform's "Altered or synthetic content" box at upload. Leave it out for stylized pictures and for the things the agents built.
- `decisions`: scratchpad decisions this beat carries out, for example `["D1"]`. Each is `D` and a number.
- `ownSound`: `true` means the beat's own sound is the point (a game's tune, a sound test). No voice over it, no trim, no speed change: `yt audio tighten` and `retime` leave it alone, and lint warns about a voice line on it. It is part of the approval fingerprint.
- `gain` (dB, -60 to 0), `fadeIn` and `fadeOut` (timeline seconds, 0 to 30): the level of the beat's own sound. They work on an `ownSound` beat too, with or without a voice, and come on top of the duck under a line. A muted beat, a placeholder or a meme beat can't set them (a meme's level is `audio.meme`). They are part of the approval fingerprint.
- `speedBy`: `{ "by": "tighten" | "retime", "speed": 1.12 }`, set with `speed` by `yt audio tighten` or `retime`. It only says who changed the speed (QA notes a speed above 1.1 or under 0.9 from it) and is not in the fingerprint; `speed` is.
- `refrain`: the beat repeats an earlier picture on purpose.
- `qa`: `{ "allow": ["rule-or-family"], "why": "one specific line" }` waives gate rules for this beat. See [check-the-cut.md](../how-to/check-the-cut.md).

## Music

Each cue has `src` (a `media` key) and `from` (a beat number from 1, counted from the first beat). Optional: `to` (a beat number, included; without it the cue plays its file once), `gain` in dB (-60 to 6), `fadeIn` and `fadeOut` in seconds (0 to 30; 0.5 in and 1 out by default), `in` (seconds into the file, or `"continue"`: where the last cue of the same `src` stopped), `underVoice` (true or false, false by default), `dynamic` (true or false; default `audio.music.dynamic.enabled`: the cue follows the beats' `ownSound`, `peak` and `shows: "explain"` tags). With `underVoice: true` the cue plays 12 dB down under the voice (`audio.music.duck.depthDb`, the dip starting `leadSec` 0.08 s before the first word); without it the cue is held silent while the voice speaks. Set it only where the owner asked for music under the voice. `lint` warns about a cue without it that overlaps the voice by 1 s or more, and about a cue whose track stops before the cue ends. `underVoice` counts in the cut stamp. Cues do not move with their beats by themselves: `lint` warns when the beats a cue was built over have moved, and `yt audio music follow --write` moves the range. Read by `tools/roughcut/lib/music.mjs`. See [add-music.md](../how-to/add-music.md) and [pick-music.md](../how-to/pick-music.md).

## Times in reports

A beat prints as `beat 3 "label" at 0:07.5 (source A 1:27:51)`. The first time is the timeline, the one in brackets is the recording. The timeline time comes from `tools/roughcut/lib/timeline.mjs`, with the same frame rounding as the FCPXML.

## Shorts

A Short's list sits at `shorts/<name>/cut.json` in the video folder. It is a normal cut list with a few rules on top, checked by `yt cut lint` (`tools/roughcut/lib/short-lint.mjs`). See [make-shorts.md](../how-to/make-shorts.md) for where its files go.

```json
{
  "name": "Fast fail", "fps": 30, "width": 1080, "height": 1920,
  "media": { "A": "raw/session-1.mp4" },
  "short": { "from": "../../cut.json", "fromStamp": "<the long cut's stamp>" },
  "beats": [
    { "label": "Hook", "src": "A", "in": 11, "dur": 4, "hookEnd": true, "voice": "It failed in nine seconds flat.", "emphasis": "nine", "from": { "beat": 1, "label": "Hook" }, "frame": { "mode": "follow" }, "fx": { "target": "TIMER" } },
    { "label": "Win", "src": "A", "in": 52, "dur": 6, "shows": "artifact", "from": { "beat": 3, "label": "Win" }, "frame": { "mode": "crop", "crop": [1312, 0, 1216, 2160] } }
  ]
}
```

- `short` (top level, required in a Short): `from` is the long cut, always `../../cut.json`. `fromStamp` is the long cut's stamp when the Short was planned. `candidate` is optional for now. A list with `short` anywhere else is refused.
- `from` (per beat): `{ "beat": <long beat number>, "label": "<its label>" }`, the long beat it comes from. Every beat with a `src` needs one. The label must be the long beat's label now and the long beat must have footage. The `from` beats keep real order: a beat never names an earlier long beat than the beat before it (the same one is fine). A beat may go back only when its `from` carries the owner's waiver with their own words, `"waive": { "order": "<owner's words>" }`; an empty quote is no waiver, and a waived beat still prints a warning.
- `reach` (per beat, and on a stack's `bottom`): `{ "moment": "<one line>" }`. A beat may play more of the same recording than its long beat used, or another real recording of the same moment (owner, 2026-11-17). Then it says which moment it shows. Without `reach`, a beat that plays another file, or a span past the long beat's (read the way the build reads it: `pad`, `out`, `dur`), is a lint error. A stack's bottom needs its own `reach`.
- Media in a Short: every file is an original recording (under `paths.raw`) or a render from real code (under the video's output folder). Anything else is a lint error, and the same rule runs in QA.
- The first beat is the hook. It alone has `hookEnd: true`, and it has its hook line as `voice`.
- Refused in a Short: a size or rate that is not `shorts.size` and `shorts.fps` (1080x1920 at 30 fps), and `story.thresholds` in the list.
- `synthetic` works on a Short beat as on the long cut. A Short read by the owner's clone marks every cloned beat, and the owner ticks the synthetic box when the Short is uploaded (see [clone-the-voice.md](../how-to/clone-the-voice.md#a-short)).
- Warnings: the long cut's stamp moved since the Short was planned (check every `from`).

### Portrait frames

In a portrait list (taller than wide, a Short or not) every footage beat fills the 9:16 frame from its real recording with `frame`. A footage beat without one is an error, since its 16:9 picture would show with bars. `frame` on a landscape list is an error too. Rects are in recording pixels, like `screens.crop`; the focus step subtracts a screen crop itself. Four modes:

```json
{ "frame": { "mode": "follow", "zoom": 1.2 }, "fx": { "target": "TIMER" } }
{ "frame": { "mode": "crop", "crop": [1312, 0, 1216, 2160] } }
{ "frame": { "mode": "fit", "crop": [0, 0, 3840, 2160] } }
{ "frame": { "mode": "stack", "top": { "crop": [0, 0, 1024, 908] }, "bottom": { "src": "B", "in": 30, "from": { "beat": 5, "label": "Log" }, "follow": { "target": "passed" } } } }
```

- `follow`: the window follows a target word through the beat, holding still while it stays near the middle. The target is `fx.target` or the first `verify` text. `zoom` (1 to 3) narrows the window by hand.
- `crop`: one fixed window. Its aspect must be the view's within 1% (0.5625:1 on a full 1080x1920 frame), its width and height even.
- `fit`: a window wider than the frame (any aspect wider than 9:16, width and height even), shown at the full frame width and centred, with the stage above and below it. Use it to zoom out past what 9:16 can hold (a whole arena): the type column sits on the top band and the captions on the bottom one. The band is cut from the beat's vertical render and drawn over the Short's own backdrop.
- `stack`: two panels, one above the other with a thin rule between, split at `shorts.look.stack.split`. The top panel is the beat itself (its own `src`, `in`, `dur`, `from`, `fx` and sound): the result. `bottom` brings its own `src`, `in` and, in a Short, `from`, and plays muted: the process. Each panel takes `crop` or `follow`; a bottom `follow` names its own `target`. Each panel stays inside its long beat's span unless it carries its own `reach`. `apart: "<why>"` says the panels show different moments on purpose.
- `label` on a stack panel (`frame.top.label`, `frame.bottom.label`): `{ "text": "REAL MIAMI", "pos": "top-left" }`. The Short scene draws it, so it names the panel in the video's own look. See [make-shorts.md](../how-to/make-shorts.md#name-the-stack-panels).
- `frame` replaces `fx.zoom`, `fx.stage` and `fx.drift`, which a portrait beat refuses.

`emphasis` (per beat) is one word of the beat's `voice` line. Its caption chunk draws that word in the accent colour. A word that is not in the line is refused.

A portrait list also refuses meme beats, any motion shot other than a `Card` or `Lines`, and a portrait `Card` or `Lines` with a heading, more than 3 words over all its lines, or one of the 06 devices (a dot leader `value`, an F row, the owner's mark).

The story check (`yt cut story`) uses `shorts.story.thresholds` from config: the artifact on screen by 2 s, at least one peak, no end card, the last beat shows the artifact (`ends-on-artifact`), the whole cut runs 15 to 40 s (`length`), and no goal beat is needed.
