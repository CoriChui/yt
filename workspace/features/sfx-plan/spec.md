# Spec: effects only on story moments, about four a minute

Status: approved by the owner on 2026-11-14 ("Approve", which covers the AGENTS.md text in goal 8 word for word). Reviewed by the yt session: schema fields on this branch, AGENTS.md text verbatim here, memes in a combined warning.

## Intent

The owner asked (2026-11-14, nes-rebuild session, plan `nes-rebuild/workspace/features/yt-audio/plan.md`, W8, decision D5)
for a sound plan step and a budget rule in yt. The rules come from nes-rebuild's episode 1:

- On 2026-11-12 the owner said "we overuse sounds and the sound is bad quality", then "maybe because the sounds sharp and high
  pitch". That cut had 433 effects in 5:33 (78 a minute). Half were one 40 ms tick played in typing bursts, and 63% were UI
  clicks. 13 videos with 1M+ views averaged about 4 effects a minute, at most 8 in any minute, with quiet minutes.
- The owner's rules from then on: effects only on story moments (a reveal, a result, a fail, a deliberate transition, a joke),
  never on text or boxes appearing, no typing ticks, about 4 a minute, at most 8 in any minute, 6 or fewer in the first 60 s.
- Episode 1 then got a sound plan: a short list of moments, each with a role (reveal, fail, swish, tap) and a written reason,
  checked by a budget QA rule. Its final plan has 19 effects in 5:54 (3.2 a minute).

yt today has the parts for picking a sound (library, studio, house set) but nothing that decides where a sound goes or how many
there are. Its own rule (AGENTS.md) still says "one per visual event", which is what produced the 78 a minute.

## Goals

