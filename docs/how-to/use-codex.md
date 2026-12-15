# Use Codex for judges, cold reads and code tasks

Codex runs on the owner's ChatGPT plan. The lead session drives it through `yt codex`, never by hand. Codex is the first choice for every model step: the judges and cold reads (option judge, spoken judge, critic, beat checker, age panel), bulk reading like fact checks, the script writer's drafting, and foundation code tasks. The default backend is the fallback. The lead, the editor, the motion designer, QA and builds stay on the default backend, since they need tools.

## Send a step to Codex

With no `models` block, every step runs Codex first and the default backend second. Add `models` to `video.json` (or to a channel's config) to change one step. `"default"` alone keeps a step off Codex.

```json
{
  "models": { "judge": ["codex", "default"], "spokenJudge": "codex", "factcheck": ["default", "codex"] },
  "codex": { "model": null, "effort": "medium", "timeoutMin": 15 }
}
```

- A step's value is `default`, `codex`, `codex:<model id>` to pin one model, or a list of them in the order to try.
- `codex.model` null means Codex's own default model. The model that really answered goes in the output file's model field.
- Steps: `judge`, `spokenJudge`, `critic`, `beatChecker`, `agePanel`, `factcheck`, `scriptWriter` (`script-writer` works as a name too), `pictureFacts`.

`yt voice factcheck` and `yt voice facts picture` follow their orders on their own. `yt voice live` follows `scriptWriter` the same way. The judge, critic and spoken judge run `yt codex route <step>` and follow the Codex part of their own agent file (`agents/judge.md`, `agents/critic.md`, `agents/spoken-judge.md`). The files they write stay the same.

## Model, effort and version

- The default model is `gpt-6.2-sol` (OpenAI's Codex guide lists it as the Sol option; `gpt-6.3-sol` is refused on the owner's login). The default effort is `high`. Override with `YT_CODEX_MODEL` and `YT_CODEX_EFFORT` in the env, `--model` and `--effort` on `yt codex`, or `codex.model` and `codex.effort` in `video.json`. In a step call, `YT_CODEX_EFFORT` wins over config, and config wins over the step's own effort.
- Effort per step (owner 2026-12-15: high to research, check and judge, low or medium to write):
  - high: the judges, the spoken judge, the critic, the beat checker, the age panel, `yt voice factcheck` and its check of every line, the picture describer, the cold reader and the must-say check inside `yt voice live`, the `yt voice auto` panel and its blind check, `yt voice quotes`, QA, `yt codex task`, thumbnails.
  - medium: the script writer's lines (`yt voice live`: the stretch monologues, one moment, the whole-talk rewrite) and every rewrite of a flagged line (fact-check fix, cold-read fix, names fix, trim, funny pass, restore). `yt voice live --effort <e>` sets both the writing and the checks.
- The codex binary must be 0.177 or newer. `yt codex status` prints its path and version, and every call checks it once before the first ask. An older one stops with its path and the fix: `npm install -g @openai/codex@latest`. A binary that prints no readable version (a test fake) passes.

## Switch between Codex and the default backend

When a backend hits its usage limit, the step goes on with the next one in its order and prints one line, like `codex hit its limit, judge continues on default`. Any other error stops the step as before. When every backend in the order is out, the step exits 3 and names the reset time when it is known.

- `yt models` shows each step's order, the backend it used last in this video, and any backend that is out until its reset time.
- `yt models use codex` writes the built-in order (Codex first, default second) into `video.json` for every step. `yt models use default` is the other way round. `yt models use auto` puts Codex first for the judge-type steps (judge, spoken judge, critic, beat checker, age panel, picture describer) and the default first for the fact check and the script writer. It is no longer the built-in order, only a choice. It writes the `models` block in `video.json`.
- `yt models use balance` sends each call to the plan that is furthest behind on its week. See `docs/how-to/balance-usage.md`.
- `yt models out default --until 18:00` marks a backend out by hand, say when the lead session itself hit its limit. Without `--until` it is out for 30 minutes. `yt models back codex` clears the mark.
- `yt codex route` is the same list. `yt codex route judge` prints the backend the step uses now (`codex` or `default`), skipping one that is out, or exits 3 when all are out.

How a limit is spotted:

- Codex: its error event or its last error lines match a usage limit ("usage limit", "hit your limit", "rate limit", "too many requests"). The reset time comes from the words ("try again in 3 hours", "try again at 9:05 AM"), else from the full window in Codex's session file.
- The default backend: its error reply or its error output matches the same words. The reset time comes from "resets 3pm", "try again at ...", or the epoch time after a `|`.
- With no reset time, a backend counts as out for 30 minutes.

Out marks and the last backend per step live in `~/.local/share/yt/models-state.json` (`YT_MODELS_STATE` changes it), outside every repo. Later calls skip a backend that is out without asking it again.

## Ask one question

```sh
yt codex ask "Is this line true to the facts?" --in voice-facts.json
yt codex ask --agent spoken-judge "Judge this packet." --in voice/judge/packet-P01.md \
  --schema schema/spoken-judge-answer.schema.json --out voice/judge/answer-P01.json --model-field model
```

- An ask is read-only with no tools. Any tool call voids it.
- `--agent <name>` uses `agents/<name>.md` as the instructions.
- `--schema` asks for JSON. The answer is checked, sent back once with the problems, and refused if it still fails.
- Several parts: `--schema judge=<file> --schema rules=<file> --out judge=<file> --out rules=<file>`.
- `--model-field judge:judge.model` writes the served model into that field.
- `--step <step>` follows that step's order. When Codex is out, or hits its limit now, it prints the line naming the next backend and exits 3. If the next one is `default`, the agent does the work itself, as before.

## Give Codex a code task

```sh
yt codex task --dir ~/Desktop/web/youtube/yt-worktrees/<feature> "Fix the stale stamp in yt rules judgment, with a test."
```

It runs in a workspace-write sandbox inside that worktree only. A main checkout is refused. It prints Codex's short report, the files changed and the session id. `codex exec resume <id> "<more>"` goes on from there. It never commits: the lead reviews, and every commit still needs the owner's yes.

## Check the plan

`yt codex status` prints the used percent of each window (5-hour, weekly) from the newest Codex session on disk. `--refresh` makes one tiny call first. When Codex hits a limit, `yt codex` exits 3 with one clear line and marks Codex out until its reset.

## Tests

The tests use a fake codex binary (`tools/codex/test/fixtures/fake-codex.mjs`, through `YT_CODEX_BIN`) and the voice tests' fake runtime (`YT_MODEL_BIN`), with fake limit replies, and make no real calls.
