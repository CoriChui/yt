# Spec: two ways to make the voice, a full script or free talk

Status: approved by the owner on 2026-11-30 ("approve the doc, write the build plan"), the voice.md rule change included.

## Intent

The owner, 2026-11-30: "I want two complete options, full scripts draft and free form", "not only for ep2 but for the yt framework", and the final voice "may be me or cloned voice".

Both recording paths exist: `voice.mode` is `lines` or `free` in `video.json`. What's missing is the step before recording. Nothing drafts a script, nothing makes a talking sheet, and the phrase research has no home.

## What changes a settled rule

`channels/agent-devlog/voice.md` says "No script, no template", from the owner on 2026-11-18 about drafts written to a rule list. On 2026-11-30 the owner read scripts built from real spoken lines and picked the one that "searches the bank, makes templates, fills them". This spec takes that as a new rule for `lines` mode only. `free` mode and the story channel keep today's rules. The owner's approval of this spec is the approval of that change.

## Goals

1. **Lines mode gets a draft.** A new agent, `yt:script-writer` (the model and effort the test used, set in its frontmatter), writes it. It never changes `cut.json`.
   - In: the beats with their times and pictures, the facts and the owner's messages for each beat, the owner's spoken sample, the bank.
   - It reads the whole bank first, picks 2 to 4 real lines told in the same situation as each beat, turns them into templates (the shape and the small words stay, the content becomes slots), then fills them with the facts.
   - Out: `voice-draft.json`: per beat 2 or 3 versions, each with its text, the template, the bank entry it came from and the facts it uses. A line that needs something only the owner knows has `[what's needed]` in it.
   - The owner picks or edits. Only then a fresh editor puts the lines in `cut.json`, and today's `yt voice approve` and `yt voice claims` take over.
2. **Free mode gets a talking sheet**: per beat, what is on screen, the facts and 2 or 3 short prompts. No lines to read.
3. **Three commands.**
   - `yt voice bank`: prints the bank in numbered parts that fit one read, each ending in a marker, so a run can prove it read all of it. `--situation <name>` filters.
   - `yt voice sheet`: the facts per beat, with seconds and a word budget. It is the writer's input in lines mode and the talking sheet in free mode.
   - `yt voice lint <draft>`: warnings only, never refuses.
4. **Lint warns on**: a whole sentence or 8 words in a row taken from the bank ("Very strategic." got through the test), a version with no fact listed, over 2.3 words a second, a repeated opener ("look", "okay", "well", more than twice in ten beats), time words, stock phrases, and an em-dash. No word quotas.
5. **It gets called.** Two helper agents were never called in three projects because nothing in the path asked for them. So `yt storyboard` prints "N beats have no voice draft: run /yt:script" in lines mode, and /yt:paper-edit runs it. `yt build` does not block on it.
6. **The research has a home**: the word counts and the moves (self-correction, pointing, flat dry lines, how the game feels) in `channels/agent-devlog/voice/`, with sample sizes. The bank lives outside the repo, at `<outputBase>/channels/<id>/voice/bank.json`, because its quotes name vendors and the repo's commits can't (changed while planning, shown to the owner with the plan). The agent file holds the procedure only.

## Non-goals

Embeddings or a search database (the bank fits in context). A score for drafts. Changing recording, trimming, timing or the clone. Any YouTube captions tool.

## Anti-goals

- A line says something that isn't in the facts. The test writers did this in every version ("so it should be fun").
- A version becomes the voice without the owner's pick.
- A rule list that makes every line sound the same.

## Constraints

The voice can be the owner or the clone; a cloned line stays marked `synthetic`. "I" needs the owner's message behind it. No face, country, employer or money. No new dependencies. Plain words, no em-dashes.

## Approaches

Where it lives:
- A, instructions only: cheapest, but nothing checks the draft, and instructions alone went unused before.
- B, bank, instructions and three small commands: **picked by the owner ("B, and test it on ep2")**.
- C, a full script tool with its own page: more to build, and the owner picks lines well enough in chat or a page.

How the writer uses the research, tested on ten ep2 beats by the same model and effort:
- A short hand-picked sheet (99 phrases): closest to the run-on sample, repeats its openers. 63k tokens.
- The whole bank plus the findings: sharper, about twice the tokens. 125k.
- Findings only, no bank: calm and plain. 64k.
- Templates from the whole bank: the most personality, and the most at risk of copying and invented reasons. 122k. **Picked by the owner.** Goal 4 and the fact list exist because of that risk.

## What the test does and does not show

Earlier rounds compared models and efforts with two blind judges. The same script scored 81.1 in one round and 73.2 in the next, so gaps under about 8 points mean nothing. One model came first among three at high effort in both judges' lists; higher effort showed no gain. The four variants above had one script each. Only the owner's pick separates them.

## Files touched

`agents/script-writer.md` and `skills/script/SKILL.md` (new), `tools/voice/` (three commands and tests), `channels/agent-devlog/voice.md` and `channels/agent-devlog/voice/` (bank and moves), `skills/paper-edit`, `skills/voiceover`, `skills/build`, `agents/editor.md` (lines mode wording), `docs/explanation/channel-voice.md` (why), `docs/how-to/` (one page for both modes), `AGENTS.md` (the agent list).

## Left to the builder

The exact draft schema, how the parts are split, the sheet's layout.

## Done when

Both modes run end to end on a fixture folder: lines mode gives a draft with a template and facts on every version, free mode gives a sheet, lint catches the "Very strategic." case in a test, and the owner has picked lines for ten ep2 beats from a real run.
