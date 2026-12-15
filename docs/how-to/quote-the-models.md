# Quote the models' own words

Owner, 2026-12-15 (C367): routine orders are never quoted, but a real, short, surprising or funny sentence from a model's reply may be quoted in the voice or shown on its reply card. Nothing is invented or paraphrased as a quote.

    yt voice quotes [--top 15] [--runs <folder or id,...> | --all-runs] [--pool 150] [--min 4] [--judge-model <id>] [--jobs 4] [--dry-run]

1. Runs. It reads `decisions.jsonl` of each round the video names in `voice-facts.json` and `cut.json` (`runs/<id>`), looked up in `bot/runs` (the link is followed), `runs/` and the worktrees next to the bot. `--runs` names folders or ids, `--all-runs` takes every run found.
2. Sentences. From each reply's `thinking` and `plan`, never `orders`. A sentence of 4 to 28 words. The same sentence from the same side counts once (first time said, with how often it came back).
3. Pool. A cheap score (plain talk, signal words, no game codes) keeps the best `--pool` sentences.
4. Panel. Three Codex judges (surprise, humour, clarity to a cold viewer), one call each per batch of 25. Routine orders score 0. The score is the mean.
5. Files. `quotes.json` (every scored sentence with round, side, model, game time, file, line, panel and `allowed`) and `quotes.md` (the top `--top`, ranked). Allowed means a score of `--min` or more.

`yt voice lint` allows an exact quote of an allowed sentence (case and edge punctuation do not matter, a run of words cut from it is fine, a changed word is not). Everything else still warns as direct speech. Code: `tools/voice/quotes.mjs`, `tools/voice/lib/quotes.mjs`; tests: `tools/voice/test/quotes.test.mjs`.
