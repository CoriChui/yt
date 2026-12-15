# Draft the voice before recording

There are two ways to make the voice. `voice.mode` in `video.json` says which: `lines` (or nothing) is a script the owner picks from, `free` is talk over the finished picture.

First the video needs a voice style, the owner's pick (`pick-a-voice-style.md`). Without one, `yt voice bank` and `yt voice sheet` refuse a new video and list the styles.

## Both modes: the facts

`voice-facts.json` in the video folder says what may be said, per beat label:

```json
{ "the jump fails": [
  { "id": "f1", "text": "the hero fell through the floor", "source": "scratchpad 14:02" },
  { "id": "f2", "text": "it's broken anyway", "source": "capture/prompts.jsonl", "kind": "owner" } ] }
```

`kind: owner` is the owner's own message, word for word. `yt voice sheet` writes `<output>/audio/voice-sheet.md` and names the beats with no facts. Beat labels must be unique, and no beat may be labelled `mustSay` or `silent`.

### Must-say lines

A line or a point the owner approved, which the voice has to say, goes under the top-level key `mustSay`. It is not a fact: the writer treats facts as things it may say, and it dropped approved lines that were only facts.

```json
{ "mustSay": [
  { "beat": "Question card", "say": "Nobody touches the controls, I built the bot.", "exact": true, "source": "D25" },
  { "beat": "Owner catch", "say": "the turns were uneven, so the owner asked for the same number on both sides", "source": "D18" } ] }
```

