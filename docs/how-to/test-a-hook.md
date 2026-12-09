# Test a hook

The hook is the one sentence a stranger hears in the first 20 seconds. Episode 1 carried one untested method question through ten edit versions, so now the hook is tested on its own, against outlier data and across angle families, before any edit work. After recording it's checked again against what really happened.

Run `/yt:hook` in the video folder. The command is in `commands/hook.md`; the tools are in `tools/hook/` and `tools/outliers/`.

## Before recording

1. The agent runs `yt outliers search` for the pitch's search and a few related ones (see [find-outlier-videos.md](find-outlier-videos.md)), then tags the top titles by angle family.
2. It writes `hook/candidates.json`: at least one candidate per family of the channel's angle table (`yt hook families`; Agent Devlog has mystery, result-show, how-to, warning, personal-stake) or a reason for skipping one. A channel with an empty table, such as story, has no families: its candidates carry no `family` and none is asked for. Each candidate has the sentence, the facts it rests on with a ref for each, 2 or 3 titles and a first-20-seconds draft.
3. `yt hook score` checks it and writes `hook/candidates.md` and `hook/bakeoff-brief.md`. `hook/candidates.json` carries `rulesApplied`, the Hook rule ids (from the Hook section of `skills/story-principles/creator-rules.md`) the candidates were written against. Without it the command stops, prints the Hook section and says to run `/yt:hook`; an id from another stage is refused. The bakeoff brief holds the Hook section word for word. It stops and writes nothing when a fact points at nothing, a family is missing, or a sentence or title breaks the outward text rules.
4. The bakeoff judges the sentences in a round of their own and writes `hook/bakeoff.md`.
5. You pick. `yt hook pick <id> --words "<your words>"` records it in `hook/pick.json`; `yt hook pick --clear` undoes it. Every pick and clear, with your words, also stays in `hook/picks.jsonl`, so a changed mind never loses the earlier call.

How the list is ordered: each family has a lift from outlier data and a check of three signals (clicks, talk, attention), in `config/defaults.json` under `hook`. A family that wins all three is "lead", one that wins only clicks is "title only", a mix is "maybe". A method question is "context" and goes last. A sentence that opens with AI as the headline drops one level. The numbers come from one rater on about 300 videos and are provisional: they only order the list, and the bakeoff judges the sentences. A video can override them in `video.json` under `hook`.

When the search was tagged, each candidate also shows how its family did in this video's own search (how many tagged titles, median score).

## After recording

Once `/yt:moments` has written `moments/moments.json`, run `/yt:hook check`. The agent points each planned fact (a promise about what would be filmed) at the moment that shows it, where one does. `yt hook check` drops every candidate with a planned fact that never became a moment, or a ref that points at nothing, and writes `hook/check.md`. Facts that point at the pitch's evidence or an outlier row are records that already exist, so they stay. If your pick was dropped it exits 1 and lists the facts that did not hold. `hook/check.md` shows moment ids, never moment text, because `moments/` quotes transcripts and is not committed.

The thumbnail and the title come before the hook (owner, 2026-12-09), so they are usually picked by now: see [write-packaging-candidates.md](write-packaging-candidates.md). If they are not, they are the next step.
