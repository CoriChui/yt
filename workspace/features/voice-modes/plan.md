# Voice modes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Lines mode drafts a script the owner picks from; free mode makes a talking sheet.

**Architecture:** Pure functions in `tools/voice/lib/` (bank, sheet, draft lint), thin commands in `tools/voice/voice.mjs`. A new agent writes `voice-draft.json` and nothing else. The existing `yt voice approve` and `yt voice claims` still own what reaches the cut.

**Tech Stack:** Node >= 22.12 ES modules, `node --test`, ajv schemas in `schema/`.

**Spec:** `workspace/features/voice-modes/spec.md`

## Global Constraints

- No new dependencies. No schema change to `voice.mode` (`lines` or `free`; no mode means lines).
- The bank never goes in git: its quotes name vendors, and the commit rules keep those out of this repo. It lives at `<outputBase>/channels/<id>/voice/bank.json`. This changes goal 6 of the spec (only the moves and counts are in the repo); Task 1 updates the spec line.
- Lint warns and exits 0. Nothing here blocks a build.
- The writer never writes `cut.json`. Only an owner pick with the owner's words reaches the editor.
- Free mode and the story channel (no `voice.md`) behave as today.
- Plain words, no em-dashes, no vendor or runtime names in anything committed. No test touches the real bank, HOME or the network.
- `<reports>` is the owner reports folder, outside the repo.
- Run tests with `npm test -- <files>`; at most `YT_TEST_JOBS=6`. Never a full run while OBS records.
- Every commit needs the owner's yes, with the message and files shown. No AI attribution lines. The commit steps below mean "show, ask, then commit".

## Review Focus

1. A folder with no bank file (new Mac, story channel): one clear line, exit 1 for `bank`; `lint` still runs and says the bank checks were skipped. (Task 1, Task 3)
2. A beat with a label used twice, or no label: the sheet and the draft refuse by name instead of mixing two beats. (Task 2)
3. A draft made before the beats changed: lint names draft beats the cut no longer has and cut beats the draft lacks. (Task 3)
4. A `[what's needed]` placeholder left in a picked line: lint warns. (Task 3)
5. Curly quotes and captions' odd casing must not hide a copied line. (Task 3)

## Files

- `tools/voice/lib/bank.mjs`: load, parts, filter. `tools/voice/lib/sheet.mjs`: beats, budget, facts. `tools/voice/lib/draft.mjs`: lint and the draft gap.
- `schema/voice-draft.schema.json`, `schema/voice-facts.schema.json`.
- `agents/script-writer.md`, `skills/script/SKILL.md`, `channels/agent-devlog/voice/moves.md`.

---

### Task 1: The bank

**Files:** Create `tools/voice/lib/bank.mjs`, `channels/agent-devlog/voice/moves.md`, `tools/voice/test/bank.test.mjs`. Modify `tools/voice/voice.mjs`, `schema/video.schema.json` (`voice.bank`: string, minLength 1), `workspace/features/voice-modes/spec.md`.

**Produces:**
- `bankFile(config): string`: `config.voice?.bank` (home expanded) or `<paths.outputBase>/channels/<channel id>/voice/bank.json`.
- `loadBank(file): Entry[]`; `Entry = { key, phrase, situation, quote, means, tone, channel, url }`. `key` is `b001`... by order. Throws `no phrase bank at <file>`.
- `bankParts(entries, maxBytes = 24000): { n, of, text, code }[]`. Each part's text ends with `-- end of part N of M, code XXXXXX --`; code is the first 6 hex of the sha256 of the part's body. No entry is split.

- [ ] **Step 1: Write the failing tests**