- `beat`: the label of the beat it is said on. `say`: the line, or the point. `source`: where the owner approved it, such as a decision id. All three are needed.
- `exact: true`: the words go in as written. They are compared without case, punctuation or apostrophes, so a fixed comma doesn't count as a change. Without `exact` (or with `false`) only the point has to come across, in any words, and a yes-or-no model call checks it.
- `yt voice live` tells the writer of the moment that holds the beat that it must say it, tells the rewrite and every fix to keep it, and checks it after every pass (the live pass, the rewrite, the fact check, the viewer's fixes, the fact check again, the trim). A pass that lost it gets one call that puts it back. A line still missing at the end is listed as MISSING in the report, and the run exits 1 after writing the draft and the report.
- A beat that already has a line (the cut's, or a pick) can't take one: the run checks that line says it. A beat in no moment (its own sound, a line runs over it, not in the cut) is missing from the start. `yt voice lint` and `yt voice sheet` warn about a must-say line for a beat the cut doesn't have. `yt voice factcheck --fix` tells its fixes to keep them too.

### Silent beats

A beat that gets no words on purpose (a pause after a knockout, a montage, a tail) goes under the top-level key `silent`, with where it was decided:

```json
{ "silent": [
  { "beat": "R1 knockout", "source": "D34" },
  { "beat": "S09-10 the 50-tile grid of tiny yous", "source": "scenario S09" } ] }
```

- `yt voice live` ends the moment before a silent beat and starts a new one after it. The beat gets no call and no words, it is never in a `span`, and its seconds don't count toward any word cap. `--plan` prints it as `silent (D34), 3.0 s, no words`. The draft gets an empty entry for it, which the pick page shows as "Left silent on purpose (D34)".
- The draft can say it too: a beat with no version, no pick and no comment, that no version's `span` runs over, is silent on purpose. `yt voice live` honours it with no `silent` list. To give that beat words again, delete its entry.
- It is not `ownSound`: the audio doesn't change. A beat with its own sound or under a line in the cut stays as it was.
- A must-say line on a silent beat is an error: `yt voice live` refuses the facts file, `--plan` included. The run also stops before any call when a beat in the `silent` list has a line (the cut's or a pick), when a line in the cut runs on over it, or when it still has versions. `--replace live` takes its old live versions off; other versions you remove by hand.
- A short stretch between silent beats: a moment under 3 s next to a silent beat joins the moment before it when that one runs straight into it and the beats fit (9 at most). Otherwise `--plan`, the run and the report call it short. Then lengthen the shot, or make a neighbour silent too.
- `yt voice lint` needs no line for it and warns when a version gives it words (`silent-line`) or a span runs over it (`span-silent`). `yt voice picks` reports a pick on one or a span over one. `yt voice sheet` writes "Silent on purpose" and leaves it out of "no facts". The flow's draft and lines stages need no facts, no draft entry and no pick for it.

## Free mode

The sheet is a talking sheet: what is on screen and up to three prompts per beat, the owner's own messages first, then the other facts on one line. Nothing on it is a line to read. Then record with `yt voice free record` (`talk-over-the-picture.md`).

## Lines mode

There are two methods. The live method is the default. The bank method is an option: the owner asks for it, or the style has no passages to write from.

1. `/yt:script` (or the storyboard's own hint, "N beats have no voice draft") sends the `yt:script-writer` agent.
2. The agent runs `yt voice live` (below). That writes the draft, checks the facts, has a cold reader go through the talk and fixes the wording. For the bank method it reads the style, the passages and the phrase bank instead (see "The bank method" below).
3. The fair test (below) scores the talk. It never gates.
4. The owner picks, in the chat with their words or on a page: `yt voice pick` prints a link to this Mac. Per beat it shows the frame, the line the cut has now, every version with lint's warnings (scripted words marked, the writer's `note` and its own suggestion shown), the facts behind them and how many words fit. A live line over several beats says "covers 3 beats: ..." and the beats it covers show as silent. A click picks, the line can be edited there, and the owner's words are optional. Each answer is saved at once as `picked`, `words` and `edited` in `voice-draft.json`, nothing else is written, and `cut.json` is not touched. "Now" keeps the cut's line. "None" takes no version and leaves a comment: the writer then rephrases it, or, with "keep my words" ticked, fixes only the grammar and syntax. Copy picks gives every pick with its full text. A line with an open `[...]` can't be picked, and a pick made on an older version of the draft is refused until the page is reloaded. Picking a live line over several beats is refused while one of those beats has a pick of its own.
5. The passes over the whole script and the read aloud: `hold-the-script-together.md`.
6. A fresh editor puts the picked lines in `cut.json`. `yt voice picks` prints them as the cut needs them: the label, the line as picked or edited, and `voiceSpan` on a live line that covers more beats (the number of beats after its own). The beats it runs over keep no voice line. Then `yt voice approve`, `yt voice claims`, and the recording: the booth (`record-the-voice.md`) or the clone (`clone-the-voice.md`).

### Night picks

An overnight build picks lines on its own (owner, 2026-12-13: "make overnight include voice music and sound, I want the completed ready to publish video"). After the judge scores the draft, the night runs `yt voice night-pick <beat> <version> --night <night folder> --words "<the owner's words>" --score N` for each beat the owner hasn't picked. It is stored as `night` on the beat in `voice-draft.json`, never as `picked`. It works only while that night runs (its folder has `state.json` and is not finished), and it refuses a beat the owner picked, the owner's own line, a silent beat, an open `[...]` and a span over a picked beat. `yt voice picks --night` adds those lines, each with `night: true`. Any answer of the owner's on `yt voice pick` replaces the night's. With `flow` on, a final build counts a night pick as a source and says how many there are, and the flow still lists those beats as open for the owner.

## Funny observations of the picture

For Agent Devlog, read `channels/agent-devlog/voice.md`: the owner's 2026-12-13 rule asks for simple everyday English, more phrasal verbs and funny observations of what is on screen. A joke can come from the picture as well as a real failure. Keep it true. Explain the workings only when the viewer needs them to follow the picture. Never invent the owner's feelings.

The 13 outlier videos (about 46,000 caption words) suggest about 2.4 on-screen lines, 1.9 reaction words, at most 0.56 technical words and about 1.2 phrasal verbs per 100 words. Sentences average about 10 words, half 8 or fewer. The first draft had 0.7 on-screen lines, no reactions and 0.93 technical words per 100. These are style hints, not retention results.

Run `yt voice lint` on the draft or guide lines. It prints on-screen line, reaction word and technical word counts and rates per 100 words over the picked or suggested track, using the owner's edited text where picked. Alternatives are not added together. Each sentence, or an unpunctuated line, counts once at most as an on-screen line when it has a pointing cue ("look", "here") or present action ("they're running"). Reaction and technical words use the word lists in `tools/voice/lib/picture.mjs`, adapted from the outlier measuring script. They can misread context, and they cannot tell whether a line matches the picture or is funny.

The style's optional `picture` block in `style.json` sets `onScreen`, `reaction` and `technical` targets per 100 words. Without it the counts still print, but no rate warning is added. At 100 words or more, under half the on-screen or reaction target, or over 1.5 times the technical target, warns when the difference is at least one count. `minWords`, `low` and `high` can change those thresholds. Short drafts still print their counts. Warnings never block or rewrite a pick.

The script judge scores VS57 in the Our data group of `yt rules checklist script --format build`. Give a true, funny observation tied to the current picture more credit than a dry explanation. Check the line against the picture and facts; adding "look" or "wow" to meet a rate earns no credit.

`yt voice lint` also warns with `direct-speech` when a voice line quotes words in quote marks or after a reporting verb and a colon. For Agent Devlog, report what a model, a card or the rules sheet said in your own words, under the owner's 2026-12-13 rule in `channels/agent-devlog/voice.md`. Cards on screen keep the real words. An aside such as "Quick thing about the dogs round:" is fine. The warning checks draft versions, owner edits and guide lines without changing them.

## The live method

The writer talks over the cut as if it watched it live, one stretch at a time, and a second pass roughens the whole talk the way off-the-cuff speech runs. Every call goes to the owner's runtime login through `tools/voice/lib/model-call.mjs`, with no tools, no settings and no API key. `yt voice live [--style <id>] [--model <id>] [--effort <e>] [--about "<one line>"] [--replace <id> | live] [--restyle | --redo [--beats <labels or numbers>]] [--plan]`.

The steps:

1. Moments. The cut is walked in order and grouped into moments of about 10 seconds. A new moment starts once the current one reaches 10 seconds, or 9 beats. A beat that plays its own sound, is covered by a line that runs on, or already has a line (the cut's, or a pick in the draft) ends a moment and is left alone. So does a silent beat (above), which gets no words. Each moment gets all the facts of its beats and the beats' screen notes. `--plan` prints the moments and the version ids they would take, and calls nothing.
2. The live pass. One call per moment, in order. The writer sees the style's rules, the owner's spoken sample, about 5 passages of the style that are not held out (the held-out ones are only for the judge), the facts from the earlier moments ("don't tell these again as new"), what it said so far, this moment's facts and its must-say lines (above). It writes about seconds times the style's words a second, never more than the piece's word cap (step 7). The prompt holds these rules: only listed facts; a time, count or name said plainly, a guess only about why an AI did something; no talk about the camera or the edit, and no describing the editing ("we're slowing it down", "slow motion", "here we go": a slowed shot may be on screen, but the voice talks about the game); "I" only for the owner's own acts; each AI named and called "it", never the same name twice in one sentence; each thing called by the name the facts use, and the facts' plain name where a quote calls it something else ("sentry gun", not the reply's "Laser tower"); no game codes ("you have no heavy tanks", not "you have no HTNK"); numbers said the way people talk, a score at most once a minute, no counts above five as numbers, never a game-clock time; nothing about the owner beyond the facts; fillers like "like", "I mean", "kind of", never um or uh; every fight kept its own.
3. The rewrite. One call over the whole talk, same pieces and labels, about the same length, as an off-the-cuff transcript: a few sentences that change direction, one or two thoughts said twice, uneven lengths, never a fake mistake. It gets a count range for each small word (and, so, but, just, like, really, okay, kind of, you know, and the rest of the list in `tools/voice/lib/live.mjs`), from the style's real passages that are not held out, 0.6 to 1.4 times the rate for the talk's length, the must-say lines to keep and each piece's word cap. A reply that loses a label is dropped and the first pass stays.
4. The fact check and fix loop. The same logic as `yt voice factcheck --fix`, at most 3 fix rounds. A line over several beats is held to the facts of all of them, and a must-say line backs itself. The check also flags a score said twice in a minute, a count above five said as a number, and an event told twice as new. The lint's findings go through the same fixes: the number lint, um and uh, `name-repeat`, `edit-talk`, `game-code`, and another name for a thing in `voice.terms` (see "What lint looks for").
5. The cold reader. One call. A first-time viewer reads the whole talk in order, each line with its screen note, with the full match log of facts, and lists issues: confusing, repeat, contradiction, jump, dull, dense, odd, order, merged, swapped, result, and names (one thing called two ways in different lines, a "sentry gun" here and a "laser tower" there, listed on the line whose name is not the log's, with the log's name to use and the other name).
6. The fix pass. One call per flagged piece, with its facts, screen notes and must-say lines, for every kind except jump and dull. A names issue is fixed to the name the facts use, and checked after the fact check again: when both names are still in the talk, each piece that says the other name gets one more fix, and a pair still in after that is listed under Names in the report. Fixes say each AI once in a sentence and "it" after. Then the fact check again. Jump and dull are story questions. They are never fixed. They go into the report and into the line's `note` for the owner.
7. The word cap, last. A piece's cap is its seconds times the style's `wpm.max` (the room `too-fast` uses), plus 10%. A piece over it gets a trim call that keeps the facts that matter and its must-say lines, at most twice. A piece still over is listed in the report. A piece whose exact must-say words alone are over the cap is never sent to the trim: the report says "must-say line longer than its piece: N words, cap M, lengthen the shot or shorten the line". A trim is not fact checked again; the must-say lines are. The lint runs once more after the trim, and its findings (a big number that lost its "about", a game code) get a fix loop of at most two rounds; a fix that runs a piece over its cap is not taken, and what is left stays listed.
8. The draft. One version per moment on the moment's first beat, with `span`: the labels of the beats the line covers, the first one its own. `bank` and `template` are `live`. The version takes the first free id of the beat (`4a`, `4b`, `4c`). The other beats in the span get an empty entry, and so does each silent beat. An empty entry that only a replaced span ran over, and that nothing covers now, is dropped, so it is never read later as silent on purpose. Bank versions already there stay (a beat holds 3 at most). A beat that is full blocks the run before any call, and `--replace <id>` names the version to replace, or `--replace live` replaces the live version of each moment. A beat with a pick is never touched.

Every model reply for a piece is checked for meta text: a bracketed note ("[Note, not for voice-over: ...]"), a "(Note ...)", a word count, talk about the piece or the voice-over. Such a reply is thrown out, the text before it stays, and the report lists it under "Model replies thrown out". The live pass has no text before it, so there the note is cut out and the words are kept.

It writes `voice-draft.live.md` (moments with their caps, the must-say lines and what became of each, the trims and the pieces still over, the lint left, rewrite targets, fact check, the viewer's issues, the story questions) and `voice-draft.live-talk.txt` (the talk, for the fair test: `yt voice judge pack --ours voice-draft.live-talk.txt`). It exits 0 whatever else is left: a warning, not a gate. The one exception is a must-say line still missing at the end: it exits 1 after writing both files.

`--about` is one line about the video, such as who plays what. Without it the writer gets the video's title. A line of real context there helps the cold reader too.

### Restyle and redo

Lines in lines mode always come from the style, made by `yt voice live`. Nobody writes a version by hand (owner, 2026-12-14: "update yt to always generate lines from the style programmatically enforce it"). Every version it writes carries `method: "live"` and `style: <the style id>`.

- `yt voice live --restyle` takes every beat whose line is not live in the video's style and rewrites the line it has now (the pick, else the cut's line) in the style. It skips the live pass and runs the rewrite, fact check, cold reader and trim over those lines. The new version goes next to the pick with `restyle: true` and keeps the pick's span.
- `yt voice live --redo` writes those beats fresh from their facts instead, with the live pass. Use it for a beat that has no line to restyle.
- `--beats <labels or numbers>` limits either one to the beats named. `--plan` shows the beats and calls nothing.

Picks, `words` and edits stay. The owner's own words (an edited pick, their exact line, a version of theirs) are never sent for a rewrite. When a beat would hold more than 3 versions, the unpicked ones out of style go first, then the oldest, into `voice-draft.archive-redo-<date>.json` next to the draft, unchanged. A review or fix brief for the voice uses these two flags.

## The span of a line

A version can have `span`: the labels of the beats a live line covers. Everything that reads a draft knows it.

- `yt voice lint` times the line against the total length of the span and knows the facts of every beat in it. A live version has no phrase-bank key, so there is no `unknown-bank`, and a draft of live lines only gets no `bank-not-read`.
- `yt voice factcheck` checks the line against the facts of every beat in its span.
- `yt voice pick` shows "covers 3 beats: ..." and, once the line is picked, marks the other beats as covered. They stay silent. The flow does not ask for lines on them.
- The cut gets a `voiceSpan` on the first beat (`yt voice picks`).

## The bank method: monologue first

The option. The writer reads the style, the passages and the whole phrase bank, writes two monologues, cuts them onto the beats and writes 2 or 3 versions a beat. Then the spoken pass (below), `yt voice lint` and the fact check.

Lines written one beat at a time from phrase templates read as written text however plain the words are, and a brief that says "make it conversational" did not change that. So the process does: the writer reads real stretches of talk, writes the whole talk as one continuous monologue the way the owner would tell a friend, and only then cuts it onto the beats.

- The passage bank is real talk, 20 to 60 seconds a stretch, each with its video, time and situation (setup, build, failure, turn, comeback, verdict, ending), plus the owner's own spoken sample. It lives outside the repo at `<outputBase>/voice-styles/<id>/passages.json` (`schema/voice-passages.schema.json`), because its quotes name vendors. `yt voice bank --passages` prints the writer's set and the counts per situation; `--situation failure` one situation. A third is held out and never printed: that is the judge's set.
- The writer imitates how the passages flow: where a sentence breaks off and turns, a reaction, an aside, talking to the viewer, a sentence that leans on the one before. Facts only from `voice-facts.json`. Then it cuts each monologue onto the beats in order, keeping the joins, so a line may lean on the one before it. A second monologue gives the second version of each beat.
- `bank: "monologue"` marks such a version. Lint adds `copied-passage` for 8 words in a row lifted from any passage.
- `yt voice measure passages <caps> --n 50 --owner channels/<channel>/voice.md --out <outputBase>/voice-styles/<id>/passages.json` makes the bank from caption files, by script: windows of continuous talk (a pause of 3 s or less), spread over the channels and the situations, tagged by where they sit in the video and by their words (a heuristic: read a few before trusting a tag). `yt voice style check` reads the file.

## The fact check

A footage beat can supply facts from its picture. Run `yt voice facts picture` before drafting, or `yt voice facts picture --beats 3,5` for selected beat numbers. It saves start, middle and end frames, a frame sheet and `kind: "picture"` facts under each beat's exact label in `voice-facts.json`. The live writer gets those descriptions alongside the log facts. See [Add picture facts](picture-facts.md).

Every check of a piece with picture facts inspects its frames again, including a live line over several beats and checks after a fix. A missing frame stops the check. Descriptions alone cannot prove a claim, and three samples do not prove events between them.

A script can't tell whether a line is true. `yt voice factcheck [voice-draft.json] [--fix]` holds every version of every beat against that beat's facts in `voice-facts.json`. `yt voice live` runs the same check on its own lines.

- One model call lists the claims the facts don't support: an event, a number, a name, an order, a cause, a comparison, anything about the narrator. A reaction or an opinion about what is on screen is fine. A guess about why an AI did something is fine only when it is said as a guess. A fact of `kind: owner` backs what the narrator says about themselves.
- The number lint, um and uh, `name-repeat`, `edit-talk`, `game-code` and the video's `voice.terms` (see "What lint looks for") run in the same pass. `--fix` fixes them like the model's problems.
- The call follows `models.factcheck` (`tools/voice/lib/model-call.mjs`). Codex receives image attachments. The default backend uses its image reader in a temporary folder for frame evidence; text-only checks have no tools. No API key. `--model <id>` changes the default backend's model.
- It writes `voice-draft.factcheck.md` next to the draft and prints a short summary. It exits 0 whatever is left: it is a warning, not a gate.
- With `--fix`, each flagged version the owner hasn't picked is rewritten by one more call: the same loose style and about the same length, saying only what the facts support or cutting it, big numbers rounded with "about" or "like" or dropped, no new claims. The old text goes into that version's `note` ("Fact check <date>: was ..."), and the draft is checked again, at most 3 rounds.
- It never touches a picked line, any version of a beat with a pick, or a version that is the owner's own draft. Problems on those are in the report for the lead to tell the owner.
- The owner's own lines and a fix can still be wrong. Read the report, and read every line against its facts.

## The fair test

A script can count small words, but it can't tell whether the talk sounds said. A blind judge can, if the test is fair. An earlier packet put many stretches about one subject together, and the judge spotted the cluster, so every result meant nothing. The packets now follow these rules.

- A packet has all of the style's held-out real passages and at most 2 stretches of ours, all from one source. A source is the draft's picked-or-suggested track, a version letter (`--versions`), or a text file of lines (`--ours file`, one `[label] text` a line). About 10 of ours are judged per source (`--n`), so there are about 5 packets per source.
- Every stretch, ours and real, is a random cut of the same length (`--words`, 60 by default). Ours are spread over the whole talk and never overlap. A real passage gets a new random cut in each packet. So no start or end says anything.
- One normalizer for both sides: lower case, no punctuation, `[brackets]` dropped, digits and `$` amounts and clock times as words, "chat gpt" as "chatgpt", um and uh removed.
- A calibration set is optional: scripted voice-overs read aloud, at `<outputBase>/voice-styles/<id>/calibration.json` (`yt voice style check` warns when it is missing; `make-a-voice-style.md` says how to make it), or `--calibration file`. Up to 8 of them go in every packet and are scored as their own group, so the owner can see what the judge does with text that really was written.
- The packets are `voice/judge/packet-P01.md`, `packet-P02.md`, and so on. The key is in `<output>/audio/voice-judge-key.json`, away from them.
- A fresh `yt:spoken-judge` gets one packet, the path to write `voice/judge/answer-P01.json` and a model name. The question is only "real video or model-written?", for each stretch, any share, pick even if close. It is given no signs to look for. A second judge model writes `answer-P01-<model>.json`.
- `yt voice judge score` prints the share judged real per group (ours per source, real, calibration) and per judge model, and lists each stretch of ours that was judged model-written, with its beats and the judge's reason. It writes `voice/judge/result.json`.
- It is a score, not a gate. The draft goes on to the owner whatever the score, with the score in the report. Rewrite the listed stretches only when the owner asks. A judge's answer is a reading, not a proof. Read the real group first: a judge that calls many real passages model-written is not telling you much, and the calibration group should come out lower than the real one.
- Another `yt voice judge pack` after a score is the next round: a different mix of cuts, and the old packets and answers are cleared.

## The spoken pass

Lines written from a bank read as written text: too few of the small words a person says aloud ("kind of", "actually", "I mean"). A rewrite that adds them tends to overdo it, so a script counts them and the writer follows the count.

`yt voice spoken` prints, for the current draft, the style's target count for each marker at this draft's length, the count now, and the beats with no marker. The targets are the style's `lexicon.json` rates per 1,000 words (softeners, talk markers like "I mean" and "you know", and pointing like "this is" and "that's"), counted over the suggested lines, or the picked ones where there is a pick, joined in order. A style with no lexicon gets no check, and the report says so.

After the draft the writer rewrites lines to meet the targets:

- One marker per sentence at most, and only where a person would say it: a turn, a guess, a verdict, a reaction.
- Facts stay as they are. Only the wording of the line changes, and the line still has to follow by ear.
- Never in a line the owner picked and edited, or one that is their own draft with its grammar fixed. `yt voice spoken` lists those as left alone.
- um and uh are never scripted. The creators cut most of them in the edit (two videos checked word for word: about 5 to 7 uh and 1 um per 1,000 words).

Then `yt voice lint` until no `spoken-` warning is left. A draft under 100 words gets no rate warning, only the one-sentence rule. The thresholds are the style's `spoken` block in `style.json` (`groups`, `low`, `high`, `single`, `minWords`), all optional: under half of a group's rate warns, over 1.5 times warns, and so does one marker over 2 times its own rate.

## Clear at once

Every line has to be clear to someone who has never seen the project (rule VS58, owner, 2026-12-15). Lint can only catch words you list in `voice.projectWords`, so list the ones you notice. The cold reader marks anything else as `unclear` (shorthand, a name used before it is set up, two numbers in one breath) and the fix pass rewrites it. Lint also warns `unintroduced-name` when a line says a name (a capitalised word that does not open a sentence) that no earlier line and not the beat's own picture, notes or facts holds. The live run fixes those too. Names in `voice.terms` never count. A thing that is not a capitalised name is not checked by a tool: read for it.

## What lint looks for

- `copied-words`, `copied-sentence`: 8 words in a row, or a whole sentence of two words or more, from one bank quote, also when commas set it off.
- `unknown-bank`, `bank-not-read`, `bank-missing`: a key that isn't there, a part whose code wasn't handed back, no bank on this Mac.
- `no-fact`, `unknown-fact`: nothing backs the line, or the fact is not this beat's.
- `too-fast`: over the style's `wpm.max` words a minute of the beat (a run-on line has the time of all its beats). A video drafted before styles keeps the old 2.3 words a second.
- `opener`: "look", "okay" or "well" opens more than two sentences in ten beats, in the picked lines or in one version letter.
- `repeat-opener`: "but", "so" or "also" opens lines close to each other.
- `scripted`: a word the channel's `speech.scripted` lists. No list, no warning.
- `term`, `not-shown`: another name for a thing in `voice.terms`, or a thing the beat's picture doesn't name.
- `unintroduced-name`: a name a line says before an earlier line or the beat's picture and facts set it up (`tools/voice/lib/clarity.mjs`). A warning, once per name.
- `project-word`: a word from the video's `voice.projectWords` (a name only this project uses, like "showdown"). A first-time viewer hasn't heard it. Each entry is a word or `{ "word": "showdown", "plain": "final round" }`, and the warning says the plain name when there is one. A build warns on such a line in the cut and a final build stops (`voiceClarityGate`).
- `time-word`, `stock`, `em-dash`, and `placeholder` on a picked line.
- `copied-passage`: 8 words in a row from a passage of the style's bank, with its id.
- `spoken-low`, `spoken-high`, `spoken-marker`: a spoken group well under or over the style's rate over the whole draft, or one marker over twice its rate (the spoken pass, above). `spoken-crowded`: two markers in one sentence of a line. `filler`: um or uh in any line.
- The number lint, on every line (`tools/voice/lib/numberlint.mjs`): `big-number` (an exact number of 100 or more, in digits or in words with hundred, thousand or million, not hedged by about, like, around, almost, nearly, over, under or roughly; a year after "in" or "since" is fine), `clock-time` (a game-clock time like 3:45), `dollars` ("$" and digits, and the channel keeps money out), `sorry` ("sorry" used as a fake self-correction). Warnings, never errors.
- `name-repeat`: the same name twice in one sentence where the second could be "it" or "its" ("ChatGPT sends ChatGPT's infantry"). A name is a capitalised word other than "I". It is not flagged when another name stands before it in the sentence ("it" would be unclear) or a counting word stands before it ("two Rhinos"). `tools/voice/lib/wordlint.mjs`.
- `edit-talk`: the voice talking about the edit: slowing it down, slow motion, speeding it up, fast forward, rewind, we cut to, cutting to, in the edit, zoom in, freeze frame, here we go, "this footage is". The list is `EDIT_TALK` in `tools/voice/lib/wordlint.mjs`. A slowed shot may be on screen; the voice says what happens.
- `game-code`: an all-caps token of 3 to 6 letters that is not a word or a name, the internal ids of a game or the bot ("you have no HTNK"). A viewer can't read them; say the plain name ("you have no heavy tanks"). AI, RTS, API and a few other known short words pass, so do words in the system word list, the names in `voice.terms`, and any all-caps word the facts use outside quotes and parentheses. Where the facts put a code in parentheses next to its name ("a sentry gun (NALASR)"), the finding names it. `tools/voice/lib/wordlint.mjs`.
- `beat-gone`, `beat-missing`: the cut changed since the draft.
- `beat-gone` also names a beat in a live line's span that the cut doesn't have.
- `silent-line`, `span-silent`: a version gives words to a beat in the facts' `silent` list, or its span runs over one. A silent beat is never `beat-missing`.
- `old-pick-id`: a version has the id of the line picked for another beat.
- The shape of the whole talk (`tools/voice/lib/talk-shape.mjs`, thresholds in `story.thresholds`): `caption-like` (over half the lines are one short sentence on one beat, none running over a span), `thin-talk` (under 90 words a minute over the beats the draft speaks for, or a silent run over 30 s) and `repeat-line` (a line says again what an earlier one said, numbers aside). Warnings only, and quiet under six lines.
- By ear (`tools/core/lib/by-ear.mjs`, heuristics for plain English): `fragments` (more than `story.thresholds.fragmentPctMax`, 25%, of the sentences in a stretch of 10 beats have no verb: "Double.", "Day one."; never on one line, and never on the owner's own lines, owner 2026-12-15, C375), `gapped-clause` ("and she, a drill"), `gag-list` (`gagSubjectsMin`, 3, comma-joined clauses with different subjects in one sentence), `bare-possessive` ("Hers waves" with no "her X" before it).

`yt voice lint voice/lines.json` reads a guide lines file (`{ lines: [{ n, slug, text, slotStart, slotEnd }] }`, the guide voice's input) as one track: the by-ear checks, `fragments` over the whole track, and `squeeze` on a line over a picked style's `wpm.max`, else `audio.maxWpm` (180), words a minute of its slot.

It can't hear whether a line is true or funny. Read every line against its facts.

## The bank

Real lines said in other people's videos, with the situation each was said in. It's not in this repo, because the quotes name vendors: it is the voice style's, at `<outputBase>/voice-styles/<id>/bank.json` (the `agent-devlog` style keeps the old `<outputBase>/channels/agent-devlog/voice/bank.json`), or where `voice.bank` in `video.json` points. `yt voice bank` lists the situations, a style's empty ones with 0, and `--situation <name>` prints one. The moves and word counts are the style's (`yt voice style show`). A style with no bank has no writer; `make-a-voice-style.md` makes one.

## Style is held when a line goes in

`yt voice clone apply` checks the beats it is about to read against the video's voice style, before it sends anything. A beat whose line is not in style is refused (exit 1) with its label, why, and the fix, `yt voice live --restyle --beats <labels>`. The owner's own words pass, and beats you leave out with `--beats` are not checked. If the owner says to read an off-style line anyway, run it with `--allow-off-style --why "<their words>"`; the why is written to the timings log. A draft `yt build` also opens with one line giving the count of lines not in style, for example "yt build: 94 voice lines not in style (yt voice live --restyle --beats ...)". In a draft it is a warning, and a final build still stops on it.

## Eight versions, monologues and verdicts

`yt voice auto` writes 8 versions per beat (`--versions N`), each as a stretch monologue cut onto its beats, and the panel picks (`docs/how-to/pick-lines-automatically.md`). `yt voice live --take k/n --monologue` is the one scratch run it uses. The writer gets the frames of the moment, a word cap from the room, and the owner's gold and reject lines from `yt voice verdict`. The fact check keeps the meaning, not the exact wording. Silent beats are skipped.