1. **The budget (D5).** `audio.sfx.budget` in config, each number with its why:
   - `avgPerMin` 4: cues over the cut's length (a cut under a minute counts as one minute);
   - `maxInAnyMin` 8: in any 60 s window (a window starts on each cue);
   - `maxFirstMin` 6: in the first 60 s of the timeline;
   - `minGapSec` 0.4: two cues closer than this blur into one sound (episode 1's rule);
   - `quietMinutes` 2 and `quietMax` 2: a cut of 3 minutes or more should have at least two whole minutes with 2 cues or
     fewer (a warning, not an error: the owner's "some quiet minutes").
   `yt cut lint` reports going over as a problem (an error), naming the cue that tips it over by timeline time and the rule.
   The quiet-minutes rule is a lint warning. The same counts show in `yt audio sfx check`, one line per minute.
   Meme cues are not counted for the errors: each one already has the owner's own yes through `/yt:memes` and its own limits.
   But a viewer hears the total, so lint warns when library cues and meme cues together pass `maxInAnyMin` in any 60 s.
2. **Story moments only.** A library cue says which moment it marks: `moment`, a short text ("the forge lights"), and
   optionally `role`, one of the house kinds (`audio.sfx.house.kinds`). Lint errors on a library cue with no `moment`. Lint also
   errors on a cue whose file name has a word from `audio.sfx.budget.bannedWords` (typing, keyboard, keystroke, keypress, tick),
   with the owner's rule as the reason. No yt video has sound cues yet, so no existing cut list breaks.
3. **A waiver per cue.** A cue may carry `"qa": { "allow": ["sound-budget"], "why": "..." }`, the same shape as a beat's
   waiver. A waived cue is left out of the counts. `sound-moment` and `sound-banned` are waivable the same way. A waiver with
   no `why`, or one naming an unknown rule, is an error, as for beats.
4. **`yt audio sfx moments [--json]`.** Lists the places that may earn an effect, the way `yt audio music spots` lists music
   spots: each beat with a `peak` tag (reveal, fail, twist, difference, joke, quote), each scene change, and the beat's
   timeline time. It also prints the budget per minute: how many cues the cut has there and how many are left.
5. **`/yt:sfx`, the sound plan step** (`commands/sfx.md`). Like `/yt:music`, it proposes and never picks:
   1. stop if OBS records (`yt rec status`);
   2. read `yt audio sfx moments` and the story brief's "Sound" section, if any;
   3. choose moments within the budget, strongest first (a peak the voice points at beats a scene change), and give each a
      role and a one-line moment;
   4. for each, find 2 to 4 candidate sounds: the house set first (by role), then the library (`yt audio sfx find`), then
      Epidemic Sound through its MCP server, filed with `yt audio sfx add` (an Epidemic sound is used per video, never in the
      house set);
   5. write `<output>/audio/sfx-proposal.json`: `{ "cues": [{ "at", "beat", "moment", "role", "candidates": [{ "id" }] }] }`;
   6. report in under 10 lines, with the one command for the owner: `yt audio sfx studio`.
   It never writes `cut.json` or `sfx-picks.json` and never runs `apply --write`.
6. **The studio shows the proposal.** Each proposed cue is a dashed mark on the effects lane with its moment, and its
   candidates come first in the alternatives row. Use adds it as a cue, carrying `moment` and `role`. Adding a cue by hand
   asks for a one-line moment. The lane shows the budget: cues per minute, and a minute over `maxInAnyMin` in red. `apply
   --write` writes `moment`, `role` and `qa` into `cut.json` with the rest of the cue.
7. **The fields survive every rewrite.** `retime --write` (W1), `tighten`, `fit` and `apply --write` keep `moment`, `role` and
   `qa` on a cue they move.
8. **The editor agent and the channel rules.** AGENTS.md is the owner's rulebook, so the owner approves this exact text. Its
   line in "Look and sound" today:

   > - No music bed under the voice unless the owner asks. The artifact's own sound plays low under the voice. Quiet effect cues are allowed: one per visual event, from the licensed library only (memes: next line), at least 12 dB under the voice, nothing agent-made.

   becomes:

   > - No music bed under the voice unless the owner asks. The artifact's own sound plays low under the voice. Quiet effect cues are allowed on story moments only (a reveal, a result, a fail, a deliberate transition, a joke), never on text or boxes appearing and no typing ticks: about 4 a minute, at most 8 in any minute and 6 in the first minute, each naming its moment, from the licensed library only (memes: next line), at least 12 dB under the voice, nothing agent-made. [yt cut lint]

   Only the effect-cue sentence changes, and the check tag is added. `agents/editor.md` gets the rule: add or move a cue only
   from the owner's note or the sound plan, with its moment, and run lint.

## Owner steps

- Listen to the first proposal in the studio and say whether the four numbers hold. They are the owner's from 2026-11-12, set
  on another channel's videos, not on one of ours yet.
- Star house sounds when there is time. Until the house set has a kind, `/yt:sfx` goes to the library and Epidemic.

## Non-goals

- Making or synthesising a sound (AGENTS.md: nothing agent-made).
- Checking how a sound sounds (sharp, high-pitched). Episode 1 planned a file checker and never built it; picking by ear in the
  studio and the house set do this job. A later workstream if the owner wants it.
- Counting meme cues or the artifact's own sound against the budget.
- Moving episode 1 onto this (plan section 6: episode 1 keeps nes-rebuild's tools until it ships).

## Schema (the yt session owns it)

The cut schema's `sfx` item gets three optional fields: `moment` (string, 1 to 120 characters), `role` (string) and `qa` (the
beat's `qa` shape). `moment` stays optional in the schema, so a meme cue needs none, and lint requires it on a library cue.
`cut-hash.mjs` does not hash sound cues today and this spec does not change that. The yt session agreed (2026-11-14) that this
branch adds the fields, kept optional so old cut lists stay valid and render unchanged; its W2 rebases onto them.

## Settings (`audio.sfx.budget`)

`{ "avgPerMin": 4, "maxInAnyMin": 8, "maxFirstMin": 6, "minGapSec": 0.4, "quietMinutes": 2, "quietMax": 2,
"bannedWords": ["typing", "keyboard", "keystroke", "keypress", "tick"], "why": { ... } }`, the whys from the intent above.

## Tests

- budget: at the limits and one over for each rule; the cue named is the one that tips it over; a cut under a minute; a
  waived cue not counted; meme cues not counted for the errors, and the combined warning at 9 in a minute; the quiet-minutes warning only for cuts of 3 minutes or more.
- episode 1's real plan (19 cues, 5:54) passes, as a fixture of times only.
- moment: a library cue without one is an error, a meme cue without one is fine; a banned word in a file name is an error;
  waivers for each rule, a waiver without `why`, an unknown rule.
- moments: peak beats and scene changes listed with timeline times; the per-minute budget lines.
- the studio: a proposal's cues show with their candidates; Use carries `moment` and `role`; apply writes them.
- retime, tighten, fit and apply keep `moment`, `role` and `qa`.

## Docs

- `docs/how-to/add-sound-cues.md`: the budget, moments, waivers; the "tick when a line lands" example goes.
- `docs/how-to/pick-sound-cues.md`: the proposal in the studio, the budget on the lane.
- `commands/sfx.md`: the new step.

## Size and order

Medium to large. Two merges: (1) the budget, `moment`, `role`, waivers, lint, `check` and `moments`, AGENTS.md and the editor
agent; (2) `/yt:sfx`, the proposal in the studio, and the fields through apply.