```js
test('parts hold every entry once, end in a marker, stay under the size', () => {
  const es = entries(300)                       // fixture: made-up quotes, 120 characters each
  const ps = bankParts(es, 4000)
  assert.deepEqual(ps.flatMap((p) => [...p.text.matchAll(/^b\d{3}/gm)].map((m) => m[0])), es.map((e) => e.key))
  for (const p of ps) {
    assert.ok(Buffer.byteLength(p.text) <= 4100)
    assert.match(p.text, new RegExp(`-- end of part ${p.n} of ${ps.length}, code ${p.code} --$`))
  }
})
test('a missing bank is one clear line', () => {
  assert.throws(() => loadBank('/nope/bank.json'), /no phrase bank at \/nope\/bank\.json/)
})
test('the default path is in the channel data folder', () => {
  assert.equal(bankFile({ paths: { outputBase: '/m' }, channel: { id: 'agent-devlog' } }), '/m/channels/agent-devlog/voice/bank.json')
})
```

- [ ] **Step 2: Run** `npm test -- tools/voice/test/bank.test.mjs`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** the three functions. One line per entry: `b001 [situation] "quote" (means; tone; channel)`.
- [ ] **Step 4: Add the command** `yt voice bank [--part N] [--situation <name>]`. No flag: prints the part count, the situations with counts, and how to read all parts. `--situation` prints that group with no marker code. Unknown situation or part: exit 1 naming the valid ones.
- [ ] **Step 5: Run the test.** Expected: PASS.
- [ ] **Step 6: Write `moves.md`** from `<reports>/2026-11-30-conversational-phrases/bake/concepts.md`: the concepts, the moves and the word counts, with the sample (78 videos, 61 channels) and which lines are measured and which are judgment. No quote that names a vendor.
- [ ] **Step 7: Copy the real bank** (591 entries, `<reports>/2026-11-30-conversational-phrases/bank.json`) to its place. Ask the owner first if a file is already there. Check: `yt voice bank` in a video folder says 591.
- [ ] **Step 8: Change goal 6 in the spec** to say the bank is in the channel data folder and why.
- [ ] **Step 9: Commit** `yt voice bank prints the phrase bank in parts a run can prove it read`

### Task 2: The sheet

**Files:** Create `tools/voice/lib/sheet.mjs`, `schema/voice-facts.schema.json`, `tools/voice/test/sheet.test.mjs`. Modify `tools/voice/voice.mjs`.

