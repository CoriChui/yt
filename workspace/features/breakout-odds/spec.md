# Breakout odds: stranger test, package first, rank against our own

## Why

The channel wants to grow toward 1M subscribers. The research of 2026-11-16 (growth playbook, Shorts and Instagram reports in the owner's reports folder) says the same thing three ways: channels like this grow from one breakout video, and the breakouts share an idea a stranger gets in one line, packaging decided before the build, and a repeat of the winning shape right after. Only 1.3% of channels reach 100k. With one long video every 3 to 4 weeks the channel gets about 13 tries a year, so each try has to be a good one.

This feature puts three of those habits into the tools, so they hold on every video instead of depending on memory:

1. A stranger test on every idea, before anything is recorded.
2. Packaging candidates (10 titles, 3 thumbnail ideas) written and checked before recording.
3. Each upload ranked against the channel's own earlier videos, with a breakout flag, a named format, and a year checkpoint.

The other eight ideas from the same research (weekly outlier scan, packaging fix after 48 h, A/B test log, Shorts and Reels checks, Reels caption check, Shorts and Reels measures, title-claim honesty check) are later features with their own specs. Nothing here may block them.

## Goals

- An idea that fails the stranger test cannot get a "go" verdict.
- No video folder reaches the recording step without a checked candidates file, and the final title must come from it.
- After each reading, the owner sees where the video ranks among the channel's own long videos at the same age, whether it is a breakout, and what to do next.

## Non-goals

- No change to how the idea score weights its parts, to the demand or breakout numbers, or to the verdict thresholds in scout/config/idea.yaml.
- No upload, no title change on the platform, no A/B test control. The owner does all of that.
- No Shorts or Reels handling. Shorts are left out of the ranking.
- No dashboard or page. Plain terminal output plus the files below.

## Anti-goals (a failure even if it works)

- A check that invents or fills in a number. A missing reading stays missing and says so.
- Packaging candidates that exaggerate. Every candidate points at a real moment or planned fact; the honesty rules in AGENTS.md hold.
- A stranger test the pitch writer can pass by writing the right words. The separate scorer agent writes it, as it writes judge.json today, with refs into the evidence.
- A ranking that compares a 2-day-old video with a 3-week-old one.

## Constraints

- Code style and test layout follow the tools they change: scout is TypeScript with vitest (scout/src/idea/, scout/tests/); tools/ are node .mjs with node:test.
- Config numbers live in config files with a `reason`, like scout/config/idea.yaml. The owner approves every change to them.
- The only network reads are the existing read-only ones (scout recipes, `yt youtube stats`). Keys stay in the Keychain and never appear in files or command lines.
- No em-dashes and no stock phrases in any text the tools print or write (tools/core/lib/text-rules.mjs already checks outward text).
- Commands in commands/*.md change in the same commit as the code they describe.

## Approaches

- **A. Build into the existing tools (picked by the owner, 2026-11-16: "A").** The stranger test is a new part of the scorer's judge.json in the scout's idea score. The candidates are a new file in the video folder with a new `yt packaging candidates` check, written during `/yt:start`. The ranking goes into `yt measure`. Trade-off: three places change, but each habit sits where it is already used and is enforced by code.
- B. One new `yt breakout` tool for all three. Easier to find, but it copies data the scout, packaging and measure tools already own, so two copies can disagree.
- C. Command instructions only, no code. Fastest, but nothing enforces it, against the rule that mechanical checks are scripts.

## 1. Stranger test (scout idea score)

Where: scout/src/idea/types.ts, score.ts, report.ts; commands/idea.md; scout/docs or docs/how-to/find-an-idea.md.

judge.json gains a required `stranger` object, written by the separate scorer agent:

```json
"stranger": {
  "line": "Three AIs build the same game. One cheats.",
  "checks": {
    "oneLine":   { "pass": true, "why": "...", "refs": ["..."] },
    "familiar":  { "pass": true, "why": "...", "refs": ["..."] },
    "stake":     { "pass": true, "why": "...", "refs": ["..."] },
    "visual":    { "pass": true, "why": "...", "refs": ["..."] },
    "filmable":  { "pass": true, "why": "...", "refs": ["..."] }
  }
}
```

- `line`: the idea in one sentence for someone who has never opened a terminal. At most 12 words, no word from a short jargon list kept in idea.yaml (`stranger.jargon`, starting list: api, cli, mcp, repo, sdk, llm, prompt, token, deploy, backend, frontend, framework, refactor, terminal; the owner approves changes). The code checks the length and the list; the scorer judges the rest.
- `oneLine`: a stranger gets what happens from `line` alone.
- `familiar`: it leans on something most people know (a famous game, a sport, a household task, a known app). Ref: an `o:` outlier or `q:` search that shows broad interest.
- `stake`: something can be won, lost, broken or go wrong.
- `visual`: the payoff can be seen without reading code.
- `filmable`: it can be recorded for real with the channel's setup, with nothing staged. Ref: `effortDays` or `channel.md`.
- Every check needs `why` and at least one ref, checked like the other judge refs (the existing "ref points at nothing" refusal applies).
- A judge.json without `stranger`, with a missing check, or with a `line` over the limit is refused with a reason, like other bad judge files today. An old judge.json gathered before this change is refused the same way: the scorer runs again. No silent default.
- Verdict: if any check fails, the verdict is at best "change", with the reason "fails the stranger test: <first failed check and its why>". A rules break still gives "drop" first. The score total is not changed; the stranger test is a gate, not a weighted part.
- The idea report page shows the line and the five checks next to the existing parts, and the compare page shows the line for each idea.
- commands/idea.md: the scorer brief adds the stranger test, and the summary shown to the owner leads with `line`.

## 2. Package first (video folder)

Where: tools/packaging/ (new lib file and a `candidates` subcommand), a new command commands/candidates.md (`/yt:candidates`), commands/hook.md (points at it as the next step), commands/record-prep.md, tools/rec (preflight line), commands/packaging.md, docs.

New file `packaging/candidates.json` in the video folder:

```json
{
  "titles": [ { "text": "...", "angle": "...", "facts": ["..."] } ],
  "thumbnails": [ { "idea": "...", "moment": "...", "words": "..." } ],
  "pick": null
}
```

- `titles`: exactly 10 (configurable minimum, starting at 10). Each under the existing title length limit and passing the same text rules as the final title (model name, private words, stock phrases, em-dashes). `angle` names what makes it different (result, stake, versus, number, question...). `facts`: the planned facts or moments the title claims; may be empty when the title claims no fact.
- Titles must not be near-duplicates: two titles sharing 70% or more of their non-generic words (after the same folding the idea score's `genericWords` uses) fail, naming the pair.
- `thumbnails`: exactly 3. `idea` is the picture in one line, `moment` is the real moment or planned shot it comes from, `words` is 0 to 5 words of thumbnail text. Two thumbnail ideas whose `idea` and `moment` both match after folding fail as "the same idea twice". The check cannot see colours; this covers "differ only in colour" because colour is not a field.
- `moment` and each entry of `facts` use the hook's fact refs (commands/hook.md): `evidence:<ref>`, `o:<video id>` or `planned:<what will be filmed>`, and after recording `moment:<id>`. The check validates them with the same code the hook uses (tools/hook/lib/score.mjs), shared rather than copied. A thumbnail `moment` must be `planned:` or `moment:`, since a thumbnail shows a real frame. After `yt moments` has run, `yt packaging candidates --after` works like `yt hook check`: a `planned:` ref the agent could not re-point at a real `moment:` marks that candidate stale (kept, shown as stale, never deleted, never picked).
- `pick`: null until the owner picks, then `{ "title": <index>, "thumbnail": <index>, "words": "<owner's words>", "date": "YYYY-MM-DD" }`. Only the owner's words go here; an agent records them, never chooses.
- `yt packaging candidates` prints the 10 titles and 3 thumbnail ideas in full, with any problem, and exits non-zero on a problem.
- A new command `/yt:candidates` runs right after the owner's hook pick (commands/hook.md names it as the next step): draft candidates.json, run the check, show all 13 in full to the owner, record the pick. `/yt:start` only mentions it in its list of what comes next.
- `yt rec preflight` gains one line: it fails when candidates.json is missing, fails its check, or has no pick. A video folder made before this feature (its video.json has no `candidatesRequired: true`, which `yt init` now writes) gets a warning instead. commands/record-prep.md names the check.
- `yt packaging check` (the final check) fails when upload.json's title is neither one of the candidate titles nor added to the candidates list. Adding a new title to the list is allowed at any time; it must pass the same checks. Same for the thumbnail's text against the candidates' `words`, as a warning, not a failure.
- A video folder made before this feature (no candidates.json) gets a warning, not a failure, from the final check, so ep1 is not blocked.

## 3. Rank against our own (yt measure)

Where: tools/measure/ (new lib file), config/defaults.json, schema/video.schema.json, commands/after-publish.md, docs.

- Config: new numbers (`breakoutX: 5`, `minOwn: 3`, `shortMaxSec: 180`, `candidates.titles: 10`, `candidates.thumbnails: 3`, `candidates.sameShare: 0.7`) go in config/defaults.json with a `why` for each, and schema/video.schema.json gains the matching entries (the schema is strict, so `format`, `candidatesRequired` and every new key need one). The jargon list goes in scout/config/idea.yaml with its reason.
- `video.json` gains an optional `format`: a short slug for the video's repeatable shape (for example "ai-builds-breaks"). An agent may propose it; the owner sets it at the idea or start gate. Validation: lowercase, dashes, 2 to 40 characters.
- Each `yt measure --label 48h|7d` already writes measure/<label>.json in the video folder. It also appends one row to a new shared ledger `<outputBase>/measure-ranks.jsonl`: video id, folder name, format, label, views at that reading, the reading's time, published time, duration. A rerun of the same label for the same video replaces its row, never adds a second.
- Shorts are left out: a video with duration 3 minutes or less is not ranked and the output says so. Duration, published time and views come from the scout's `video-detail` read that `yt measure` already makes (`durationSec`, `publishedAt`, `views`). When the duration is unknown the video is not ranked and the output says why.
- No backfill: no long video is uploaded yet, so the ledger starts with the first video measured after this feature.
- Ranking compares only rows with the same label (48h with 48h, 7d with 7d). It prints: rank among the channel's own long videos at this label ("3rd of 7 at 7 d"), this video's views against the median, and the ratio.
- Breakout: views at least 5x the median of the channel's other long videos at the same label (`breakoutX: 5` in a new measure config section with a reason; owner approves changes). On a breakout it prints "breakout: make the next video in the same shape (format <format>)", or asks for a format when there is none.
- Fewer than 3 earlier long videos at that label: no rank and no breakout mark. It prints "no rank yet: n of 3 own long videos at <label>". No outside baseline: the scout's evidence holds views today, not views at 48 h or 7 d, so any baseline at that age would be an estimate dressed as a reading. The breakout mark is only ever set against the channel's own videos.
- `yt measure rank` prints the whole table: every ranked video with label, views, ratio, format, breakout mark; and per format the count and median ratio.
- Year checkpoint: when the first ranked long video is 12 months old or more and no video in the ledger has a breakout mark, `yt measure` and `yt measure rank` print one line: "12 months, no breakout: change the format, not the posting rate." Shown once per run, never blocks.
- commands/after-publish.md: the 48 h and 7 d steps show the rank lines to the owner.

## Decided by the owner

- Approach A (2026-11-16).
- All 11 research ideas are wanted; these three come first (2026-11-16: "all of them, start with 1, 2 and 4").

## My calls (the owner can overturn)

- Until there are 3 own long videos at a label, there is no rank and no breakout mark ("no rank yet: n of 3"). An outside baseline at the same age does not exist in the data, so none is shown.
- The stranger test is a gate on the verdict, not a weighted part, so the score scale and thresholds do not move.
- Breakout is 5x the channel's own median at the same reading age, from the playbook's checkpoint rule.
- Shorts (3 minutes or less) are not ranked here.
- Old video folders without candidates.json get a warning, not a failure.
- The candidates step is its own command, right after the hook pick, and `yt rec preflight` enforces it.
- The stranger `line` stays in the idea's judge.json and report; the pitch schema does not change. Saved ideas scored before this feature are not re-scored; their judge.json is refused only if gathered or scored again.

## Left to the builder

- Exact file and function names, the near-duplicate folding helper (reuse the idea score's generic-word folding if it can be shared without a scout dependency), report page layout, and wording of messages, within the rules above.
- Sharing the generic-word folding between the scout (TypeScript) and tools/packaging (.mjs): a small copy in .mjs with a test that pins both to the same output is fine.
