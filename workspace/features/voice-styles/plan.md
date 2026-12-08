# Voice styles plan

Spec: `workspace/features/voice-styles/spec.md`.

Node ES modules, `node --test`, ajv schemas. No new dependency. Each task: write the test, watch it fail, write the code, watch it pass. Test runs under `taskpolicy -c utility` with `YT_TEST_JOBS=6`. No commit without the owner's yes.

## Tasks

1. Schema and loader. `schema/voice-style.schema.json`; `tools/voice/lib/styles.mjs` with `listStyles`, `readStyle`, `styleFiles`, `bankSize`, `pastScript`, `videoStyle`. Tests in `tools/voice/test/styles.test.mjs`: a temp foundation root with two styles, a bad style.json, a file override, the resolve order (picked, past the script with and without a channel style, none, unknown id), a channel config's `voice.style` ignored.
2. `video.json` keys. `voice.style` and `voice.styleWhy` in `schema/video.schema.json`. Test: a pick validates, a bad id doesn't.
3. The bank follows the style. `bankFile(config)` reads the style through the config's hidden root. Tests: style bank, `voice.bank` override, the old channel path for a video with no style.
4. The pace from the style. `sheetBeats(..., { wordsPerSec })`; `loadBeats` in `draft.mjs` passes `wpm.max / 60`; lint's guide lines `squeeze` uses a picked style's `wpm.max`. `yt voice bank` and `sheet` refuse when no style resolves. CLI tests in `tools/voice/test/draft-cli.test.mjs`: 150 to 170 gives 28 words in 10 s, the old video still gets 23, a new video with no style is refused with the list.
5. `yt voice style list|show|pick|new|check` in `tools/voice/style.mjs`. CLI tests in `tools/voice/test/style-cli.test.mjs` with `YT_FOUNDATION_ROOT`-free injection: the commands take the foundation root as an argument in lib, the CLI tests use the real repo styles plus a temp output base.
6. Captions and measures. `tools/voice/lib/captions.mjs` (cue parse, rolling repeats, file names, en-orig over en) and `tools/voice/lib/measure.mjs` (pace per video and channel, field median and range, lexicon groups and n-grams, talk comparison). `yt voice measure text|pace|lexicon` in `tools/voice/measure.mjs`. Tests from small handmade vtt files.
7. The flow stage. `style` in `ORDER` and `TITLES`, its reader, `NEVER_SKIPPED`, `VOICELESS_SKIP`, the planned reorder, and `yt flow start draft` refusing. Update the fixture tests in `tools/flow/test/stages.test.mjs` and `cli.test.mjs`.
8. The two styles. `voice-styles/agent-devlog/style.json` pointing at today's files. `voice-styles/building-games/` from the report and the measured numbers, lexicon from `yt voice measure lexicon --json` over the research captions. A test that every style in the repo passes `check` and holds no vendor name.
9. The skill and the writer. `skills/voice-style/SKILL.md`; `agents/script-writer.md` and `skills/script/SKILL.md` read the style. The skills test's rules hold.
10. Docs. `docs/how-to/pick-a-voice-style.md`, `docs/how-to/make-a-voice-style.md`, `docs/explanation/voice-styles.md`; `draft-the-voice.md` and `follow-the-flow.md` updated; `AGENTS.md` owner gates and its test.
11. The full suite, against the failures main already has.