**Consumes:** `readCut`, `timelineStarts`, `fmtTimeline`; `isFree(config)`.
**Produces:**
- `voice-facts.json`: `{ "<beat label>": [{ "id": "f1", "text": "...", "source": "..." }] }`. `kind` optional: `fact` (default) or `owner` (the owner's own message, word for word). Ids unique in the file.
- `sheetBeats(raw, config, facts): { beat, label, start, sec, maxWords, scene, evidence, voice, ownSound, facts }[]`. `maxWords = Math.floor(sec * 2.3)`. Throws `beat 3 has no label` or `two beats are labelled "x"`.
- `sheetText(beats, { free, sample }): string`. Lines mode lists facts and the budget. Free mode lists the picture, the facts and the owner's messages as prompts and says no line is to be read; it prints no word budget.

- [ ] **Step 1: Write the failing tests**

```js
test('a 10 s beat has room for 23 words', () => assert.equal(sheetBeats(cut([10]), {}, {})[0].maxWords, 23))
test('two beats with one label are refused by name', () => assert.throws(() => sheetBeats(cut([2, 2], ['a', 'a']), {}, {}), /two beats are labelled "a"/))
test('a beat with no label is refused', () => assert.throws(() => sheetBeats(cut([2], [undefined]), {}, {}), /beat 1 has no label/))
test('a beat with no facts says so', () => assert.match(sheetText(sheetBeats(cut([5]), {}, {}), { free: false }), /no facts yet/))
test('the free sheet has prompts and no word budget', () => {
  const t = sheetText(sheetBeats(cut([5]), {}, { a: [{ id: 'f1', text: 'it broke', source: 's' }] }), { free: true })
  assert.match(t, /it broke/)
  assert.doesNotMatch(t, /words/)
})
```

- [ ] **Step 2: Run** `npm test -- tools/voice/test/sheet.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.** `sample` is the quoted paragraph under "## The model" in the channel's `voice.md`.
- [ ] **Step 4: Add `yt voice sheet [cut.json]`.** Writes `<output>/audio/voice-sheet.md` and prints the path and the beats with no facts. Refuses a Short with `shortRefusal(file, root, 'sheet')`.
- [ ] **Step 5: Run the test.** Expected: PASS.
- [ ] **Step 6: Commit** `yt voice sheet: the facts and room per beat, as a writer's sheet or a talking sheet`

### Task 3: The draft and its lint

**Files:** Create `schema/voice-draft.schema.json`, `tools/voice/lib/draft.mjs`, `tools/voice/test/draft.test.mjs`. Modify `tools/voice/voice.mjs`.

**Consumes:** `loadBank`, `bankParts`, `sheetBeats`, `bannedIn(text, config.speech?.opening)`, `findEmDashes`.
**Produces:**
- `voice-draft.json`: `{ version: 1, bankRead: ["<code>"], beats: [{ label, versions: [{ id, text, template, bank, facts }], picked, words }] }`. 2 or 3 versions; `id` is `<beat number><a|b|c>`; `bank` is an entry key. `picked` and `words` (the owner's words) come together or not at all. The schema checks shape; `picked` must be one of the beat's ids. A picked text the owner edited goes in `edited`.
- `lintDraft({ draft, beats, bank, opening }): { id, beat, version, detail }[]`; `bank` null skips the bank checks and adds one `bank-missing`.
- Ids: `copied-words`, `copied-sentence`, `unknown-bank`, `bank-not-read`, `no-fact`, `unknown-fact`, `too-fast`, `opener`, `time-word`, `stock`, `em-dash`, `placeholder`, `beat-gone`, `beat-missing`, `bank-missing`.

Rules:
- Compare on lowercase words, letters and digits only, apostrophes (straight and curly) dropped. `copied-words`: 8 words in a row from one quote. `copied-sentence`: a sentence of 2 words or more equal to a whole sentence of a quote.
- `opener`: "look", "okay" or "well" as a sentence's first word (a leading "and", "so" or "but" is skipped), more than 2 times in any ten beats in a row, counted per version letter.
- `time-word`: day, days, week, weeks, month, months, hour, hours, minute, minutes, evening, morning, night, yesterday, tomorrow, o'clock, and clock times.
- `placeholder`: only on the picked text.

- [ ] **Step 1: Write the failing tests**

```js
const quote = 'Why is your crafting table at the bottom? Oh boy. Very strategic.'
const run = (text, o = {}) => lintDraft(one(text, { quote, ...o })).map((w) => w.id)   // one(): a one-beat, 20 s draft, three facts
test('a short sentence lifted from the bank', () => assert.ok(run('Only down. Very strategic.').includes('copied-sentence')))
test('curly quotes and case do not hide a copy', () => assert.ok(run("DON’T stop me now I am going", { quote: "don't stop me now i am going home" }).includes('copied-words')))
test('a line with no fact', () => assert.ok(run('It broke.', { facts: [] }).includes('no-fact')))
test('a fact id that is not on the beat', () => assert.ok(run('It broke.', { facts: ['f9'] }).includes('unknown-fact')))
test('47 words in 20 s is too fast, 46 is not', () => {
  assert.ok(run(Array(47).fill('a').join(' ')).includes('too-fast'))
  assert.ok(!run(Array(46).fill('a').join(' ')).includes('too-fast'))
})
test('the third look in ten beats', () => assert.equal(lintDraft(many(10, (i) => (i < 3 ? 'Look at it.' : 'It broke.'))).filter((w) => w.id === 'opener').length, 1))
test('a placeholder warns only once it is picked', () => {
  assert.ok(!run('We dropped it because [why].').includes('placeholder'))
  assert.ok(run('We dropped it because [why].', { picked: true }).includes('placeholder'))
})
test('a part code that was not handed back', () => assert.ok(run('It broke.', { bankRead: [] }).includes('bank-not-read')))
test('no bank still lints the rest', () => assert.deepEqual(run('It broke.', { bank: null }), ['bank-missing']))
test('a beat the cut no longer has', () => assert.ok(run('It broke.', { label: 'old' }).includes('beat-gone')))
test('a clean line has no warnings', () => assert.deepEqual(run('It broke, and the flap is gone.'), []))
```

- [ ] **Step 2: Run** `npm test -- tools/voice/test/draft.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement** `lintDraft`. `beat-missing` covers voiced beats only: not `ownSound`, and not marked silent by an empty `versions` list.
- [ ] **Step 4: Add `yt voice lint [voice-draft.json]`.** A broken draft or schema problem exits 1; warnings print one per line as `<timeline time> <version> <id>: <detail>` and exit 0. Last line: `N warnings on M versions`.
- [ ] **Step 5: Run the test.** Expected: PASS.
- [ ] **Step 6: Commit** `yt voice lint warns about copied, unbacked and rushed lines in a voice draft`

### Task 4: The writer and its skill

**Files:** Create `agents/script-writer.md`, `skills/script/SKILL.md`. Modify `tools/yt/test/skills.test.mjs`, `tools/eval/routing/cases.json`.

- [ ] **Step 1: Extend the tests first.** Add `script-writer` to the agents loop, `script` to `PROCEDURES`, `script: 'script-writer'` to `AGENT_OWNS`, and:

```js
test('the script writer writes the draft and never the cut', () => {
  const a = readFileSync(join(agentsDir, 'script-writer.md'), 'utf8')
  assert.match(a, /Never write `cut\.json`/)
  assert.match(a, /voice-draft\.json/)
  assert.match(frontmatter(a).model, /^opus$/)
  assert.equal(frontmatter(a).effort, 'high')
})
```

- [ ] **Step 2: Run** `npm test -- tools/yt/test/skills.test.mjs`. Expected: FAIL, file missing.
- [ ] **Step 3: Write the agent.** Frontmatter like `agents/sound-designer.md` (description says when to use it and "do not do this work yourself"; `maxTurns: 80`). Body, in this order: read `<output>/audio/voice-sheet.md`, `voice-facts.json`, the channel's `voice.md` and `moves.md`; run `yt voice bank --part N` for every part and keep each code; per beat pick 2 to 4 entries told in the same situation, make templates (shape and small words stay, content becomes slots), fill with facts, write 2 or 3 versions that differ in more than a word; a thing only the owner knows goes in `[brackets]`; write `voice-draft.json`; run `yt voice lint` and fix what it can. Rules held: only listed facts, no invented reason, feeling, event or opinion; "I" needs an `owner` fact; the sample's rhythm wins over a template; most words stay ordinary talk; never write `cut.json`, never pick; one report, under 10 lines, then end. Reports the lint count and the placeholders the owner must answer.
- [ ] **Step 4: Write the skill** (launcher form of `skills/sfx/SKILL.md`): lines mode only (in free mode it says to use `yt voice sheet` and stops); refuse while `yt rec status` says recording; the lead fills `voice-facts.json` from the brief, the scratchpad decisions, the moments and the owner's messages with a source each; runs `yt voice sheet`; sends the agent; shows every version in full with lint's warnings; records `picked` and `words` only on the owner's words; sends the picks to a fresh editor, then `yt voice approve` and `yt voice claims`.
- [ ] **Step 5: Add a routing case** `script-draft`: "Draft the voice script for this cut." expects `script-writer`.
- [ ] **Step 6: Run** `npm test -- tools/yt/test/skills.test.mjs tools/eval/test/routing.test.mjs`. Expected: PASS. The live `yt eval routing --only script-draft` spends tokens: run it only on the owner's yes.
- [ ] **Step 7: Commit** `A script writer agent drafts the voice, /yt:script sends it`

### Task 5: It gets called

**Files:** Modify `tools/voice/lib/draft.mjs`, `tools/storyboard/storyboard.mjs`, `skills/paper-edit/SKILL.md`. Test `tools/voice/test/draft-gap.test.mjs`.

**Produces:** `draftGap(raw, config, draft, hasBank): string | null`. Returns `N beats have no voice draft: run /yt:script` only when the mode is lines, the channel has a bank, and no beat after the first has a `voice` line. Beats with `ownSound`, or with versions in the draft, don't count. Null when N is 0.

- [ ] **Step 1: Write the failing tests**: lines mode with 3 bare beats says 3; free mode, a missing bank, an already voiced cut, and a full draft each give null; one `ownSound` beat is not counted.
- [ ] **Step 2: Run** `npm test -- tools/voice/test/draft-gap.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement** and print it in `storyboard.mjs` after the `paper` line. Not for a Short. A draft that can't be read counts as none.
- [ ] **Step 4: Add to paper-edit** step 1: in lines mode, when the storyboard prints that line, run `/yt:script` before showing the storyboard.
- [ ] **Step 5: Run** `npm test -- tools/voice/test/draft-gap.test.mjs tools/storyboard/test/*.test.mjs tools/yt/test/skills.test.mjs`. Expected: PASS.
- [ ] **Step 6: Commit** `yt storyboard says when a lines-mode cut has no voice draft`

### Task 6: The rules and the docs

**Files:** Modify `channels/agent-devlog/voice.md`, `skills/voiceover/SKILL.md`, `skills/build/SKILL.md`, `agents/editor.md`, `docs/explanation/channel-voice.md`, `docs/explanation/foundation.md`, `AGENTS.md` (the helper list). Create `docs/how-to/draft-the-voice.md`.

- [ ] **Step 1: Split `voice.md`** into "Free mode" (today's text, word for word) and "Lines mode": a draft the owner picks from, templates from real speech allowed, facts only, the sample still sets the rhythm. Give the date and the owner's words ("Templates", "approve the doc").
- [ ] **Step 2: In the four skill and agent files**, say "in free mode" where they say trim only, and in lines mode "only a line the owner picked goes in the cut, with their words".
- [ ] **Step 3: Write the how-to**: both modes from start to recording, and the booth or the clone as the two ways to voice a script.
- [ ] **Step 4: In `channel-voice.md`** add what was tested, the numbers and their limits, from the spec.
- [ ] **Step 5: Run** `npm test -- tools/yt/test/skills.test.mjs tools/init/test/*.test.mjs tools/doctor/test/*.test.mjs tools/channel/test/*.test.mjs`. Expected: PASS.
- [ ] **Step 6: Commit** `Voice rules say what holds in lines mode and what holds in free mode`

### Task 7: The real run

- [ ] **Step 1: Make a throwaway yt folder** outside every repo with ten beats from the ep2 storyboard (labels, seconds, pictures) and `voice-facts.json` from the test's beat facts. Nothing in the ep2 folder changes.
- [ ] **Step 2: Lines mode**: `yt storyboard` prints the gap line, `yt voice sheet`, the agent, `yt voice lint`. Check: every version has a template, a bank key and facts; every part code came back.
- [ ] **Step 3: Free mode** on a copy: `yt voice sheet` gives a talking sheet with no lines to read.
- [ ] **Step 4: Show the owner every version in full.** They pick. Two answers are needed in the facts first: why plan A was dropped (beat 5), and whether the flap was a bad idea and the arena a good one (beat 8).
- [ ] **Step 5: Run the whole suite** once, OBS idle: `YT_TEST_JOBS=6 taskpolicy -c utility npm test`. Expected: all pass.
- [ ] **Step 6: Show the diff and ask** about merging to main.
