# Shorts plan 1: foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A cut list at `shorts/<name>/cut.json` builds through `yt build` into its own output folder, its own preview at 9:16, its own QA report read at 9:16, and its own vertical 1080x1920 Resolve timeline, without touching any output of the long video.

**Architecture:** One function, `listConfig(config, { root, file })` in a new `tools/core/lib/short.mjs`, turns the video's config into a Short's config (output folder, timeline size, story thresholds, voice, captions). Every entry point that takes a cut list (`yt cut`, `yt build`, `yt audio`, `yt storyboard`) applies it right after it knows the list file, so the existing output code needs no renames. The rest is local: lint rules for the `short` object and per-beat `from`, a preview size from the cut's aspect, QA read sizes from the cut's aspect, a one-time import file the Resolve menu script reads before `next-import.lua`, and prune per list.

**Tech Stack:** Node 22 ESM (`.mjs`), `node:test` with `node:assert/strict`, ajv schemas in `schema/`, ffmpeg and ffprobe, LuaJIT for the Resolve script tests, DaVinci Resolve scripting (Lua).

**Spec:** `workspace/features/shorts/spec.md` (owner-approved 2026-11-16). This plan covers only plan 1, "foundation", from the spec's last settled bullet.

## Global Constraints

- Building a Short never overwrites or confuses any output of the long video: its preview, FCPXML, import file, QA report, voice timing, booth state or export record (spec, anti-goals).
- A Short's cut list sits at `shorts/<name>/cut.json` in the video folder and has `width: 1080`, `height: 1920`, `fps: 30`: its own timeline rate inside the 60 fps project, and the export is 30 fps (spec, settled list; owner, 2026-11-16).
- A Short's outputs land in `<video output>/shorts/<name>/`. Its voice, captions, motion list and voice approvals live in `shorts/<name>/`. Media keys resolve against the video root, exactly like the long cut.
- The import file is `next-import-short-<name>.lua`, never `next-import-cut.lua`.
- Per beat `from`: only the exact seconds the long cut used (owner, 2026-11-16). No widening.
- `synthetic` is refused in a Short (owner: no cloned voice).
- Story thresholds for a Short come from config, not from the list: the artifact by 2 s, at least 1 peak, ends on the artifact, no end card, length 15 to 40 s.
- Timeline name: `<cut name> short <name> <date> <time>`.
- Prune keeps the newest N timelines per list, not N across the project.
- The Resolve import only touches the video's own project and refuses any other. It never switches projects.
- A landscape cut builds byte for byte as before: same preview ffmpeg args (the golden file), same QA read sizes, same import file name.
- Tests: `node:test`, files under `tools/<tool>/test/`. Run one file with `node --test <file>`, all with `npm test`.
- Text rules for everything committed: no em-dashes, no AI vendor or model names, no instructions filename, plain short sentences. Commit messages are plain, with no attribution or co-author lines. Commits on `feature/shorts` are pre-approved. Never push.
- Docs change in the same commit as the code they describe (`docs/how-to/make-shorts.md`, `docs/reference/cut-list.md`, `docs/how-to/import-into-resolve.md`).

## Rulings (gaps and conflicts in the spec, decided here)

1. **Footage beat without `frame`.** `frame` (the reframe) is plan 2. In plan 1 a clip beat in a portrait cut gets a lint warning, not an error: `beat N "<label>" at m:ss.s: no reframe yet, so this 16:9 picture shows with bars in the 9:16 frame`. Plan 2 turns it into the error the spec asks for, in the same change that adds `frame`. Otherwise plan 1 alone could not build a Short.
2. **Goal beat.** The story check errors when no beat has `goal: true`. A Short is one moment and usually has none. The Shorts thresholds add `goalRequired: false`. The long video keeps the default `true`.
3. **`short.candidate`** is optional in plan 1. `shorts/candidates.json` and its schema arrive in plan 3, which makes `yt shorts plan` always write it.
4. **The Short's voice.** `voice.file` in the Short context is `shorts/<name>/voice.wav` when that file exists, else `null`. It is never the long video's `voice.file`. Plan 3 writes that file. `voice.changes` and `voice.approved` point into `shorts/<name>/`. `voice.claims` and `voice.pronounce` stay the video's (a Short reuses the long lines and their claims).
5. **"<cut name>" in the timeline name** is the long cut's `name` (read from `short.from`), so a Short's timeline sorts next to its long video in the project. Falls back to the Short list's own `name`.
6. **Preview size.** A portrait cut's preview is 1080x1920 (the `--height` value is its short side). A landscape cut keeps today's 16:9-of-the-height size, so the golden file and every cached part stay valid.
7. **How the Resolve menu finds a Short.** The build copies the Short's `next-import-short-<name>.lua` to `<outputBase>/next-import-once.lua` just before the click and removes it right after, whatever happened. The menu script reads and deletes `next-import-once.lua` before it looks at `next-import.lua`. A long-video build removes a leftover once file before its own click. `next-import.lua` is never written by a Short. The installed menu script must be the new one: the build refuses a Short import while the installed script does not know the once file, with the fix `run yt cut install-resolve, then restart Resolve once`.
8. **Timeline size in Resolve.** The import writes the timeline's size into the report. When the new timeline's size is not the XML's, the script sets the timeline's own custom resolution from the hand-off. The build fails the import when the final size is still wrong. A report from an older Resolve with no size line is not a failure.
9. **QA read sizes.** Every preview or render read keeps its configured long side and takes the cut's aspect (480x270 becomes 270x480 on a 9:16 cut). Reads of the source recording stay at the recording's 16:9. Left for plan 2 because they change with the portrait design box and the reframe: `qa-plan.mjs` (frame pixels), `qa-heading.mjs` (1080 units), `qa.captionZone` (caption band), and the designed-scene reference strips (`qa.look.refW/refH`), whose check is skipped on a portrait cut until plan 2 adds portrait strips.
10. **Config `shorts` block.** Plan 1 adds only `size`, `fps`, `lengthSec` and `story.thresholds`, each with a `why`. `propose`, `pick`, `safeBox`, `coverBox`, `captionBand`, `audio`, `export`, `reframe` and `packaging` arrive with the plans that read them.
11. **Coverage.** `yt cut coverage` on a Short prints one line and passes: `yt cut coverage: <file> is a Short; the long video's decisions are covered by the long cut (cut.json)`.
12. **Storyboard approval.** A Short's approvals live in `shorts/<name>/storyboard/approvals.jsonl`. Today any list's approval would land in the video's one approvals file and void the long video's live approval; that is fixed here. A non-final build without approval passes with a note, as today. `--final` needs the Short's own approval.
13. **Line vs picture on the vertical renders** (spec section 7, first bullets) needs the reframe renders, so it lands with them in plan 2. Plan 1 Shorts play the 16:9 picture whole (Ruling 1), so nothing is cropped out yet.
14. **Smoke fixture place.** The vertical smoke fixture and its render go under `<outputBase>/resolve-smoke/` (inside `~/Movies`), because the App Store Resolve reads and writes only there.
15. **Short timeline rate (owner, 2026-11-16, after the live smoke run).** A Short timeline is 30 fps, its own rate inside the 60 fps project, and the export is 30 fps. There is no `exportFps` and no render-time rate change: the live run showed Resolve ignores `SetRenderSettings` `FrameRate` (a 60 fps timeline rendered at 60), while a 30 fps FCPXML over the 60 fps clip imported as a 1080x1920 30 fps timeline and rendered a 30/1 file. The smoke check tests exactly that.

## Review Focus

1. A Short folder name with capitals, spaces or dots (`shorts/My Clip/cut.json`): a plain refusal naming the allowed characters, nothing written. Test in Task 2.
2. `yt cut lint cut.json` run from inside `shorts/<name>/` (a relative path from a deeper cwd): still the Short context. Test in Task 3.
3. The long `cut.json` missing or broken while a Short lints: one plain problem naming `../../cut.json`, no stack trace. Test in Task 4.
4. A long beat with `pad` or `speed`, or a Short beat written with `out` instead of `dur`: the exact-seconds check compares the read (normalized) spans, so a legal Short passes and a widened one fails. Test in Task 4.
5. A Short import whose click fails, or an installed menu script that predates the once file: the once file is gone afterwards, `next-import.lua` is byte for byte the same, and the next long-video import imports the long timeline. Test in Task 7.

---

## File structure

- Create `tools/core/lib/short.mjs`: the Short context (which list is a Short, its config, its folder).
- Create `tools/roughcut/lib/short-lint.mjs`: the lint rules that only apply to a Short or a portrait cut.
- Modify `tools/doctor/lib/resolve-smoke.mjs`, `tools/roughcut/resolve/smoke.lua`, `tools/doctor/doctor.mjs`: the vertical smoke case.
- Modify `config/defaults.json`, `schema/video.schema.json`, `schema/cut.schema.json`.
- Modify entry points: `tools/roughcut/cut.mjs`, `tools/roughcut/build.mjs`, `tools/audio/audio.mjs`, `tools/storyboard/storyboard.mjs`.
- Modify shared libs: `tools/roughcut/lib/shot-beats.mjs`, `tools/roughcut/lib/story-inputs.mjs`, `tools/roughcut/lib/story.mjs`, `tools/roughcut/lib/lint.mjs`, `tools/roughcut/lib/resolve.mjs`, `tools/roughcut/lib/resolve-click.mjs`, `tools/roughcut/lib/resolve-task.mjs`, `tools/roughcut/lib/prune.mjs`, `tools/roughcut/lib/qa-config.mjs`, `tools/roughcut/lib/qa-pixels.mjs`.
- Modify `tools/roughcut/preview.mjs`, `tools/roughcut/qa.mjs`, `tools/roughcut/build-timeline.mjs`, `tools/roughcut/resolve/yt_import.lua`.
- Docs: create `docs/how-to/make-shorts.md`; modify `docs/reference/cut-list.md`, `docs/how-to/import-into-resolve.md`.

---

### Task 1: Resolve check: a vertical 30 fps timeline from FCPXML over 60 fps footage, rendered at 30 fps

The spec's first settled check. Its automated part tests the files and the smoke command with a fake Resolve. Its live part is one owner-run command. Do not edit `yt_import.lua` in this task: the smoke run installs the worktree's menu script, which must still equal main's.

**Files:**
- Modify: `tools/doctor/lib/resolve-smoke.mjs` (`judgeSmoke` at :17, `makeFixture` at :32, `runSmoke` at :47)
- Modify: `tools/roughcut/resolve/smoke.lua` (add a vertical section after the `items` log at :31, before `pm:SaveProject()` at :32)
- Modify: `tools/doctor/doctor.mjs:150-154` (push every check `runSmoke` returns)
- Test: `tools/doctor/test/resolve-smoke.test.mjs`, `tools/roughcut/test/resolve-guard.test.mjs`

**Interfaces:**
- Consumes: `buildFcpxml`, `readCut`, `runTask`, `realDeps`, `machine` as today.
- Produces:
  - `parseKv(text: string) -> Record<string,string>` (first value of each key wins, as `judgeSmoke` reads today).
  - `makeFixture(dir, run?, { width = 320, height = 180, fps = 25, clipFps = fps, name = 'smoke' } = {}) -> { fcpxml, media }`. The default call makes exactly today's files.
  - `judgeVertical(kv, render: { width, height, fps } | null, { width = 1080, height = 1920, fps = 30 } = {}) -> check`. The render must come out at the timeline's `fps` with `name: 'resolve smoke vertical'`.
  - `probeRender(file, run = spawnSync) -> { width, height, fps } | null` (ffprobe `stream=width,height,r_frame_rate` of `v:0`; fps from the fraction).
  - `runSmoke(config, { cacheDir, install, deps, probe = probeRender }) -> check[]`: `[landscape, vertical]`. On a task failure both carry the same `why`.
  - Lua report keys of the vertical case: `v_timeline`, `v_width`, `v_height`, `v_fps` (as imported), `v_size_set` (`no` | `yes` | `failed`), `v_width_final`, `v_height_final`, `v_render` (`done` | `failed` | `timeout`), `v_error`.

- [ ] **Step 1: Write the failing tests** in `tools/doctor/test/resolve-smoke.test.mjs`

```js
const vGood = 'smoke=ran\nversion=20.2.2.9\nproject=yt-smoke\nitems=1\nv_timeline=yt smoke vertical\nv_width=1080\nv_height=1920\nv_fps=30\nv_size_set=no\nv_width_final=1080\nv_height_final=1920\nv_render=done\ndone=yes\n'
const r30 = { width: 1080, height: 1920, fps: 30 }

test('vertical: kept the XML size at 30 fps and rendered 1080x1920 at 30 fps passes', () => {
  const c = judgeVertical(parseKv(vGood), r30)
  assert.equal(c.name, 'resolve smoke vertical')
  assert.equal(c.level, 'ok')
  assert.match(c.detail, /1080x1920 at 30 fps/)
  assert.match(c.detail, /kept the XML's size/)
  assert.match(c.detail, /rendered at 30 fps/)
})

test('vertical: a size that needed custom timeline settings still passes and says so', () => {
  const kv = parseKv(vGood.replace('v_width=1080', 'v_width=3840').replace('v_height=1920', 'v_height=2160').replace('v_size_set=no', 'v_size_set=yes'))
  const c = judgeVertical(kv, r30)
  assert.equal(c.level, 'ok')
  assert.match(c.detail, /needed custom timeline settings/)
})

test('vertical: a final size that is not 1080x1920, a 60 fps timeline, or a 60 fps render fails and says this blocks Shorts', () => {
  for (const [kv, render, why] of [
    [parseKv(vGood.replace('v_width_final=1080', 'v_width_final=3840').replace('v_height_final=1920', 'v_height_final=2160')), r30, /3840x2160, not 1080x1920/],
    [parseKv(vGood.replace('v_fps=30', 'v_fps=60')), r30, /timeline is 60 fps, not 30/],
    [parseKv(vGood), { ...r30, fps: 60 }, /rendered at 60 fps, not 30/],
    [parseKv(vGood), null, /no render file/],
    [parseKv(vGood + 'v_error=boom\n'), r30, /boom/],
  ]) {
    const c = judgeVertical(kv, render)
    assert.equal(c.level, 'fail')
    assert.match(c.detail, why)
    assert.match(c.fix, /blocks Shorts/)
  }
})

test('the vertical fixture is a 1080x1920 sequence at 30 fps over one 60 fps clip', { skip: spawnSync('which', ['ffmpeg']).status !== 0 && 'no ffmpeg' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'smoke-'))
  const { fcpxml } = makeFixture(dir, undefined, { width: 1080, height: 1920, fps: 30, clipFps: 60, name: 'smoke-vertical' })
  const xml = fs.readFileSync(fcpxml, 'utf8')
  assert.match(xml, /width="1080" height="1920"/)
  assert.match(xml, /frameDuration="1\/30s"/) // and ffprobe reads the clip as 60/1
  assert.equal((xml.match(/<asset-clip /g) ?? []).length, 1)
})

test('runSmoke asks for the vertical case in the same task and judges the render it probes', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'smoke-'))
  const config = { paths: { outputBase: dir }, resolve: { scriptName: 'yt_import', waitSec: 1, pinnedVersion: null }, shorts: { size: { width: 1080, height: 1920 }, fps: 30 } }
  let written = ''
  let mtime = 0
  const deps = { running: () => true, accessible: () => true, click: () => { mtime = 1; return { exitCode: null } }, sleep: async () => {}, now: () => 0,
    reportMtime: () => mtime, readReport: () => vGood, write: (_f, t) => { written = t }, remove: () => {} }
  const checks = await runSmoke(config, { cacheDir: dir, install: () => {}, deps, probe: () => r30 })
  assert.deepEqual(checks.map(c => c.level), ['ok', 'ok'])
  assert.match(written, /vertical = \{/)
  assert.match(written, /clipFps = 60/)
  assert.doesNotMatch(written, /renderFps/)
  assert.match(written, new RegExp(`renderDir = "${path.join(dir, 'resolve-smoke')}"`))
})
```

Also change the two existing `runSmoke` tests to read `checks[0]` (`runSmoke` now returns a list), and in the "not running" test assert both checks fail with `/not running/`.

- [ ] **Step 2: Write the failing Lua tests** in `tools/roughcut/test/resolve-guard.test.mjs`

Add a `smokeVertical({ importSize, sizeAfterSet })` runner next to `run()`, built the same way (fake Resolve plus the real `smoke.lua` with `local spec = SPEC` replaced). Its fake project returns a timeline whose `GetSetting("timelineResolutionWidth"|"timelineResolutionHeight"|"timelineFrameRate")` give `importSize` (strings, as Resolve does) until `SetSetting` is called, then `sizeAfterSet`. The fake project logs `SetRenderSettings` with its table, `SetCurrentRenderFormatAndCodec`, `AddRenderJob`, `StartRendering`, `DeleteRenderJob`; `IsRenderingInProgress` returns false; `bmd = { wait = function() end }`.

```js
test('smoke vertical: a timeline that keeps the XML size is left alone and rendered with no frame rate of its own', { skip: !hasLua }, () => {
  const r = smokeVertical({ importSize: ['1080', '1920', '30'] }) // the fake spec still carries renderFps = 30
  assert.match(r.report, /v_size_set=no/)
  assert.match(r.report, /v_width_final=1080\nv_height_final=1920/)
  assert.match(r.calls, /SetRenderSettings .*FormatWidth=1080.*FormatHeight=1920.*FrameRate=nil/)
  assert.match(r.report, /v_render=done/)
})

test('smoke vertical: a timeline that took the project size gets its own size and says so', { skip: !hasLua }, () => {
  const r = smokeVertical({ importSize: ['3840', '2160', '30'], sizeAfterSet: ['1080', '1920', '30'] })
  assert.match(r.report, /v_width=3840/)
  assert.match(r.report, /v_size_set=yes/)
  assert.match(r.calls, /SetSetting useCustomSettings 1/)
  assert.match(r.report, /v_width_final=1080/)
})

test('smoke without a vertical spec does exactly what it did before', { skip: !hasLua }, () => {
  const r = run({ script: 'smoke.lua', open: 'yt-smoke', spec: { project: 'yt-smoke' } })
  assert.doesNotMatch(r.report, /^v_/m)
})
```

- [ ] **Step 3: Run the tests and see them fail**

Run: `cd ~/Desktop/web/youtube/yt-worktrees/shorts && node --test tools/doctor/test/resolve-smoke.test.mjs tools/roughcut/test/resolve-guard.test.mjs`
Expected: FAIL (`judgeVertical` and `parseKv` are not exported; no `v_` lines).

- [ ] **Step 4: Implement**

`resolve-smoke.mjs`:
- `parseKv` replaces the inline loop in `judgeSmoke`.
- `makeFixture` takes `{ width, height, fps, name }`; the clip is `color=c=black:s=<w>x<h>:r=<fps>:d=1`, the files are `<name>-clip.mp4` and `<name>.fcpxml`. With no options the names stay `smoke-clip.mp4` and `smoke.fcpxml`.
- `runSmoke`: both fixtures and the render folder are `path.join(config.paths.outputBase, 'resolve-smoke')` (Ruling 14). The landscape fixture used to sit in the cache folder, which the App Store Resolve cannot read; it then handed back the current timeline and the old check passed falsely. `runSmoke` no longer takes `cacheDir`. Before the task, delete files in that folder whose name starts with `yt-smoke-vertical`. Both timeline names carry this run's date and time to the second (`smokeNames(now)`: `yt smoke <stamp>`, `yt smoke vertical <stamp>`), because Resolve will not import under a name the project already has; each judge fails a timeline whose returned name differs from the one asked for. The vertical fix text names what failed (import, error, render); only a size or rate failure on an imported timeline says it blocks Shorts. The spec gets `vertical = { fcpxml, timelineName = <vertical name>, width = 1080, height = 1920, fps = 30, clipFps = 60, renderDir, renderName = "yt-smoke-vertical" }`, the size and fps from `config.shorts`; the fixture clip is 60 fps, the project's footage rate (Task 2 adds the block; read it with these literal values as fallbacks so this task stands alone). After the task, `probe` the newest file in `renderDir` whose name starts with `yt-smoke-vertical`.
- `judgeVertical` messages, exactly:
  - ok: `vertical 1080x1920 at 30 fps imported (kept the XML's size | needed custom timeline settings) and rendered at 30 fps`
  - fails: `Resolve made the vertical timeline <w>x<h>, not 1080x1920`, `the vertical timeline is <f> fps, not 30`, `the vertical timeline rendered at <f> fps, not 30`, `the vertical timeline rendered at <w>x<h>, not 1080x1920`, `no render file came out of Resolve (v_render=<value>)`, `Resolve said: <v_error>`.
  - fix on every fail: `a vertical Short timeline cannot be made or rendered this way; this blocks Shorts, so stop and tell the lead`.

`smoke.lua`: one `if spec.vertical then ... end` block in its own `pcall` (an error logs `v_error` and the landscape keys stay). Import with `ImportTimelineFromFile(v.fcpxml, { timelineName = v.timelineName, importSourceClips = true })`, log the three settings, and when width or height differ from `v.width`/`v.height`: `SetSetting("useCustomSettings", "1")`, `SetSetting("timelineResolutionWidth", tostring(v.width))`, same for height, log `v_size_set=yes` (or `failed` when a call returns false). Then `proj:SetCurrentTimeline(tl)`, `proj:SetCurrentRenderFormatAndCodec("mp4", "H264")`, `proj:SetRenderSettings({ SelectAllFrames = true, TargetDir = v.renderDir, CustomName = v.renderName, FormatWidth = v.width, FormatHeight = v.height })` with no `FrameRate` (Resolve ignores it and renders at the timeline's rate, Ruling 15), `AddRenderJob`, `StartRendering(job)`, wait with `bmd.wait(0.25)` while `IsRenderingInProgress()` up to 60 s by `os.time()` (`timeout` past that), then `DeleteRenderJob(job)`.

`doctor.mjs:153`: `checks.push(...await runSmoke(...))`.

- [ ] **Step 5: Run the tests and see them pass**

Run: `cd ~/Desktop/web/youtube/yt-worktrees/shorts && node --test tools/doctor/test/resolve-smoke.test.mjs tools/roughcut/test/resolve-guard.test.mjs`
Expected: PASS, no skips on this Mac (ffmpeg and luajit are installed).

- [ ] **Step 6: Commit**

```bash
cd ~/Desktop/web/youtube/yt-worktrees/shorts && git add tools/doctor tools/roughcut/resolve/smoke.lua tools/roughcut/test/resolve-guard.test.mjs && git commit -m "Resolve smoke: a vertical 1080x1920 timeline at 30 fps over 60 fps footage, rendered"
```

- [ ] **Step 7: Owner step (the live check)**

Driving Resolve needs the owner. Send the lead this, word for word, and wait:

```
The Shorts Resolve check needs you once (about a minute):
1. Open DaVinci Resolve. File > Project Manager, open the project yt-smoke (create it once if it is not there). Stop playback.
2. In the terminal, run:
   node ~/Desktop/web/youtube/yt-worktrees/shorts/tools/yt/yt.mjs doctor --resolve-smoke
3. Paste the two lines that start with "resolve smoke".
```

While waiting, Tasks 2 to 6 and 8 may go ahead. Task 7 waits for the result.
- Both lines `ok`: append them under "Resolve check result" at the end of this plan, with the date, and commit (`git commit -m "Shorts plan 1: the Resolve check passed"`).
- `resolve smoke vertical` is `FAIL`: stop all work and send the lead the line and its fix. Do not work around it.

---

### Task 2: The Short context and the `shorts` config block

**Files:**
- Create: `tools/core/lib/short.mjs`
- Modify: `config/defaults.json` (new top-level `shorts`, after `storyboard`)
- Modify: `schema/video.schema.json` (new `shorts` property)
- Test: `tools/core/test/short.test.mjs`

**Interfaces:**
- Consumes: `deepMerge` from `tools/core/lib/project.mjs`.
- Produces:
  - `SHORT_NAME: RegExp` = `/^[a-z0-9][a-z0-9-]{0,39}$/`
  - `SHORT_VOICE = 'voice.wav'`
  - `shortOf(file: string, root: string) -> { name, dir } | null`. A Short is exactly `<root>/shorts/<name>/cut.json` (both resolved with `path.resolve`). A list there with a bad name throws `Error("a Short's folder name must be lowercase letters, digits and dashes (got \"<name>\"): rename shorts/<name>/")`. `dir` is absolute.
  - `listConfig(config, { root, file, exists = fs.existsSync }) -> config`. Not a Short: the same object, unchanged. A Short: a new object (the input is never mutated) with the overlay below and `short: { name, dir, longOutput, longCut }` (`longOutput` = the video's `paths.output`, `longCut` = `<root>/cut.json`).
  - `withList(ctx: { root, config }, file) -> { ...ctx, config: listConfig(ctx.config, { root: ctx.root, file }) }`
  - `listDir(file, root) -> string`: the Short's `dir`, else `root`.

The overlay, relative paths against the video root as the existing keys are:

| key | value |
|---|---|
| `paths.output` | `<longOutput>/shorts/<name>` |
| `timeline` | `{ fps: shorts.fps, width: shorts.size.width, height: shorts.size.height }` |
| `story.thresholds` | `{ ...story.thresholds, ...shorts.story.thresholds, lengthSec: shorts.lengthSec }` |
| `captions.srt` | `shorts/<name>/captions.srt` |
| `voice.file` | `shorts/<name>/voice.wav` when it exists, else `null` (Ruling 4) |
| `voice.changes`, `voice.approved` | `shorts/<name>/voice-changes.json`, `shorts/<name>/voice-approved.json` |

The config block (values from the spec, `why` from the spec's lines):

```json
"shorts": {
  "size": { "width": 1080, "height": 1920 },
  "fps": 30,
  "lengthSec": [15, 40],
  "story": { "thresholds": { "artifactFirstBy": 2, "minPeaks": 1, "minPeakTypes": 1, "endCardSec": 0, "goalRequired": false, "endOnArtifact": true } },
  "why": {
    "fps": "a Short timeline is 30 fps inside the 60 fps project, and the export is 30 fps; Resolve renders at the timeline rate (owner, 2026-11-16)",
    "lengthSec": "15 to 40 seconds, the owner's call (2026-11-16); provisional until the channel's own Shorts data",
    "story": "a Short shows the artifact by 2 s, has at least 1 peak, ends on the artifact and has no end card; one moment has no goal beat"
  }
}
```

`video.schema.json`: `shorts` is an object with typed `size` (`width`, `height` integers >= 16), `fps` (integer 1 to 120), `lengthSec` (array of 2 numbers), `story` (object with `thresholds` object), `why` (object). No `additionalProperties: false`, like `timeline`, so later plans add keys.

- [ ] **Step 1: Write the failing tests** in `tools/core/test/short.test.mjs`

```js
const root = '/v/my-video'
const { config: base } = loadConfig(null)
const config = { ...base, paths: { ...base.paths, output: '/m/yt/my-video' }, voice: { ...base.voice, file: 'voice/final.wav' } }

test('shortOf: only shorts/<name>/cut.json is a Short', () => {
  assert.deepEqual(shortOf(`${root}/shorts/fast-fail/cut.json`, root), { name: 'fast-fail', dir: `${root}/shorts/fast-fail` })
  for (const f of [`${root}/cut.json`, `${root}/options.json`, `${root}/shorts/x/other.json`, `${root}/shorts/cut.json`, `${root}/a/shorts/x/cut.json`, '/elsewhere/shorts/x/cut.json']) assert.equal(shortOf(f, root), null)
})

test('shortOf refuses a folder name with capitals, spaces or dots, and names the folder', () => {
  for (const n of ['My Clip', 'clip.v2', 'Clip', '-x']) assert.throws(() => shortOf(`${root}/shorts/${n}/cut.json`, root), /lowercase letters, digits and dashes.*shorts\//)
})

test('listConfig leaves a non-Short list exactly as it was', () => {
  assert.equal(listConfig(config, { root, file: `${root}/cut.json` }), config)
  assert.equal(listConfig(config, { root, file: `${root}/options.json` }), config)
})

test('a Short gets its own output, size, thresholds, captions and approvals, and never the long voice', () => {
  const c = listConfig(config, { root, file: `${root}/shorts/fast-fail/cut.json`, exists: () => false })
  assert.equal(c.paths.output, '/m/yt/my-video/shorts/fast-fail')
  assert.equal(c.paths.outputBase, config.paths.outputBase)
  assert.deepEqual(c.timeline, { fps: 30, width: 1080, height: 1920 })
  assert.equal(c.story.thresholds.artifactFirstBy, 2)
  assert.equal(c.story.thresholds.minPeaks, 1)
  assert.equal(c.story.thresholds.goalRequired, false)
  assert.deepEqual(c.story.thresholds.lengthSec, [15, 40])
  assert.equal(c.story.thresholds.readWordsPerSec, config.story.thresholds.readWordsPerSec)
  assert.equal(c.captions.srt, 'shorts/fast-fail/captions.srt')
  assert.equal(c.voice.file, null)
  assert.equal(c.voice.changes, 'shorts/fast-fail/voice-changes.json')
  assert.deepEqual(c.short, { name: 'fast-fail', dir: `${root}/shorts/fast-fail`, longOutput: '/m/yt/my-video', longCut: `${root}/cut.json` })
  assert.equal(config.paths.output, '/m/yt/my-video', 'the input config is not changed')
  assert.equal(config.voice.file, 'voice/final.wav')
})

test('a Short with its own reading on disk points voice.file at it', () => {
  const c = listConfig(config, { root, file: `${root}/shorts/fast-fail/cut.json`, exists: (p) => p === `${root}/shorts/fast-fail/voice.wav` })
  assert.equal(c.voice.file, 'shorts/fast-fail/voice.wav')
})

test('withList and listDir', () => {
  const ctx = withList({ root, config }, `${root}/shorts/a/cut.json`)
  assert.equal(ctx.root, root)
  assert.equal(ctx.config.short.name, 'a')
  assert.equal(listDir(`${root}/shorts/a/cut.json`, root), `${root}/shorts/a`)
  assert.equal(listDir(`${root}/cut.json`, root), root)
})

test('the shorts block is in the defaults and a video.json may override it', () => {
  assert.deepEqual(base.shorts.size, { width: 1080, height: 1920 })
  assert.equal(base.shorts.fps, 30)
  assert.deepEqual(validate('video', { slug: 's', shorts: { fps: 'x' } }).length > 0, true)
  assert.deepEqual(validate('video', { slug: 's', shorts: { lengthSec: [20, 35] } }), [])
})
```

Import `validate` from `tools/core/lib/validate.mjs`. If `validate('video', ...)` needs more required fields, copy the smallest valid `video.json` from `tools/core/test/project.test.mjs`.

- [ ] **Step 2: Run them and see them fail**

Run: `cd ~/Desktop/web/youtube/yt-worktrees/shorts && node --test tools/core/test/short.test.mjs`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement** `tools/core/lib/short.mjs`, the config block and the schema property as specified above. Build the overlay with `deepMerge(config, overlay)` and set `paths`, `story.thresholds` and `short` explicitly so arrays are replaced, not merged.

- [ ] **Step 4: Run them and see them pass**, then `npm test` for the config and schema tests.

Run: `cd ~/Desktop/web/youtube/yt-worktrees/shorts && node --test tools/core/test/short.test.mjs && npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
cd ~/Desktop/web/youtube/yt-worktrees/shorts && git add tools/core config/defaults.json schema/video.schema.json && git commit -m "The Short context: a list at shorts/<name>/cut.json gets its own output folder, size, thresholds, captions and voice"
```

---

### Task 3: Every entry point builds a Short in its own context

**Files:**
- Modify: `tools/roughcut/cut.mjs:54-67` (`context`), `:125-137` (`runCoverage`), `:139-143` (`motionShots`), `:85` and `:290` (its callers), `:320-329` (`paper`)
- Modify: `tools/roughcut/build.mjs:191-211` (`build`: storyboard gate root), `:253-269` (`main`)
- Modify: `tools/roughcut/lib/shot-beats.mjs:29-40` (`motionListFor`)
- Modify: `tools/roughcut/lib/story-inputs.mjs:41` (use `motionListFor`)
- Modify: `tools/roughcut/qa.mjs:247` (use `motionListFor(file, root)?.list ?? null`)
- Modify: `tools/roughcut/lib/resolve.mjs:36-39` (`importFileName`)
- Modify: `tools/audio/audio.mjs` (`captions` :615, `retime` :386, `tighten` :416, `picture` :733, `times` :786)
- Modify: `tools/storyboard/storyboard.mjs` (config after the list file is known; `approve`, `approvalStatus`, `clearApproval` and `readApproval` take `listDir(file, root)` in place of `root`; the paper edit path)
- Create: `docs/how-to/make-shorts.md`
- Test: `tools/roughcut/test/short-context.test.mjs`

**Interfaces:**
- Consumes: `shortOf`, `listConfig`, `withList`, `listDir` (Task 2).
- Produces:
  - `importFileName(listFile, root)` returns `next-import-short-<name>.lua` for a Short. Main and other lists unchanged.
  - `motionListFor(cutFile, root)`: for a Short, only `shorts/<name>/motion.json`, never the video's `motion.json`.
  - `paperFile(file, root) -> string` in `tools/roughcut/lib/paper.mjs`: `<listDir>/paper-edit.md`.

Rules for the entry points:
- `cut.mjs` `context()`: after `file` is resolved, `config = listConfig(config, { root, file })`. A thrown bad-name error goes through `fail()`.
- `runCoverage`: when `shortOf(file, root)`, print Ruling 11's line and return.
- `motionShots(root)` becomes `motionShots(file, root)` using `motionListFor`.
- `build.mjs main`: `build({ root, config: listConfig(config, { root, file }), file }, ...)`. In `build`, `storyboardGate(listDir(file, root), raw, ...)`.
- `audio.mjs`: in each of the five commands, find the list file first (`got.cut?.file` or `readCutFile(ctx, pos[0]).file`), then `ctx = withList(ctx, file)`, then read `ctx.config`. In `captions`, move the `srt` and `loadTiming` lines below that.
- `storyboard.mjs`: `config = listConfig(config, { root, file })` once `file` is known (line 69). `approve --clear` without a list clears the video's own approvals as today; with a Short list (`approve --clear shorts/x/cut.json`) the Short's.

- [ ] **Step 1: Write the failing tests** in `tools/roughcut/test/short-context.test.mjs`

Use a tmp video folder like `video()` in `tools/roughcut/test/timeline-step.test.mjs`: `video.json` with `paths.outputBase` in tmp and `voice.file: "voice/long.wav"`, a long `cut.json`, a `motion.json` at the root with one shot on beat 1, and `shorts/demo/cut.json` (1080x1920, 30 fps, two clip beats over the same clip, `short: { from: '../../cut.json', fromStamp: 'x' }`). Run `yt` through `spawnSync(process.execPath, [yt, ...], { cwd, env: { ...process.env, YT_PROJECT: '' } })`.

```js
test('every output path of a Short is under <output>/shorts/<name>/ and none of the long ones are', () => {
  const { dir, out } = video()
  const long = loadConfig(dir).config
  const sc = listConfig(long, { root: dir, file: join(dir, 'shorts/demo/cut.json') })
  const sFile = join(dir, 'shorts/demo/cut.json')
  const lFile = join(dir, 'cut.json')
  const pairs = [
    [verifyDir(sc, sFile), verifyDir(long, lFile)], [sheetFile(sc, sFile, [1]), sheetFile(long, lFile, [1])],
    [focusDir(sc), focusDir(long)], [qaDir(sc), qaDir(long)], [timingFile(sc), timingFile(long)],
    [lastTimelineFile(sc), lastTimelineFile(long)], [exportCheckFile(sc), exportCheckFile(long)], [exportDir(sc), exportDir(long)],
    [sheetRecordFile(sc, sFile), sheetRecordFile(long, lFile)],
  ]
  for (const [s, l] of pairs) {
    assert.ok(s.startsWith(join(out, 'shorts', 'demo') + sep), s)
    assert.ok(!l.includes(`${sep}shorts${sep}`), l)
    assert.notEqual(s, l)
  }
})

test('a Short writes next-import-short-<name>.lua, never next-import.lua or next-import-cut.lua', () => {
  assert.equal(importFileName('/v/shorts/demo/cut.json', '/v'), 'next-import-short-demo.lua')
  assert.equal(importFileName('/v/cut.json', '/v'), 'next-import.lua')
  assert.equal(importFileName('/v/options.json', '/v'), 'next-import-options.lua')
})

test('a Short never picks up the long video motion list', () => {
  const { dir } = video()
  assert.equal(motionListFor(join(dir, 'shorts/demo/cut.json'), dir), null)
  assert.ok(motionListFor(join(dir, 'cut.json'), dir))
  writeFileSync(join(dir, 'shorts/demo/motion.json'), JSON.stringify({ shots: [] }))
  assert.equal(motionListFor(join(dir, 'shorts/demo/cut.json'), dir).file, join(dir, 'shorts/demo/motion.json'))
})

test('yt cut coverage passes a Short with one line and needs no scratchpad', () => {
  const { dir } = video()
  const r = cut(dir, 'coverage', 'shorts/demo/cut.json')
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /is a Short; the long video's decisions are covered by the long cut \(cut\.json\)/)
})

test('yt cut run from inside the Short folder with a relative path is still the Short', () => {
  const { dir } = video()
  const r = cut(join(dir, 'shorts/demo'), 'coverage', 'cut.json')
  assert.match(r.stdout, /is a Short/)
})

test('yt cut on a badly named Short folder refuses plainly and writes nothing', () => {
  const { dir, out } = video()
  mkdirSync(join(dir, 'shorts/My Clip'), { recursive: true })
  writeFileSync(join(dir, 'shorts/My Clip/cut.json'), readFileSync(join(dir, 'shorts/demo/cut.json')))
  const r = cut(dir, 'lint', 'shorts/My Clip/cut.json')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /lowercase letters, digits and dashes/)
  assert.doesNotMatch(r.stderr, /at .*\.mjs:\d+/)
  assert.ok(!existsSync(join(out, 'shorts')))
})

test('yt audio picture on a Short never reads the long voice', () => {
  const { dir } = video()
  const r = spawnSync(process.execPath, [yt, 'audio', 'picture', 'shorts/demo/cut.json'], { cwd: dir, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
  assert.doesNotMatch(r.stdout + r.stderr, /voice\/long\.wav/)
})

test('approving a Short storyboard leaves the long video approval live', () => {
  const { dir } = video()
  const sb = (...a) => spawnSync(process.execPath, [yt, 'storyboard', ...a], { cwd: dir, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
  assert.equal(sb('approve', '--words', 'yes long').status, 0)
  assert.equal(sb('approve', 'shorts/demo/cut.json', '--words', 'yes short').status, 0)
  assert.match(sb('status').stdout, /approved .*"yes long"/)
  assert.match(sb('status', 'shorts/demo/cut.json').stdout, /approved .*"yes short"/)
  assert.ok(existsSync(join(dir, 'shorts/demo/storyboard/approvals.jsonl')))
})
```

If `yt storyboard approve` needs a sheet record first, write one with `writeSheetRecord(sheetRecordFile(config, file), hash)` the way `tools/storyboard/test/` does it; keep the assertions.

- [ ] **Step 2: Run them and see them fail**

Run: `cd ~/Desktop/web/youtube/yt-worktrees/shorts && node --test tools/roughcut/test/short-context.test.mjs`
Expected: FAIL (paths not under `shorts/demo`, `next-import-cut.lua`, coverage asks for scratchpad.md).

- [ ] **Step 3: Implement** the rules above.

- [ ] **Step 4: Write `docs/how-to/make-shorts.md`**: where a Short's list lives, the folder name rule, where its outputs go, that coverage is skipped and why, where its storyboard approval lives, and the commands `yt cut lint shorts/<name>/cut.json` and `yt build shorts/<name>/cut.json`. Say plainly that picking, hooks, reframing, captions, export and packaging come later. Link `docs/reference/cut-list.md`.

- [ ] **Step 5: Run the new tests and the whole suite**

Run: `cd ~/Desktop/web/youtube/yt-worktrees/shorts && node --test tools/roughcut/test/short-context.test.mjs && npm test`
Expected: PASS. The existing options-cut test in `timeline-step.test.mjs` still passes unchanged.

- [ ] **Step 6: Commit**

```bash
cd ~/Desktop/web/youtube/yt-worktrees/shorts && git add tools docs/how-to/make-shorts.md && git commit -m "yt cut, build, audio and storyboard run a Short in its own context; its own import file name, motion list and approvals"
```

---

### Task 4: The Short's cut list: schema, lint and story thresholds

**Files:**
- Modify: `schema/cut.schema.json` (top-level `short`; per beat `from`)
- Create: `tools/roughcut/lib/short-lint.mjs`
- Modify: `tools/roughcut/lib/lint.mjs:151` (`lint` takes `file = null`; calls `shortLint`)
- Modify: `tools/roughcut/cut.mjs:85` (`runLint` passes `file`, prints the new warnings)
- Modify: `tools/roughcut/lib/story.mjs:200-330` (`goalRequired`, `endOnArtifact`, `lengthSec`)
- Modify: `docs/reference/cut-list.md` (a "Shorts" section)
- Test: `tools/roughcut/test/short-lint.test.mjs`, `tools/roughcut/test/story.test.mjs`

**Interfaces:**
- Consumes: `shortOf` (Task 2), `readCut`, `cutStampOf`, `rawPlacer`, `expandHome`.
- Produces:
  - Schema: `short: { from: string (minLength 1), fromStamp: string (minLength 1), candidate?: string }`, `required: ['from', 'fromStamp']`, `additionalProperties: false`. Per beat `from: { beat: integer >= 1, label: string (minLength 1) }`, `required: ['beat', 'label']`, `additionalProperties: false`.
  - `shortLint(raw, { config, root, file, readLong = (p) => JSON.parse(fs.readFileSync(p, 'utf8')) }) -> { problems: string[], warnings: string[] }`. Every message is placed `beat N "<label>" at m:ss.s: ...` with `rawPlacer` where it is about a beat.
  - `analyzeStory` thresholds: `goalRequired` (default true), `endOnArtifact` (default false), `lengthSec` (default none).

`shortLint` rules. A list is a Short when `shortOf(file, root)` or `raw.short` is set.

Errors:
- At `shorts/<name>/cut.json` with no `short`: `a Short needs a top-level short object: { "from": "../../cut.json", "fromStamp": "<the long cut's stamp>" }`.
- `short` set but the list is not at `shorts/<name>/cut.json`: `a list with a short object must sit at shorts/<name>/cut.json`.
- `width`, `height`, `fps` not equal to `config.shorts.size` and `config.shorts.fps`: `a Short is 1080x1920 at 30 fps (config shorts); this list is <w>x<h> at <f>`.
- `short.from` does not resolve (against the list's folder) to `<root>/cut.json`, or that file is missing or not JSON: `short.from must be the long cut ../../cut.json (<reason>)`. Then skip the `from` checks.
- The long cut does not read (`readCut` throws): `the long cut ../../cut.json has problems, so the beats' from cannot be checked; run yt cut lint on it first`.
- A clip beat with no `from`: `every footage beat of a Short needs from: { "beat": <long beat number>, "label": "<its label>" }`.
- `from.beat` past the long cut's beats, or its label not the long beat's label now: `from names long beat <n> "<label>", but long beat <n> is now "<label now>"`.
- The long beat is a placeholder: `from names long beat <n>, which is a placeholder with no footage`.
- `path.resolve(root, expandHome(media[src]))` differs from the long beat's media file: `this beat plays <file>, but long beat <n> plays <file>`.
- The read span `[inSec, inSec + durSec]` is not inside the long beat's read span, with `1e-3` s slack: `this beat runs <a> to <b> s of the recording, but long beat <n> used only <c> to <d> s (a Short uses only the exact seconds the long cut used)`.
- Beat 1 without `hookEnd: true`, or any other beat with it: `the first beat is the hook: it alone has hookEnd: true`.
- Beat 1 with no `voice`: `the hook beat needs its hook line as voice`.
- Any `synthetic`: `a Short has no synthetic media (the owner reads every line, no cloned voice)`.
- `story.thresholds` in the list: `a Short takes its story thresholds from config shorts.story; remove story.thresholds`.

Warnings:
- `short.fromStamp` is not `cutStampOf({ raw: longRaw, file: longCut, root })`: `the long cut changed since this Short was planned (stamp <8 hex> then, <8 hex> now); check every from`.
- A clip beat in a portrait cut (`height > width`), Short or not: Ruling 1's line.

Story (`story.mjs`): `goal-early` "no beat has goal" is skipped when `T.goalRequired === false`. With `T.endOnArtifact`, an `ends-on-artifact` error when the last beat is not `shows: 'artifact'`: `the last beat shows <shows or nothing>; a Short ends on the artifact`. With `T.lengthSec = [min, max]`, a `length` error when the total is outside: `the cut is <m:ss.s> long; a Short runs <min> to <max> s`.

- [ ] **Step 1: Write the failing tests** in `tools/roughcut/test/short-lint.test.mjs`

Fixture: `root = tmp`, long `cut.json` with media `A: '/m/a.mp4'` and beats `[{ label: 'Hook', src: 'A', in: 10, dur: 6 }, { label: 'Fail', src: 'A', in: 30, dur: 8, pad: 1 }, { label: 'Win', src: 'A', in: 50, dur: 10, speed: 2 }, { label: 'Card', placeholder: 3 }]`. A good Short:

```js
const good = (stamp) => ({
  name: 'Fast fail', fps: 30, width: 1080, height: 1920, media: { A: '/m/a.mp4' },
  short: { from: '../../cut.json', fromStamp: stamp },
  beats: [
    { label: 'Hook', src: 'A', in: 11, dur: 4, hookEnd: true, voice: 'It failed in nine seconds flat.', from: { beat: 1, label: 'Hook' } },
    { label: 'Fail', src: 'A', in: 29, out: 37, from: { beat: 2, label: 'Fail' } },
    { label: 'Win', src: 'A', in: 52, dur: 6, from: { beat: 3, label: 'Win' } },
  ],
})
```

```js
test('a good Short lints with no problems and one reframe warning per footage beat', () => {
  const r = lint(good(stamp), { config: sc, root, file })
  assert.deepEqual(r.problems, [])
  assert.equal(r.warnings.filter(w => /no reframe yet/.test(w)).length, 3)
})

test('the exact-seconds check reads pad and out the same way readCut does', () => {
  const b = good(stamp)
  b.beats[1].in = 28.9 // the long beat starts at 29 (in 30 minus pad 1)
  assert.match(lint(b, { config: sc, root, file }).problems.join('\n'), /beat 2 "Fail" at .*runs 28\.9 to 37 s of the recording, but long beat 2 used only 29 to 38 s/)
  const w = good(stamp)
  w.beats[2].dur = 10.5
  assert.match(lint(w, { config: sc, root, file }).problems.join('\n'), /exact seconds the long cut used/)
})

test('from must name the long beat as it is now, with footage, from the same file', () => { /* label renamed, beat 4 placeholder, beat 9, src B on another file: four messages above */ })
test('the hook is the first beat, with hookEnd and a voice line', () => { /* hookEnd missing on 1; hookEnd on 2; no voice on 1 */ })
test('synthetic, story.thresholds, a landscape size or a missing short object are refused in a Short', () => { /* one assertion per message */ })
test('a short object outside shorts/<name>/ is refused', () => { /* file = root/cut.json with short set */ })
test('a moved long cut stamp is a warning, not a problem', () => {
  const r = lint(good('0'.repeat(64)), { config: sc, root, file })
  assert.deepEqual(r.problems, [])
  assert.match(r.warnings.join('\n'), /the long cut changed since this Short was planned/)
})
test('a missing or broken long cut is one plain problem, no stack trace', () => {
  rmSync(join(root, 'cut.json'))
  const p = lint(good(stamp), { config: sc, root, file }).problems
  assert.equal(p.filter(x => /short\.from must be the long cut \.\.\/\.\.\/cut\.json/.test(x)).length, 1)
  writeFileSync(join(root, 'cut.json'), '{ not json')
  assert.match(lint(good(stamp), { config: sc, root, file }).problems.join('\n'), /short\.from must be the long cut/)
  assert.doesNotMatch(lint(good(stamp), { config: sc, root, file }).problems.join('\n'), /at .*\.mjs:\d+/)
})
test('a long-video cut list lints exactly as before', () => {
  assert.deepEqual(lint(longRaw, { config: lc, root, file: join(root, 'cut.json') }), lint(longRaw, { config: lc, root }))
})
```

(`sc` = `listConfig(loadConfig(null).config, { root, file, exists: () => false })`, `lc` = `loadConfig(null).config`, `stamp = cutStampOf({ raw: longRaw, file: join(root, 'cut.json'), root })`. Write the commented tests out with the exact messages listed above.)

In `tools/roughcut/test/story.test.mjs`:

```js
test('Short thresholds: no goal beat is fine, the last beat must show the artifact, and the length must fit', () => {
  const T = { ...config.story.thresholds, ...config.shorts.story.thresholds, lengthSec: [15, 40] }
  const beats = [{ label: 'a', placeholder: 10, shows: 'process', peak: 'fail' }, { label: 'b', placeholder: 10, shows: 'artifact', peak: 'reveal' }]
  const ok = analyze({ beats }, { ...config.story, thresholds: T })
  assert.equal(ok.findings.filter(f => f.level === 'error').length, 0)
  const short = analyze({ beats: [beats[0]] }, { ...config.story, thresholds: T })
  assert.ok(short.findings.some(f => f.rule === 'ends-on-artifact' && f.level === 'error'))
  assert.ok(short.findings.some(f => f.rule === 'length' && /a Short runs 15 to 40 s/.test(f.detail)))
  assert.ok(analyze({ beats }, { ...config.story }).findings.some(f => f.rule === 'goal-early' && f.level === 'error'), 'the long video still needs a goal beat')
})
```

- [ ] **Step 2: Run them and see them fail**

Run: `cd ~/Desktop/web/youtube/yt-worktrees/shorts && node --test tools/roughcut/test/short-lint.test.mjs tools/roughcut/test/story.test.mjs`
Expected: FAIL (schema refuses `short` and `from`; no `shortLint`).

- [ ] **Step 3: Implement** the schema properties, `short-lint.mjs`, the `lint` hook (`const s = shortLint(raw, { config, root, file }); problems.push(...s.problems); warnings.push(...s.warnings)`, only when `root` is given) and the three story thresholds.

- [ ] **Step 4: Add the "Shorts" section to `docs/reference/cut-list.md`**: the `short` object, per-beat `from`, the hook beat, what is refused, the warnings, the Shorts thresholds, with one small example list.

- [ ] **Step 5: Run the tests and the whole suite**

Run: `cd ~/Desktop/web/youtube/yt-worktrees/shorts && node --test tools/roughcut/test/short-lint.test.mjs tools/roughcut/test/story.test.mjs && npm test`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
cd ~/Desktop/web/youtube/yt-worktrees/shorts && git add schema/cut.schema.json tools/roughcut docs/reference/cut-list.md && git commit -m "Short cut lists: the short object, per-beat from with the exact-seconds check, the hook beat, Shorts story thresholds"
```

---

### Task 5: The preview at the cut's aspect

**Files:**
- Modify: `tools/roughcut/preview.mjs:72-121` (`preview`)
- Modify: `tools/roughcut/cut.mjs:212-232` (the `--height` help line only: "the short side")
- Test: `tools/roughcut/test/preview-size.test.mjs`, the existing `tools/roughcut/test/preview-draft.test.mjs`

**Interfaces:**
- Produces: `previewSize({ width, height }, side = 1080) -> { width, height }` exported from `preview.mjs`. Landscape (`width >= height`): `{ width: Math.round(side * 16 / 9 / 2) * 2, height: side }`, today's formula. Portrait: `{ width: side, height: Math.round(side * height / width / 2) * 2 }`.
- `preview()` keeps its `height` option; it is the short side. The label font is `Math.round(side / 54)` as today. The segment key gets `'portrait', w, h` appended only for a portrait cut, so landscape keys stay the same.

- [ ] **Step 1: Write the failing tests** in `tools/roughcut/test/preview-size.test.mjs`

```js
test('a landscape cut keeps the 16:9 preview size it always had', () => {
  assert.deepEqual(previewSize({ width: 3840, height: 2160 }), { width: 1920, height: 1080 })
  assert.deepEqual(previewSize({ width: 1440, height: 1080 }), { width: 1920, height: 1080 })
  assert.deepEqual(previewSize({ width: 3840, height: 2160 }, 720), { width: 1280, height: 720 })
})

test('a portrait cut previews at its own aspect, 1080 wide', () => {
  assert.deepEqual(previewSize({ width: 1080, height: 1920 }), { width: 1080, height: 1920 })
  assert.deepEqual(previewSize({ width: 1080, height: 1920 }, 540), { width: 540, height: 960 })
})

test('a portrait preview file is 1080x1920 and its parts are not shared with a landscape preview', { skip: !has('ffmpeg') && 'no ffmpeg', timeout: 120000 }, () => {
  // a 320x180 clip, one 2 s beat; the same beat in a 1080x1920 cut and a 3840x2160 cut, in two output folders
  // assert: ffprobe of the portrait dest gives width 1080, height 1920; the two runs' part keys differ
})
```

Write the third test with the ffmpeg runner the golden test uses (`tools/roughcut/test/preview-draft.test.mjs`) and `ffprobe -show_entries stream=width,height`.

- [ ] **Step 2: Run them and see them fail**

Run: `cd ~/Desktop/web/youtube/yt-worktrees/shorts && node --test tools/roughcut/test/preview-size.test.mjs`
Expected: FAIL (`previewSize` is not exported).

- [ ] **Step 3: Implement**: `preview.mjs:79` becomes `const { width, height: h } = previewSize(cut, height)`; use `h` for the scale, pad and output height; add the portrait key tail at `:111`.

- [ ] **Step 4: Run the new test and the golden test**

Run: `cd ~/Desktop/web/youtube/yt-worktrees/shorts && node --test tools/roughcut/test/preview-size.test.mjs tools/roughcut/test/preview-draft.test.mjs`
Expected: PASS, with "with no new options the ffmpeg calls equal the golden file" passing unchanged.

- [ ] **Step 5: Commit**

```bash
cd ~/Desktop/web/youtube/yt-worktrees/shorts && git add tools/roughcut && git commit -m "The preview takes the cut's aspect: a 9:16 cut previews at 1080x1920, a 16:9 cut as before"
```

---

### Task 6: QA reads frames at the cut's aspect

**Files:**
- Modify: `tools/roughcut/lib/qa-config.mjs` (add `readSize`, `qaForFrame`)
- Modify: `tools/roughcut/qa.mjs:238-242` (`collect`: `th` from `qaForFrame(config.qa, frame)`), `:143-176` (`beatClip`, `hiResMoves`, `frameDrops` read renders at the frame's aspect, sources at 480x270), `:768` (SSIM size), `:827-835` (skip the reference-strip check on a portrait frame), `:883` and `:888` (marks and glyph reads with `th.marks.markW/markH` and `readSize({ w: 1280, h: 720 }, frame)`)
- Modify: `tools/roughcut/lib/qa-pixels.mjs:131-145` (`ssim`, `ssimPooled` take `size = { w: 960, h: 540 }`)
- Test: `tools/roughcut/test/qa-read-size.test.mjs`

**Interfaces:**
- Produces:
  - `readSize({ w, h }, frame: { width, height }) -> { w, h }`: a landscape frame (`width >= height`) returns `{ w, h }` unchanged. A portrait frame returns `{ w: Math.round(long * width / height / 2) * 2, h: long }` with `long = Math.max(w, h)`.
  - `qaForFrame(qa, frame) -> qa`: a copy with these pairs reshaped by `readSize`: `edgeText`, `emptyStart`, `emptyEnd`, `height`, `backdrop`, `underline`, `sound` (`w`/`h`), `inBeat` (`grayW`/`grayH`), `marks` (`markW`/`markH`). `look.refW/refH` are not reshaped (Ruling 9). A 16:9 frame returns an object `deepEqual` to `qa`.
  - `ssim(a, b, size?)`, `ssimPooled(a, b, size?)`.

- [ ] **Step 1: Write the failing tests** in `tools/roughcut/test/qa-read-size.test.mjs`

```js
const qa = loadConfig(null).config.qa

test('a 16:9 cut reads every frame at exactly the configured size', () => {
  assert.deepEqual(qaForFrame(qa, { width: 3840, height: 2160 }), qa)
  assert.deepEqual(readSize({ w: 960, h: 540 }, { width: 1920, height: 1080 }), { w: 960, h: 540 })
})

test('a 9:16 cut reads at 9:16 with the same long side', () => {
  const p = qaForFrame(qa, { width: 1080, height: 1920 })
  assert.deepEqual([p.edgeText.w, p.edgeText.h], [270, 480])
  assert.deepEqual([p.underline.w, p.underline.h], [540, 960])
  assert.deepEqual([p.inBeat.grayW, p.inBeat.grayH], [90, 160])
  assert.deepEqual([p.marks.markW, p.marks.markH], [360, 640])
  assert.deepEqual([p.sound.w, p.sound.h], [136, 240])
  assert.deepEqual([p.look.refW, p.look.refH], [qa.look.refW, qa.look.refH])
  assert.deepEqual([qa.edgeText.w, qa.edgeText.h], [480, 270], 'the config itself is not changed')
})

test('ssim scales both images to the size it is given', () => {
  assert.match(ssimArgs('a.jpg', 'b.jpg', { w: 540, h: 960 }).join(' '), /scale=540:960.*scale=540:960/)
  assert.match(ssimArgs('a.jpg', 'b.jpg').join(' '), /scale=960:540.*scale=960:540/)
})

test('a 1080x1920 preview with text near the top edge is read upright, not squashed', { skip: !has('ffmpeg') && 'no ffmpeg', timeout: 120000 }, () => {
  // make a 1080x1920 frame with one white text block in the top 3% (ffmpeg drawbox), read it with rgbFrame at qaForFrame(...).edgeText,
  // assert the edge ink found sits on the top edge (edgeInk from lib/qa-*.mjs, as qa.mjs:844 calls it) and that the frame read is 270x480
})
```

Export `ssimArgs` from `qa-pixels.mjs` for the third test. Use the helpers the existing `qa-pooled.test.mjs` and `qa-extra.test.mjs` use for frames.

- [ ] **Step 2: Run them and see them fail**

Run: `cd ~/Desktop/web/youtube/yt-worktrees/shorts && node --test tools/roughcut/test/qa-read-size.test.mjs`
Expected: FAIL.

- [ ] **Step 3: Implement** as listed in Files. `beatClip(b, pick, cut, w, h, fps, from = 0, len = b.len, frame = null)` reads `pick.file` at `readSize({ w, h }, frame)` when `frame` is given and the source recording at `w`x`h`. Leave `qa.mjs:195` (`bandOnScreen`'s fallback) as is: its one caller passes `frame`.

- [ ] **Step 4: Run the new tests and the QA suite**

Run: `cd ~/Desktop/web/youtube/yt-worktrees/shorts && node --test tools/roughcut/test/qa-read-size.test.mjs && node --test tools/roughcut/test/qa*.test.mjs`
Expected: PASS, every existing QA test unchanged.

- [ ] **Step 5: Commit**

```bash
cd ~/Desktop/web/youtube/yt-worktrees/shorts && git add tools/roughcut && git commit -m "QA reads previews and renders at the cut's aspect; a 16:9 cut reads exactly as before"
```

---

### Task 7: A Short's vertical timeline in Resolve

Starts only after Task 1's live check passed.

**Files:**
- Modify: `tools/roughcut/build-timeline.mjs:291` (timeline name), `:304-320` (hand-off with size; `last-timeline.json` for a Short), `:334-335` (the Resolve line)
- Modify: `tools/roughcut/lib/resolve.mjs` (`ONCE_IMPORT`; `importFile` takes `width`, `height`)
- Modify: `tools/roughcut/resolve/yt_import.lua:13-31` (the once file), `:48-51` (size check and set), `:70` (log `width`, `height`, `size_set`)
- Modify: `tools/roughcut/lib/resolve-click.mjs` (`parseReport` reads `width`, `height`, `size_set`; `judgeReport(r, { expected, size })`; `runResolve` passes `spec.size`)
- Modify: `tools/roughcut/lib/resolve-task.mjs` (`installedScriptText(config, home)`)
- Modify: `tools/roughcut/build.mjs:213-239` (the closure becomes the exported `importStep`)
- Modify: `docs/how-to/import-into-resolve.md`, `docs/how-to/make-shorts.md`
- Test: `tools/roughcut/test/short-import.test.mjs`, `tools/roughcut/test/resolve.test.mjs`, `tools/roughcut/test/build.test.mjs`

**Interfaces:**
- Consumes: `config.short` (Task 2), `importFileName` (Task 3).
- Produces:
  - `ONCE_IMPORT = 'next-import-once.lua'` in `lib/resolve.mjs`.
  - `timelineNameFor({ cut, config, now, readLong = (p) => JSON.parse(fs.readFileSync(p, 'utf8')) }) -> string`: `${cut.name} ${stamp}` for a non-Short; `${longName} short ${config.short.name} ${stamp}` for a Short, `longName` from `config.short.longCut`'s `name`, falling back to `cut.name` when it cannot be read.
  - `importFile({ ..., width = null, height = null })` writes `width = <n>, height = <n>,` (or `nil`).
  - `parseReport` adds `width`, `height` (numbers or null) and `sizeSet`. `judgeReport(r, { expected, size: { width, height } | null })` adds `Resolve made the timeline <w>x<h>, not <W>x<H>` when both report numbers exist and differ.
  - `installedScriptText(config, home = os.homedir()) -> string | null`: the installed `<scriptName>.lua`, from the same folder `installMenuScript` picks.
  - `importStep({ file, root, config, mineText, log }, { run = runResolve, machineFor = machine, installed = () => (fs.existsSync(INSTALLED) ? fs.readFileSync(INSTALLED, 'utf8').trim() : null), scriptText = () => installedScriptText(config) }) -> Promise<{ ok, output, notes? }>`, exported from `build.mjs`.

`importStep` rules:
- Not the main cut and not a Short: refuse as today (`build.mjs:218-222` text unchanged).
- Main cut: remove a leftover `<outputBase>/next-import-once.lua`, then exactly today's flow.
- Short: refuse when `scriptText()` is null or does not contain `next-import-once.lua`: `the installed Resolve script cannot import a Short yet: run yt cut install-resolve, then restart Resolve once`. `checkHandoff` compares the installed path with `<outputBase>/next-import.lua`. Write `mineText` to the once file, then `run(...)` with `size: { width: cut width, height: cut height }`, and in `finally` remove the once file. Never write `next-import.lua`. On success `markTimelineImported(config, ...)` (the Short's record).

`yt_import.lua` rules: before `dofile(nextImport)`, if `dir .. "/next-import-once.lua"` exists, `spec = dofile(once)` and `os.remove(once)`; else as today. After import, read `timelineResolutionWidth`/`Height`; if `spec.width` is set and either differs, set `useCustomSettings` `"1"` and the two sizes, log `size_set=yes` (`failed` when a call returns false), else `size_set=no`; log the final `width` and `height`.

- [ ] **Step 1: Write the failing tests** in `tools/roughcut/test/short-import.test.mjs`

```js
test('a Short timeline is named after the long cut, the Short and the build time', () => {
  const now = new Date(2026, 10, 16, 14, 5)
  const config = { short: { name: 'fast-fail', longCut: '/v/cut.json' } }
  assert.equal(timelineNameFor({ cut: { name: 'Fast fail' }, config, now, readLong: () => ({ name: 'NES rebuild' }) }), 'NES rebuild short fast-fail 2026-11-16 14:05')
  assert.equal(timelineNameFor({ cut: { name: 'Fast fail' }, config, now, readLong: () => { throw new Error('gone') } }), 'Fast fail short fast-fail 2026-11-16 14:05')
  assert.equal(timelineNameFor({ cut: { name: 'NES rebuild' }, config: {}, now }), 'NES rebuild 2026-11-16 14:05')
})

test('a Short import clicks through the once file and never writes next-import.lua', async () => {
  // tmp outputBase with next-import.lua = 'LONG'; config = listConfig(...) for shorts/demo; installed path = <outputBase>/next-import.lua
  // run: a fake that records whether <outputBase>/next-import-once.lua exists and its text when called, and returns { ok: true, output: 'ok' }
  // assert: during run the once file held mineText; after, it is gone; next-import.lua is still 'LONG'; run got size { width: 1080, height: 1920 }
})

test('a failed Short click leaves no once file behind and the long import untouched', async () => {
  // run returns { ok: false, output: 'not running' }: once file gone, next-import.lua still 'LONG'
  // run throws: the same
})

test('an installed menu script that predates the once file refuses a Short import and writes nothing', async () => {
  // scriptText: () => 'local nextImport = ...' (no once file name): ok false, output matches /run yt cut install-resolve, then restart Resolve once/,
  // run never called, no once file, next-import.lua still 'LONG'
})

test('a long-video import removes a leftover once file before its click', async () => {
  // a stale <outputBase>/next-import-once.lua: after importStep for cut.json it is gone and run was called
})

test('options and test cuts are still refused, as before', async () => { /* options.json: ok false, the old message */ })

test('a Short build writes its own last-timeline.json and leaves the long record alone', { skip: ..., timeout: 120000 }, () => {
  // video() from timeline-step.test.mjs plus shorts/demo/cut.json at 1080x1920 over the 320x180 clip
  // yt cut timeline, then yt cut timeline shorts/demo/cut.json
  // assert: <out>/build/last-timeline.json timelineName has no " short "; <out>/shorts/demo/build/last-timeline.json timelineName matches / short demo \d{4}-/
  // assert: next-import.lua is the long one (byte compare before and after), next-import-short-demo.lua has width = 1080, height = 1920
  //         and masterPreset = "yt master" (the same master bus preset as the long video, spec section 9)
  // assert: <out>/shorts/demo/cut.fcpxml contains width="1080" height="1920"
})
```

In `tools/roughcut/test/resolve.test.mjs`, with the `hookRun` style fake (add `GetSetting`/`SetSetting` to its `tl`):

```js
test('import: a timeline that took the project size is set to the hand-off size and logged', { skip: !hasLua && 'no luajit' }, () => {
  // GetSetting gives 3840/2160 until SetSetting; spec width 1080 height 1920
  // report has size_set=yes, width=1080, height=1920
})
test('import: the once file wins over next-import.lua and is deleted; next-import.lua stays', { skip: !hasLua && 'no luajit' }, () => {
  // both files present with different timelineName; the import uses the once one; once file gone after; next-import.lua unchanged
})
test('import: no once file imports next-import.lua as before', { skip: !hasLua && 'no luajit' }, () => {})
```

In `tools/roughcut/test/build.test.mjs`:

```js
test('the report size is judged against the build: a wrong size fails, no size line is fine', () => {
  const r = parseReport('timeline=T\nitems=1\noffline=0\nmarkers=2 of 2\nwidth=3840\nheight=2160\n')
  assert.match(judgeReport(r, { expected: 'T', size: { width: 1080, height: 1920 } }).join(), /3840x2160, not 1080x1920/)
  assert.deepEqual(judgeReport(parseReport('timeline=T\nitems=1\noffline=0\nmarkers=2 of 2\n'), { expected: 'T', size: { width: 1080, height: 1920 } }), [])
})
```

- [ ] **Step 2: Run them and see them fail**

Run: `cd ~/Desktop/web/youtube/yt-worktrees/shorts && node --test tools/roughcut/test/short-import.test.mjs tools/roughcut/test/resolve.test.mjs tools/roughcut/test/build.test.mjs`
Expected: FAIL.

- [ ] **Step 3: Implement** the interfaces and rules above. In `build-timeline.mjs` the `last-timeline.json` condition becomes `path.basename(handoff) === 'next-import.lua' || config.short`, and the Resolve line for a Short says `Resolve: yt build --resolve imports it into the project "<project>" through the menu script; next-import.lua is left alone`.

- [ ] **Step 4: Update the docs**: `import-into-resolve.md` gets the once file, the size line in the report, and the one-time `yt cut install-resolve` plus Resolve restart after this change. `make-shorts.md` gets the timeline name and `yt build shorts/<name>/cut.json --resolve`.

- [ ] **Step 5: Run the tests and the whole suite**

Run: `cd ~/Desktop/web/youtube/yt-worktrees/shorts && node --test tools/roughcut/test/short-import.test.mjs tools/roughcut/test/resolve.test.mjs tools/roughcut/test/build.test.mjs tools/roughcut/test/resolve-guard.test.mjs && npm test`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
cd ~/Desktop/web/youtube/yt-worktrees/shorts && git add tools/roughcut docs/how-to && git commit -m "yt build --resolve imports a Short as a vertical timeline through a one-time import file; the long import is never touched"
```

---

### Task 8: Prune keeps the newest timelines per list

**Files:**
- Modify: `tools/roughcut/lib/prune.mjs:55-88` (`planPrune`), `:93-107` (`formatPlan`)
- Modify: `tools/roughcut/prune-resolve.mjs` (pass `shortNames`)
- Test: `tools/roughcut/test/prune.test.mjs`

**Interfaces:**
- Produces:
  - `listOf(name: string, shortNames: string[]) -> string`: `short:<n>` when the timeline name ends with ` short <n> YYYY-MM-DD HH:MM` and `<n>` is in `shortNames`, else `main`. A long cut whose own name holds the word "short" stays `main`.
  - `planPrune(inv, { ..., shortNames = [] })` keeps the newest `keepNewest` per list (today's order rule inside each list) plus the open timeline. With `shortNames` empty it behaves exactly as today.
  - `formatPlan` adds `[<list>]` after each keep and drop row when the plan holds more than one list.
  - `prune-resolve.mjs` passes `shortNames`: the folders under `<root>/shorts/` that hold a `cut.json`, or `[]`.

- [ ] **Step 1: Write the failing tests** in `tools/roughcut/test/prune.test.mjs`

```js
const t = (uid, name) => ({ uid, name, clips: [] })

test('three Short builds do not push the long video timelines out', () => {
  const inv = { project: 'p', current: null, clips: [], timelines: [
    t('l1', 'NES 2026-11-10 10:00'), t('l2', 'NES 2026-11-11 10:00'), t('l3', 'NES 2026-11-12 10:00'), t('l4', 'NES 2026-11-09 10:00'),
    t('a1', 'NES short fast-fail 2026-11-16 10:00'), t('a2', 'NES short fast-fail 2026-11-16 11:00'),
    t('b1', 'NES short sprite 2026-11-16 12:00'), t('c1', 'NES short demo 2026-11-16 13:00'),
  ] }
  const plan = planPrune(inv, { keepNewest: 3, shortNames: ['fast-fail', 'sprite', 'demo'] })
  assert.deepEqual(plan.keep.map(x => x.uid).sort(), ['a1', 'a2', 'b1', 'c1', 'l1', 'l2', 'l3'])
  assert.deepEqual(plan.drop.map(x => x.uid), ['l4'])
})

test('per list: the newest N of one Short stay and its older ones go', () => {
  const inv = { project: 'p', current: null, clips: [], timelines: [
    t('l1', 'NES 2026-11-10 10:00'),
    t('d1', 'NES short demo 2026-11-16 10:00'), t('d2', 'NES short demo 2026-11-16 11:00'), t('d3', 'NES short demo 2026-11-16 12:00'), t('d4', 'NES short demo 2026-11-16 13:00'),
  ] }
  const plan = planPrune(inv, { keepNewest: 2, shortNames: ['demo'] })
  assert.deepEqual(plan.keep.map(x => x.uid).sort(), ['d3', 'd4', 'l1'])
  assert.deepEqual(plan.drop.map(x => x.uid).sort(), ['d1', 'd2'])
})

test('a long cut whose name has the word short in it is still the main list', () => {
  assert.equal(listOf('My short film 2026-11-16 10:00', ['demo']), 'main')
  assert.equal(listOf('NES short demo 2026-11-16 10:00', ['demo']), 'short:demo')
  assert.equal(listOf('NES short demo 2026-11-16 10:00', []), 'main')
})
```

- [ ] **Step 2: Run them and see them fail**

Run: `cd ~/Desktop/web/youtube/yt-worktrees/shorts && node --test tools/roughcut/test/prune.test.mjs`
Expected: FAIL (`listOf` is not exported; l2 or l3 dropped).

- [ ] **Step 3: Implement** `listOf`, the per-list keep in `planPrune`, the `formatPlan` tag and the `prune-resolve.mjs` argument.

- [ ] **Step 4: Run the tests**

Run: `cd ~/Desktop/web/youtube/yt-worktrees/shorts && node --test tools/roughcut/test/prune.test.mjs`
Expected: PASS, the old prune tests unchanged.

- [ ] **Step 5: Commit**

```bash
cd ~/Desktop/web/youtube/yt-worktrees/shorts && git add tools/roughcut && git commit -m "Prune keeps the newest timelines per list, so Short builds never push the long video's timelines out"
```

---

### Task 9: End to end: a long build and a Short build side by side

**Files:**
- Create: `tools/roughcut/test/short-e2e.test.mjs`

**Interfaces:**
- Consumes: everything above, through the `yt` command only.

- [ ] **Step 1: Write the test**

One tiny video folder (the `video()` pattern of `timeline-step.test.mjs`): a 320x180 clip, a long `cut.json` of three 2 s beats, `shorts/demo/cut.json` (1080x1920, 30 fps, two beats with `from`, a valid `short` with the real stamp, `hookEnd` and a voice line on beat 1). Steps, in order, each through `yt cut ...` with `YT_PROJECT: ''`:

1. Long: `timeline`, then `preview`. Snapshot `sha256` and `mtimeMs` of every file under `<out>` (excluding `<out>/shorts/`) and of `<outputBase>/next-import.lua`.
2. Short: `lint shorts/demo/cut.json`, `timeline shorts/demo/cut.json`, `preview shorts/demo/cut.json`.

Assert:
- Every snapshotted file has the same hash and mtime.
- `<outputBase>/next-import-short-demo.lua` exists; no `next-import-cut.lua` exists.
- `<out>/shorts/demo/cut.fcpxml` and `<out>/shorts/demo/preview/cut.mp4` exist; ffprobe of the preview gives 1080x1920.
- The Short's lint exit code is 0 and it printed the reframe warnings.
- No file under `<out>/shorts/demo/` names `voice/long.wav` (set `voice.file` in `video.json` to a path that does not exist, so a leak would show up as text).

Skip with the same `ffmpeg` and DTD skips as `timeline-step.test.mjs`.

- [ ] **Step 2: Run it**

Run: `cd ~/Desktop/web/youtube/yt-worktrees/shorts && node --test tools/roughcut/test/short-e2e.test.mjs`
Expected: PASS. If it fails, the failure is a real leak between the two builds: fix the cause in the task that owns it, not in the test.

- [ ] **Step 3: Run the whole suite and the text checks**

Run: `cd ~/Desktop/web/youtube/yt-worktrees/shorts && npm test`
Expected: PASS. The commit hook then checks the banned vendor words and em-dashes in what is staged; fix any line it names.

- [ ] **Step 4: Commit**

```bash
cd ~/Desktop/web/youtube/yt-worktrees/shorts && git add tools/roughcut/test/short-e2e.test.mjs && git commit -m "End to end: a Short build next to the long build changes none of the long video's files"
```

- [ ] **Step 5: Report** to the lead in the owner's short format: what changed, the test count and result, that the owner must run `yt cut install-resolve` once and restart Resolve before the first `yt build shorts/<name>/cut.json --resolve`, and what plan 2 inherits (Ruling 1, Ruling 9's list).

---

## Resolve check result

2026-11-16, run by the lead on the owner's Resolve, yt-smoke project:

```
ok   resolve smoke vertical: vertical 1080x1920 at 30 fps imported (kept the XML's size) and rendered at 30 fps
```

Report: `v_timeline=yt smoke vertical 2026-11-16 20:46:01`, `v_fps=30`, `v_size_set=no`, `v_render=done`. The landscape line failed the new name check on that run (its fixture sat in the cache folder Resolve cannot read); the fixture moved to `~/Movies/yt/resolve-smoke/` and the lead reruns it.


---

# Plan 2: reframe, the Shorts kit and the Short scene

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task by task, as one builder keeping a ledger (`.superpowers/sdd/plan2/progress.md`), then one fresh review of the whole branch at the end. Steps use checkbox (`- [ ]`) syntax for tracking.

**Revised 2026-11-17** after the owner withdrew the look sheet yes ("looks awful") and approved the revised spec ("yes to all three, go"). Tasks 1 to 4, 6, 9 and 12 are done and stay as written. Tasks 5 and 7 are done; their revisions are Tasks 18 and 7b. Task 8's look sheet is replaced. Tasks 10, 11 and 13 are revised in place. Tasks 14 to 20 are new. Build order: 14, 15, 16, 17, 18, 19, 7b, 10, 11, 8, 20, 13.

**Goal:** Every beat of a Short fills the 1080x1920 frame from real recordings, a style-free motion kit draws the designed parts in the video's own `shorts.style`, one `Short` scene per Short renders once and the timeline cuts it into one clip per beat, captions sit in the kit's word slot, and QA holds every Short to the phone safe zone and the Shorts rules.

**Architecture:** Reframing is the Focus shot with a different `fit` (Tasks 1 to 4, done). The kit lives in `tools/motion/hf/_shorts/` (HTML pieces with `data-frames`, the way the ep1 drafts were built) and `tools/motion/lib/short-*.mjs` (pure maths and the style). It holds mechanics only: geometry and limits come from config `shorts.kit`, every look decision from the video's `shorts.style`, and with no style a Short build refuses. The `Short` scene (`tools/motion/hf/Short/scene.mjs`) composes the kit pieces per beat from the single `Short` shot of `shorts/<name>/motion.json`, draws footage from each beat's vertical render, renders once per build, and `yt cut timeline --focus` plays it beat by beat. Every render takes one shared render lock, and the renderer's own ffmpeg is capped at 6 threads.

**Tech Stack:** Node 22 ESM (`.mjs`), `node:test` with `node:assert/strict`, ajv schemas in `schema/`, HyperFrames 0.9.40 (pinned in `tools/motion/package.json`), ffmpeg and ffprobe, the on-device OCR helper (tests use `tools/roughcut/test/fixtures/fake-ocr.mjs` through `YT_OCR_BIN`).

**Spec:** `workspace/features/shorts/spec.md` (owner-approved 2026-11-16, revised and approved 2026-11-17), sections 2, 3, 4, 5, 7, 8, "Drafting a Short with the kit", Config and the settled list. Plan 1 above is merged; this plan inherits its Rulings 1, 9, 10 and 13.

## Global Constraints

- Every footage beat of a portrait cut fills the 1080x1920 frame with `frame` (follow, crop or stack). A footage beat with no `frame` is a lint error. `frame` on a landscape cut is an error.
- Footage reach (owner, 2026-11-17): a Short beat may play more of the same recording or another real recording of the same moment. `src` is an original recording or a render from real code; a beat outside its `from` beat's span carries `reach: { moment }`; the beats keep real order (`from` never goes backwards). No fact the long video did not show.
- Safe box: x 65 to 888, y 290 to 1250 of 1080x1920. Type column x 68 to 886. Both from config `shorts`, never literals in scene or QA code. The caption band (y 700 to 1000) is dropped: captions sit in the kit's word slot.
- No one channel style for Shorts. The kit holds mechanics only. Face, weights, advance, palette roles, backdrop, entrance and exit, motion vocabulary and caption treatment come from the video's `shorts.style`. `config/defaults.json` has no style. A Short build refuses without one and says how to get one. Tests use fixture styles. ep1's look (Martian Mono, #ffd60a, #3ad6ff, the stepped entrance) may be a test fixture, never a default.
- Upscale: a window shown at more than 1.25x is a warning, above 1.5x an error (config `shorts.reframe`).
- Nothing read under 36 px. 0 to 3 words of designed text per frame. No label chips, no source or date captions. No idle drift on a hold. Frame 0 already moving with the hook half built. Something lands within 0.5 s of each beat.
- A depth move needs a cause and counts against `motion.transitions.budget`. A repeated spine move counts once.
- Card and Lines leave the Shorts drafting menu (their code stays).
- Captions only from the owner's real voice, one word per chunk by default, at most 3, in the word slot, skipping the words the type column shows.
- A landscape cut renders, captions and checks byte for byte as before.
- Privacy patches are solid colour, placed on the source before the crop. The privacy QA rules and the final leak scan run on the vertical render.
- Heavy jobs: before any render, full test run or ffmpeg encode, check `yt rec status` (OBS not recording) and `pgrep -fl 'ffmpeg|hyperframes|chrome-headless'`, take the shared render lock, run under `taskpolicy -c background`, ffmpeg `-threads 6`, `YT_TEST_JOBS=4`. Drafts at 540x960. Review copies at constant 12 Mbps.
- Never touch the repo's `sample/` folder or its outputs, or any other video folder. Never commit the ep1 draft builders or their content as-is (`~/Movies/yt/_stage-sheet/`); port their mechanics only.
- Tests: `node:test`, files under `tools/<tool>/test/`. One file: `node --test <file>`. All: `YT_TEST_JOBS=4 taskpolicy -c background npm test`. Real-render tests skip when ffmpeg or the HyperFrames engine is missing.
- Text rules for everything committed: no em-dashes, no AI vendor or model names, no instructions filename, plain short sentences. Commit messages plain, no attribution or co-author lines. Commits on `feature/shorts` are pre-approved. Never push, never merge.
- Docs change in the same commit as the code they describe (`docs/how-to/make-shorts.md`, `docs/reference/cut-list.md`, `commands/shorts.md`).

## Rulings (plan 2; gaps and conflicts in the spec, decided here; the owner can overturn any)

1. **How a reframe is drawn.** The Focus scene is not changed for follow and crop. `fit` becomes the whole recording laid out at the scale that makes the window fill the view (`fillFit`), and each sample's camera is a pan with `s: 1`. The browser then draws the recording at its final size, never a small picture scaled up by CSS. Task 3 proves the sharpness against an ffmpeg crop.
2. **`frame` rects are in recording pixels**, like `screens.crop`. Focus subtracts a `screens.crop` offset itself.
3. **Follow window size.** The largest window of the view's aspect the recording holds, narrowed until the target's OCR line box reaches `shorts.reframe.minTextPx` on the frame, but never past `upscaleWarn`. `frame.zoom` (1 to 3) overrides. The target sits at the anchor: the safe box centre on a full frame, the panel centre on a stack panel. The window holds while the target centre stays inside the dead zone (`shorts.reframe.deadZone`, fractions of the window around the anchor) and its box stays inside the window; otherwise it re-anchors, using Focus's existing move (the last 0.2 s before the sample, eased out).
4. **Stack panels.** The beat's own `src`, `in`, `dur`, `from`, `fx` and `ownSound` are the top panel, the result. `frame.bottom` carries its own `src`, `in` and (in a Short) `from`, and plays muted. Both panels need `crop` or `follow`; a bottom `follow` names its own `target`. The spec's `{ src, in }` on `top` is dropped because the beat already has them.
5. **Pixel art and upscaling.** A source with `screens[src].sharp` is exempt from the upscale limits (nearest-neighbour scaling is how pixel art is shown). QA prints a note instead.
6. **Casts are footage in this plan.** A cast beat reframes its existing mp4 like any recording. Re-rendering a cast at a larger font needs a cast-aware `from` check and is left for later; the upscale and text-size rules guard the result.
7. **Portrait Card and Lines** have no heading and hold 0 to 3 words in total. The 06 devices (dot leader, F row, owner mark, section rules) are refused in a portrait cut.
8. **No captions over a Card or Lines beat.** The card's words are the frame's text, which keeps the 0 to 3 words rule. Words said there are left out of the captions (and reported).
9. **The emphasised word** is a new beat field, `emphasis`: one word of the beat's voice line. Its caption chunk draws that word in the accent. Lint refuses an `emphasis` that is not in the line.
10. **Caption card placement.** Centred on x 540 and at most `2 * (safeBox.x1 - 540)` = 696 px wide, so it never passes the safe box's right edge; a longer chunk wraps (at most 2 rows). Vertically centred in the caption band.
11. **Caption files of a Short.** `yt audio captions` on a Short writes `shorts/<name>/captions.srt` (chunks, for Resolve and reading) and `shorts/<name>/captions.json` (`{ cues: [{ start, end, words: [{ text, accent }] }] }`), which the overlay draws. The first chunk starts at 0 when the first word starts within 0.3 s.
12. **Build order of a portrait cut:** focus before honesty, because honesty reads the vertical renders. A landscape cut keeps today's order.
13. **A portrait footage beat with no vertical render fails the picture check** (it cannot be checked), with the fix `run yt cut focus`.
14. **Short drafts are half size, 540x960** (spec section 7), and the draft source copies are half size too. A landscape draft stays a third.
15. **QA plan thresholds in pixels** (`qa.plan.*Px`) scale by `max(width, height) / 3840` of the cut's frame: 0.5 on 1080x1920, 1 on 3840x2160.
16. **Minimum text height: 36 px**, the OCR line box on the 1080x1920 frame. Provisional: about 2.5 mm on a 6.1 inch phone held full screen, near iOS body text. The look sheet's phone page settles it.
17. **Stack "same moment" check.** Each panel's real start is its container `creation_time` plus `in`. More than `shorts.reframe.stackSyncSec` (2 s) apart is a warning; a day-only date cannot tell, which is a warning too. `frame.apart: "<why>"` turns either into a note.
18. **Voice rules before the voice exists.** `shorts-voice-start` and the text half of `shorts-first-frame` warn "no voice yet" while the Short has no reading (plan 3 makes it), and are errors with `--final`.
19. **`shorts-no-synthetic`** reads the reading's piece list, `shorts/<name>/voice.json` (`{ pieces: [{ file }] }`), which plan 3's `yt shorts voice` writes, plus the clone sidecar of `voice.file` itself (`sidecarFor` in `tools/voice/lib/clone.mjs`). That file shape is the interface plan 3 must keep.
20. **Plan 1's deferred minors, all taken** (Task 13): `shortOf` compares real paths (a symlinked `YT_PROJECT` works), `yt cut <cmd>` with no list inside `shorts/<name>/` takes that Short's `cut.json`, and relative media paths resolve against the video root everywhere (`readCut` takes `root`).
21. **The look sheet** is built from a portrait list in the sheet's own folder (not a Short, so no `from` checks), over real recordings of the NES video read in place. Its caption words are one real sentence of that video's voiceover, timed evenly, since no Short reading exists yet. The sheet is for the owner's eyes only.

22. **Footage reach in lint** (Task 14). A span is "outside" its `from` beat when its media file differs from the long beat's or its seconds run past the long beat's. Then it needs `reach: { "moment": "<one line>" }`; a stack bottom carries its own `reach`. "An original recording or a render from real code" is the media origin rule of Task 12 (under `config.paths.raw` or the output folder), now also a lint error for a Short. Real order: the `from.beat` of the footage beats never goes down from one Short beat to the next (equal is fine).
23. **The style lives in video.json `shorts.style`** and is checked by `schema/short-style.schema.json` (referenced from `video.schema.json`). Shape: `name`, `why`, `face { family, weight, advance, lineBox, capsOffset, stretch? }`, `palette { stage, ink, dim, accent, panel, line, pass, fail }` (each `#rrggbb`, one meaning each), `backdrop { centre, edge }`, `entrance` (`slam` or `set`), `exit` (`climb` or `cut`), `motion { clockFps, enterSec, exitSec, depthSec, counterSec, easeIn, easeOut, punch: [..] }`, `captions { size, weight, role, plate }`. `face.family` must be an embedded face (`faceOf`). `advance` is the face's width per character at that weight and stretch, as a share of the size; it is given, not guessed.
24. **Where the refusal lands.** `yt cut lint` on a Short refuses when `shorts.style` is missing (the first step of `yt build`), and the `Short` scene throws the same sentence: `this video has no shorts.style; a Short takes its look from the video's own style. Run the style bakeoff (commands/shorts.md, step 2) and put the owner's pick in video.json shorts.style`. A portrait list outside `shorts/` is not refused (it is not a Short).
25. **Kit geometry** in config `shorts.kit`, each with a `why`: `column { x0: 68, x1: 886 }`, `wordSlot { y0: 300, y1: 440 }`, `panelTop: 470`, `sizeCap: 188`, `minTextPx: 36`, `lineGap: 10`, `standInMaxSec: 4`, `spine { y: 300, h: 26, gap: 8 }`. With a spine the word slot starts under it (`spine.y + spine.h + 16`).
26. **Kit pieces render as data-frames HTML**, the ep1 way: every change is a `[frame, props]` step, so a seek to any frame is exact, a hold is still, and the tests read the HTML. Timing helpers run on the style's stepped clock (`motion.clockFps`) where a piece steps.
27. **Hero footage** comes from the beat's vertical render (`pickFocus`), so privacy patches and the reframe are already in it. A `full` hero fills the frame; an `under` hero is a box x 68 to 886 from `panelTop`, cut from the vertical render by a cover fit centred on the reframe target. Pixel sources (`screens[src].sharp`) scale by whole numbers with nearest-neighbour; a scale that is not whole is refused. A bright page is dimmed or inverted with hue kept (`hero.page: "dim" | "invert"`).
28. **The Short shot.** A Short's `motion.json` holds at most one shot with `composition: "Short"`; its `props.beats` is keyed by Short beat number. The motion tool fills `props.timing` (each beat's start and length on the Short timeline) and `props.heroes` (each footage beat's vertical render) from the Short's cut before the build, so the scene never reads the cut itself.
29. **Per-beat clips.** `focusMedia` in a Short with a current `Short` render maps every beat to `{ file, inSec: start }`; `runTimeline` accepts that form beside today's plain file (in 0). A beat with its own focus render but no Short render keeps today's behaviour.
30. **Card and Lines in a Short** (`shorts/<name>/cut.json`) are a lint error: `Card and Lines are not in a Short's drafting menu; draw this beat with the Short scene (commands/shorts.md)`. A portrait list outside `shorts/` keeps them.
31. **Transition budget of a Short**: follow moves plus depth moves plus 1 when the Short has any spine move (repeats count once), against `motion.transitions.budget`. Warning `shorts-follow-moves`, as Task 11 named it.
32. **Captions in the word slot.** A cue sits centred in the word slot (or under the spine). A word the type column shows in that beat is not captioned. The style's `captions` sets size, weight, colour role and plate (`none` or `panel`). `shorts.captionBand` leaves config and schema; `shorts.look.captions` keeps its timing keys only.
33. **The render lock** is a directory, `$YT_RENDER_LOCK` or `~/Movies/yt/_stage-sheet/shorts-motion/.render-lock` (the one the draft scripts already take, so one lock covers both). `renderProject` takes it for every video render and the review encode takes it; a still does not. It writes `owner.json` (`pid`, `since`, `what`), takes over a lock whose pid is gone, prints a waiting line once a minute, and `YT_RENDER_LOCK_HELD=1` means the caller already holds it (a shell that took it before `npm test`).
34. **The thread cap.** HyperFrames 0.9.40 sets `-threads <cores>` on its own encode and reads `HYPERFRAMES_FFMPEG_PATH`. `renderProject` points that at `tools/motion/bin/ffmpeg-capped`, a shell wrapper that rewrites any `-threads N` with N over 6 (or 0) to 6 and execs the real ffmpeg (`YT_REAL_FFMPEG`).
35. **The phone look check** is a review copy of the preview: `yt cut review <cut>` writes `<output>/shorts/<name>/review.mp4` at constant 12 Mbps (`-c:v libx264 -preset slow -tune animation -b:v 12M -minrate 12M -maxrate 12M -bufsize 12M -x264-params nal-hrd=cbr -pix_fmt yuv420p -r 30 -threads 6 -movflags +faststart`, audio AAC 320k). The storyboard strip is `yt cut strip <cut>`: stills at 0, 0.5, 1, 2, 4 and 8 s plus the middle of each beat, tiled into `<output>/shorts/<name>/strip.png`, with `strip.txt` naming each tile's time, beat and line. Neither has an owner gate in code; `commands/shorts.md` says when the owner looks.

## Review Focus

Items 1 to 5 of the first version are covered by the done Tasks 2, 3, 7 and 11. New, for the revision:

1. A Short with no `shorts.style`: lint names the fix in one sentence and the build stops at lint, not inside a render. Test in Task 15.
2. A key phrase too long for the column at 36 px: the kit refuses with the phrase and its length, never a squeezed line. Test in Task 17.
3. A render started while another render holds the lock, or after a crashed one left it: the second waits with one line a minute, a dead owner is taken over, a thrown render lets go. Test in Task 16.
4. A beat that reaches into a recording the long beat never used, written without `reach`, or a Short that jumps back to an earlier long beat: a plain lint error naming both beats. Test in Task 14.
5. A counter whose data does not end on the number the voice says: the scene refuses before any render. Test in Task 18.

---

## File structure

- Create `tools/roughcut/lib/reframe.mjs`: the window maths (fill fit, window size, follow path, crop checks, upscale, view boxes). Pure.
- Create `tools/motion/hf/Stack/scene.mjs`: two Focus panels on one backdrop with a rule between them.
- Create `tools/motion/hf/Captions/scene.mjs` and `tools/motion/lib/captions-layout.mjs`: the caption overlay and its layout numbers (shared with QA).
- Create `tools/audio/lib/chunks.mjs`: word chunks for Short captions.
- Create `tools/roughcut/lib/render-text.mjs`: OCR text of the vertical renders per beat.
- Create `tools/roughcut/lib/qa-shorts.mjs`: the Shorts QA rules. Pure where it can be.
- Create `tools/roughcut/shorts-look.mjs`: the look sheet builder (a dev script, `node tools/roughcut/shorts-look.mjs --spec <file>`).
- Modify `config/defaults.json`, `schema/video.schema.json`, `schema/cut.schema.json`.
- Modify `tools/roughcut/lib/short-lint.mjs`, `tools/roughcut/lib/cut.mjs`, `tools/roughcut/focus.mjs`, `tools/roughcut/beat.mjs`, `tools/motion/hf/Focus/scene.mjs`, `tools/motion/hf/_shared/kit.mjs`, `tools/motion/hf/_shared/stage.mjs`, `tools/motion/hf/Card/scene.mjs`, `tools/motion/hf/Lines/scene.mjs`, `tools/motion/lib/shots.mjs`, `tools/motion/lib/props.mjs`, `tools/motion/lib/hf.mjs`, `tools/motion/lib/cache.mjs`, `tools/motion/render.mjs`.
- Modify `tools/audio/lib/final-captions.mjs`, `tools/audio/audio.mjs` (`captions`, `picture`), `tools/roughcut/lib/captions.mjs`, `tools/roughcut/build-timeline.mjs`.
- Modify `tools/roughcut/cut.mjs` (`honesty`), `tools/roughcut/lib/picture.mjs`, `tools/roughcut/build.mjs` (`buildSteps`), `tools/roughcut/qa.mjs`, `tools/roughcut/lib/qa-config.mjs`, `tools/roughcut/lib/qa-plan.mjs`, `tools/roughcut/lib/qa-camera.mjs`, `tools/roughcut/lib/qa-heading.mjs`, `tools/roughcut/lib/ref-strip.mjs`, `tools/core/lib/short.mjs`.
- Docs: `docs/how-to/make-shorts.md`, `docs/reference/cut-list.md`.
- Revision (Tasks 14 to 20): create `schema/short-style.schema.json`, `tools/motion/lib/short-style.mjs`, `short-time.mjs`, `short-type.mjs`, `short-hero.mjs`, `short-props.mjs`, `review-encode.mjs`, `tools/motion/hf/_shorts/` (html, type, hero, counter, spine, depth, standin), `tools/motion/hf/Short/scene.mjs`, `tools/motion/bin/ffmpeg-capped`, `tools/core/lib/render-lock.mjs`, `tools/roughcut/lib/short-strip.mjs`, `commands/shorts.md`.

---

### Task 1: The cut list contract: config, `frame`, `emphasis`, portrait lint

**Status: done** (commit 1eec91c, see the ledger).

**Files:**
- Modify: `config/defaults.json` (`shorts`: add `safeBox`, `captionBand`, `reframe`, `look`, more `why`)
- Modify: `schema/video.schema.json` (`shorts` typed keys for the new blocks), `schema/cut.schema.json` (per beat `frame`, `emphasis`)
- Modify: `tools/roughcut/lib/cut.mjs:74` (carry `frame` and `emphasis` like `fx`), `:133` (a beat with `frame` and no `fx` gets `fx = {}`)
- Modify: `tools/roughcut/lib/short-lint.mjs` (portrait rules; Ruling 1 warning becomes the error)
- Modify: `docs/reference/cut-list.md` (Shorts section: `frame`, `emphasis`, the portrait refusals)
- Test: `tools/roughcut/test/short-lint.test.mjs`, `tools/roughcut/test/frame-lint.test.mjs`, `tools/core/test/short.test.mjs`

**Interfaces:**
- Consumes: `shortLint`, `rawPlacer`, `motionListFor`, `shotsByBeat` as today.
- Produces:
  - Config, exactly:

```json
"safeBox": { "x0": 65, "x1": 888, "y0": 290, "y1": 1250 },
"captionBand": { "y0": 700, "y1": 1000 },
"reframe": { "deadZone": { "w": 0.5, "h": 0.4 }, "upscaleWarn": 1.25, "upscaleError": 1.5, "minTextPx": 36, "stackSyncSec": 2 },
"look": {
  "captions": { "engine": "hyperframes", "wordsPerChunk": 1, "maxWords": 3, "fontPx": 72, "weight": 700, "lineHeight": 1.15, "maxRows": 2, "padX": 28, "padY": 16, "radius": 10, "minSec": 0.25, "holdSec": 0.6, "firstAtMaxSec": 0.3 },
  "stack": { "split": 0.5, "rulePx": 4 },
  "card": { "padX": 56, "padY": 64, "radius": 28, "maxFontPx": 132 },
  "lines": { "maxFontPx": 112, "gap": 0.5 }
}
```

  with `why` lines: `safeBox` and `captionBand` (spec, the phone safe zone of the platforms' buttons and captions), `reframe.minTextPx` (Ruling 16's sentence), `reframe.upscale*` (spec: lead's call, 1.25x warning, 1.5x error), `reframe.deadZone` (holds still while the target moves inside it; no drift on a hold), `look` ("the vertical look: art calls the owner approves on the look sheet; provisional until then").
  - Schema per beat: `emphasis: string (minLength 1)`; `frame` is one of
    - `{ mode: "follow", zoom?: number 1..3 }`
    - `{ mode: "crop", crop: [x, y, w, h] }` (integers >= 0, w and h even)
    - `{ mode: "stack", top: panel, bottom: panel & { src: string, in: number|string, from?: { beat, label } }, apart?: string }`, with `panel` = `{ crop: [x, y, w, h] }` or `{ follow: { target?: string, zoom?: number } }`; `bottom.follow.target` required.
    All `additionalProperties: false`.
  - `shortLint(raw, { config, root, file, readLong, motion = null })`: `motion` is the list from `motionListFor(file, root)?.list`; `runLint` passes it.
  - `viewAspect(raw, config, panel = 'full') -> number` exported from `short-lint.mjs` for Task 2's reuse: `W / H` of the full frame or of a stack panel (Task 2's `viewBoxes`).

Portrait lint rules (a portrait cut is `height > width`; messages placed `beat N "<label>" at m:ss.s: ...`):
- footage beat without `frame`: `a footage beat in a portrait cut needs frame (follow, crop or stack), or its 16:9 picture shows with bars`. Error. The plan 1 warning text is gone.
- `frame` on a landscape cut: `frame is for a portrait cut; this cut is <w>x<h>`.
- `crop` aspect off the view aspect by more than 1%: `crop <w>x<h> is <a>:1, the view is <v>:1 (1080x1920 is 0.5625:1); fix the rect`.
- `follow` with no target (`fx.target` or a `verify` text for the top or full view; `follow.target` for a bottom panel): `follow needs a target: fx.target or a verify text`.
- `fx.zoom`, `fx.stage` or `fx.drift` with `frame`: `frame replaces fx.zoom, fx.stage and fx.drift in a portrait cut`.
- stack bottom: `src` not in `media`; in a Short, no `bottom.from`, or its span outside the long beat's span (the same `fromProblems` helper, read with `in` and the beat's `dur`).
- `emphasis` not a word of the beat's `voice` (case-insensitive, whole word): `emphasis "<w>" is not a word of this beat's voice line`.
- a `meme` beat: `memes are not in a portrait cut`.
- a motion shot on a beat whose composition is not `Card` or `Lines`: `<Comp> has no portrait layout yet; use footage with a frame, a Card or Lines`.
- a portrait `Card`/`Lines` with a `heading`, more than 3 words over all lines, or a line with `value`, `fails` or an `ownerMark`: `a portrait Card holds 0 to 3 words and no heading (this one has <n> words)` and `the 06 devices are not drawn in a portrait cut yet`.

- [ ] **Step 1: Write the failing tests** in `tools/roughcut/test/frame-lint.test.mjs`

Fixture: the `good(stamp)` Short of `short-lint.test.mjs` with `frame: { mode: 'follow' }` on every footage beat and `fx: { target: 'TIMER' }` on each; `sc`, `root`, `file` as there.

```js
test('a Short with a frame on every footage beat lints clean, with no reframe warning', () => {
  const r = lint(withFrames(good(stamp)), { config: sc, root, file })
  assert.deepEqual(r.problems, [])
  assert.equal(r.warnings.filter(w => /no reframe yet/.test(w)).length, 0)
})
test('a footage beat with no frame in a portrait cut is an error', () => {
  const b = withFrames(good(stamp)); delete b.beats[1].frame
  assert.match(lint(b, { config: sc, root, file }).problems.join('\n'), /beat 2 "Fail" at .*needs frame \(follow, crop or stack\)/)
})
test('frame on a landscape cut is refused', () => { /* long cut with frame on beat 1: /frame is for a portrait cut; this cut is 3840x2160/ */ })
test('a crop that is not 9:16 names both aspects', () => {
  const b = withFrames(good(stamp)); b.beats[0].frame = { mode: 'crop', crop: [0, 0, 1000, 1000] }
  assert.match(lint(b, { config: sc, root, file }).problems.join('\n'), /crop 1000x1000 is 1:1, the view is 0\.5625:1/)
})
test('follow needs a target; frame replaces zoom, stage and drift', () => { /* no fx.target and no verify; fx.zoom: true */ })
test('a stack bottom needs its own from and stays inside the long beat', () => {
  // bottom { src: 'A', in: 31, from: { beat: 2, label: 'Fail' }, crop: [...] } passes; in: 25 fails with /exact seconds the long cut used/; no from fails
})
test('emphasis must be a word of the voice line', () => { /* 'nine' passes on the hook; 'ten' fails */ })
test('memes, Quote shots, headings, more than 3 words and the 06 devices are refused in a portrait cut', () => {
  // motion list: Quote on beat 2 -> /Quote has no portrait layout yet/; Card { heading: 'x', lines: [{ text: 'one two three four' }] } -> /0 to 3 words and no heading \(this one has 4 words\)/
  // Lines with { value: '3' } -> /06 devices are not drawn in a portrait cut yet/
})
```

In `tools/core/test/short.test.mjs`: `assert.deepEqual(base.shorts.safeBox, { x0: 65, x1: 888, y0: 290, y1: 1250 })`, `assert.deepEqual(base.shorts.captionBand, { y0: 700, y1: 1000 })`, `assert.equal(base.shorts.reframe.minTextPx, 36)`, `assert.equal(base.shorts.look.captions.wordsPerChunk, 1)`, and `validate('video', { slug: 's', shorts: { look: { captions: { fontPx: 'big' } } } })` has problems.

In `short-lint.test.mjs`: change "one reframe warning per footage beat" to expect the three `needs frame` problems on the frameless `good()` list.

- [ ] **Step 2: Run them and see them fail**

Run: `cd ~/Desktop/web/youtube/yt-worktrees/shorts && node --test tools/roughcut/test/frame-lint.test.mjs tools/roughcut/test/short-lint.test.mjs tools/core/test/short.test.mjs`
Expected: FAIL (schema refuses `frame`; no config keys).

- [ ] **Step 3: Implement** the config, schema, `readCut` carry-through and the lint rules above. The exact-seconds check of the bottom panel reuses `fromProblems`' per-beat body: pull it into `spanProblem(at, { src, inSec, durSec, from }, longRaw, long, raw, root)`.

- [ ] **Step 4: Update `docs/reference/cut-list.md`**: `frame` (three modes, recording pixels, the stack's top is the beat), `emphasis`, what a portrait cut refuses. One example beat per mode.

- [ ] **Step 5: Run the tests and the whole suite**

Run: `cd ~/Desktop/web/youtube/yt-worktrees/shorts && node --test tools/roughcut/test/frame-lint.test.mjs tools/roughcut/test/short-lint.test.mjs tools/core/test/short.test.mjs && YT_TEST_JOBS=4 taskpolicy -c background npm test`
Expected: PASS. Plan 1's e2e test (`short-e2e.test.mjs`) expected the reframe warnings: give its Short beats `frame: { mode: 'crop', crop: [108, 0, 102, 180] }` (9:16 of the 320x180 clip's height, within 1%) and assert no `needs frame` problem instead.

- [ ] **Step 6: Commit**

```bash
cd ~/Desktop/web/youtube/yt-worktrees/shorts && git add config schema tools/roughcut tools/core docs/reference/cut-list.md && git commit -m "Shorts: frame and emphasis in the cut list, the shorts look and reframe config, portrait lint (a footage beat without a frame is now an error)"
```

---

### Task 2: The window maths

**Status: done** (commit c4a586d, see the ledger).

**Files:**
- Create: `tools/roughcut/lib/reframe.mjs`
- Test: `tools/roughcut/test/reframe.test.mjs`

**Interfaces:**
- Produces (all pure; rects `{ x, y, w, h }`; source rects in clip pixels):
  - `viewBoxes(frame: { width, height }, mode, look) -> { full } | { top, rule, bottom }` in frame pixels. Stack: `top.h = Math.round((H - rulePx) * split)`, `rule = { y: top.h, h: rulePx }`, `bottom` the rest.
  - `anchorOf(view: 'full' | 'top' | 'bottom', box, safeBox) -> { ax, ay }` in 0..1 of the window: full = the safe box centre over the frame (`476.5 / 1080`, `770 / 1920`), panels = `{ 0.5, 0.5 }`.
  - `windowSize(src: { w, h }, box: { w, h }, { textPx = null, minTextPx, upscaleWarn, zoom = null }) -> { w, h, k }`. `k0 = max(box.w / src.w, box.h / src.h)` (the largest window of the box's aspect inside the recording); `k = zoom ? k0 * zoom : textPx ? max(k0, min(upscaleWarn, minTextPx / textPx)) : k0`; `w = box.w / k`, `h = box.h / k`.
  - `placeWindow(size, centre: { x, y }, anchor, src) -> rect`: the window putting `centre` at the anchor, clamped inside the recording.
  - `followPath(samples: [{ t, target: rect | null }], src, size, { anchor, deadZone }) -> [{ t, win, move: boolean, found: boolean }]` (Ruling 3). Samples with no target keep the window; with no target in any sample, every window is centred on the recording and `found` is false.
  - `fillFit(src, win, box) -> rect`: `k = box.w / win.w`, `{ x: box.x - win.x * k, y: box.y - win.y * k, w: src.w * k, h: src.h * k }`.
  - `panCams(path, k) -> [{ s: 1, tx, ty }]`: `tx = (path[0].win.x - win.x) * k`, `ty` likewise.
  - `upscaleOf(win, box) -> number` = `box.w / win.w`.
  - `cropProblems(crop, src, box) -> string[]`: aspect off by more than 1% (the lint text), outside the recording: `crop [x, y, w, h] runs outside the recording (<w>x<h>)`.
  - `toClip(rect, screenCrop) -> rect`: recording pixels to clip pixels (subtract the `screens.crop` x and y).

- [ ] **Step 1: Write the failing tests** in `tools/roughcut/test/reframe.test.mjs`

```js
const look = loadConfig(null).config.shorts
const F = { width: 1080, height: 1920 }

test('a 4K recording fills the frame from a 1215x2160 window, shown at 0.89x', () => {
  const s = windowSize({ w: 3840, h: 2160 }, { w: 1080, h: 1920 }, { minTextPx: 36, upscaleWarn: 1.25 })
  assert.equal(Math.round(s.w), 1215); assert.equal(s.h, 2160)
  assert.equal(+upscaleOf({ w: s.w }, { w: 1080 }).toFixed(3), 0.889)
})
test('a 1080p recording needs 1.78x to fill the frame', () => {
  const s = windowSize({ w: 1920, h: 1080 }, { w: 1080, h: 1920 }, { minTextPx: 36, upscaleWarn: 1.25 })
  assert.equal(+(1080 / s.w).toFixed(2), 1.78)
})
test('small text narrows the window until it reaches 36 px, never past 1.25x', () => {
  assert.equal(+windowSize({ w: 3840, h: 2160 }, { w: 1080, h: 1920 }, { textPx: 30, minTextPx: 36, upscaleWarn: 1.25 }).k.toFixed(2), 1.2)
  assert.equal(windowSize({ w: 3840, h: 2160 }, { w: 1080, h: 1920 }, { textPx: 10, minTextPx: 36, upscaleWarn: 1.25 }).k, 1.25)
  assert.equal(+windowSize({ w: 3840, h: 2160 }, { w: 1080, h: 1920 }, { zoom: 1.5, minTextPx: 36, upscaleWarn: 1.25 }).k.toFixed(3), 1.333)
})
test('the full frame anchors on the safe box centre', () => {
  const a = anchorOf('full', { w: 1080, h: 1920 }, look.safeBox)
  assert.equal(+a.ax.toFixed(3), 0.441); assert.equal(+a.ay.toFixed(3), 0.401)
})
test('follow holds inside the dead zone and moves once when the target leaves it', () => {
  const t = (x) => ({ x, y: 1000, w: 120, h: 30 })
  const p = followPath([{ t: 0, target: t(1800) }, { t: 0.5, target: t(1830) }, { t: 1, target: t(2600) }], { w: 3840, h: 2160 }, { w: 1215, h: 2160 }, { anchor: { ax: 0.441, ay: 0.401 }, deadZone: look.reframe.deadZone })
  assert.deepEqual(p.map(x => x.move), [false, false, true])
  assert.equal(p[0].win.x, p[1].win.x)
})
test('a target never found holds a centred window and says so; one at the edge clamps', () => { /* all null -> found false, win.x === (3840 - 1215) / 2; target at x 3800 -> win.x === 3840 - 1215 */ })
test('fillFit and panCams lay the recording so the window fills the box and only pan', () => {
  const win = { x: 1300, y: 0, w: 1215, h: 2160 }
  const fit = fillFit({ w: 3840, h: 2160 }, win, { x: 0, y: 0, w: 1080, h: 1920 })
  assert.equal(Math.round(fit.x), -1156); assert.equal(Math.round(fit.w), 3413)
  const cams = panCams([{ win }, { win: { ...win, x: 1400 } }], 1080 / 1215)
  assert.deepEqual(cams.map(c => c.s), [1, 1]); assert.equal(Math.round(cams[1].tx), -89)
})
test('stack boxes split the frame at the config split with the rule between', () => {
  const v = viewBoxes(F, 'stack', look.look)
  assert.deepEqual([v.top.h, v.rule.y, v.rule.h, v.bottom.y, v.bottom.h], [958, 958, 4, 962, 958])
})
test('crop problems: aspect and bounds', () => { /* [0,0,1000,1000] aspect; [3000,0,1215,2160] outside 3840x2160 */ })
test('recording pixels become clip pixels under a screens crop', () => assert.deepEqual(toClip({ x: 500, y: 300, w: 10, h: 10 }, [400, 200, 800, 600]), { x: 100, y: 100, w: 10, h: 10 }))
```

- [ ] **Step 2: Run them and see them fail**

Run: `cd ~/Desktop/web/youtube/yt-worktrees/shorts && node --test tools/roughcut/test/reframe.test.mjs`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement** `tools/roughcut/lib/reframe.mjs` as specified. The dead zone is the rect of `deadZone.w * win.w` by `deadZone.h * win.h` centred on the anchor point inside the window.

- [ ] **Step 4: Run them and see them pass**

Run: `cd ~/Desktop/web/youtube/yt-worktrees/shorts && node --test tools/roughcut/test/reframe.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
cd ~/Desktop/web/youtube/yt-worktrees/shorts && git add tools/roughcut/lib/reframe.mjs tools/roughcut/test/reframe.test.mjs && git commit -m "Reframe maths: window size, follow path with a dead zone, fill fit and pan cameras"
```

---

### Task 3: Follow and crop through `yt cut focus`

**Status: done** (commit a1177f9, see the ledger).

**Files:**
- Modify: `tools/roughcut/focus.mjs` (`nameOf` extra includes `frame`; the job loop at :278 runs for `b.fx || b.frame`; the plan loop at :345 builds the reframe; the report line at :427)
- Modify: `tools/roughcut/beat.mjs` (`--stills` also writes `<name>@window.png` for a reframe beat)
- Test: `tools/roughcut/test/reframe-focus.test.mjs`, `tools/motion/test/hf-reframe-render.test.mjs`

**Interfaces:**
- Consumes: Task 2's functions; `plan`, `readFx`, `toFrame` from `lib/focus.mjs`; the Focus scene unchanged.
- Produces:
  - `reframePlan({ fx, samples, src: { w, h }, frame, beatFrame, shorts, planFn = plan, planOpts })` (`shorts` is `config.shorts`: safe box, reframe, look) -> { fit, samples, reframe }` exported from `focus.mjs` (pure apart from `planFn`). Step one runs `planFn` with `fit = { x: 0, y: 0, w: src.w, h: src.h }`, view `src.w x src.h` and `zoom: false` to get each sample's target in clip pixels; step two picks the window (`windowSize` with the median target height as `textPx`, then `followPath`, or the fixed `crop`), runs `planFn` again with `fillFit` and the frame size and `zoom: false`, and sets every sample's `cam` from `panCams`. `reframe` is `{ mode, windows: [{ t, x, y, w, h, move }], upscale, found, sharp }` in recording pixels.
  - Focus props of a reframe beat: `fit`, `samples` (with pan cams), `reframe`, and no `fade`, `stage`, `topBand` or `drift`.
  - `windowStillArgs(frameJpg, windows, out) -> string[]`: ffmpeg args drawing each distinct window as a `drawbox` (first 6 px, later ones 3 px, colour `0x3ad6ff`).
  - Report line: `window follow 1215x2160, 2 moves (3.5 s, 6.0 s), x0.89` or `window crop 1215x2160 at 400,0, x0.89`, plus `TARGET NOT FOUND` when `found` is false.

Rules:
- A crop rect out of the recording fails the beat with `cropProblems`' text and `beatWhere`.
- A landscape cut never enters `reframePlan`; its shots.json is byte for byte the same.

- [ ] **Step 1: Write the failing tests** in `tools/roughcut/test/reframe-focus.test.mjs`

```js
// planFn: the real plan() over samples made from FAKE boxes, no ffmpeg
test('reframePlan follow: pan cameras only, the target at the safe box centre, window in recording pixels', () => {
  const samples = [0, 0.5, 1].map(t => ({ t, lines: [{ text: 'TIMER 10', box: [0.45, 0.4, 0.05, 0.015] }] }))
  const r = reframePlan({ fx: readFx({ target: 'TIMER' }), samples, src: { w: 3840, h: 2160 }, frame: { width: 1080, height: 1920 }, beatFrame: { mode: 'follow' }, shorts: cfg.shorts })
  assert.ok(r.samples.every(s => s.cam.s === 1))
  const t = r.samples[0].target
  assert.ok(Math.abs(t.x + t.w / 2 - 476.5) < 2 && Math.abs(t.y + t.h / 2 - 770) < 2)
  assert.equal(r.reframe.mode, 'follow'); assert.equal(r.reframe.found, true)
})
test('reframePlan crop: one window, its upscale, no moves', () => { /* crop [1300, 0, 1215, 2160] -> windows.length 1, upscale 0.889 */ })
test('a follow target never found keeps a centred window and the report says TARGET NOT FOUND', () => {})
test('a crop outside the recording names the beat, the rect and the size', () => {})
test('a landscape cut writes the same shots.json as before', () => {
  // the focus-plan.test.mjs fixture with --plan; compare JSON to the run on main's code path (a saved expectation in the test)
})
```

In `tools/motion/test/hf-reframe-render.test.mjs` (skip like `hf-focus-render.test.mjs`, timeout 600000): make a 3840x2160 2 s clip with `testsrc2` and a 40 px grid `drawgrid`, render one Focus shot through `tools/motion/render.mjs --final` with the props `reframePlan` gives for `crop [1300, 0, 1215, 2160]` at 1080x1920, then:

```js
assert.deepEqual(probeSize(out), { width: 1080, height: 1920 })
// the same window cut by ffmpeg: crop=1215:2160:1300:0,scale=1080:1920:flags=lanczos
assert.ok(ssimOf(frameAt(out, 1), frameAt(ffmpegCrop, 1)) >= 0.9, 'the reframe is as sharp as an ffmpeg crop of the same window')
```

Use `ssim` from `tools/roughcut/lib/qa-pixels.mjs` with `{ w: 540, h: 960 }`.

- [ ] **Step 2: Run them and see them fail**

Run: `cd ~/Desktop/web/youtube/yt-worktrees/shorts && node --test tools/roughcut/test/reframe-focus.test.mjs`
Expected: FAIL (`reframePlan` is not exported).

- [ ] **Step 3: Implement** `reframePlan`, its call in the plan loop, the props, the report line, `windowStillArgs` and the `--stills` window picture in `beat.mjs` (the first OCR sample jpg of the beat is the frame). `--plan` prints the window lines and stops as today.

- [ ] **Step 4: Run the unit tests, then the real render**

Run: `cd ~/Desktop/web/youtube/yt-worktrees/shorts && node --test tools/roughcut/test/reframe-focus.test.mjs tools/roughcut/test/focus-plan.test.mjs && taskpolicy -c background node --test tools/motion/test/hf-reframe-render.test.mjs`
Expected: PASS. If the SSIM is under 0.9, the browser scaled a small picture up: stop and report to the lead with the SSIM and a still of each, since Ruling 1 then needs another way (do not lower the bar).

- [ ] **Step 5: Commit**

```bash
cd ~/Desktop/web/youtube/yt-worktrees/shorts && git add tools/roughcut tools/motion/test/hf-reframe-render.test.mjs && git commit -m "yt cut focus reframes portrait beats: follow and crop windows drawn by the Focus shot as pans at full resolution"
```

---

### Task 4: Stack

**Status: done** (commit c1e7669, see the ledger).

**Files:**
- Modify: `tools/motion/hf/Focus/scene.mjs` (pull the layers into `focusLayers`)
- Create: `tools/motion/hf/Stack/scene.mjs`
- Modify: `tools/motion/lib/props.mjs` (`HF_CHECKS.Stack`), the composition registry the renderer reads (wherever `Focus` is registered)
- Modify: `tools/roughcut/focus.mjs` (a stack beat plans both panels and emits one `Stack` shot)
- Modify: `tools/roughcut/lib/short-lint.mjs` (the same-moment warning, Ruling 17)
- Test: `tools/motion/test/hf-stack.test.mjs`, `tools/roughcut/test/reframe-focus.test.mjs`, `tools/roughcut/test/frame-lint.test.mjs`

**Interfaces:**
- Consumes: `reframePlan` (Task 3), `viewBoxes` (Task 2).
- Produces:
  - `focusLayers(props, ctx, { prefix = '', box = { x: 0, y: 0, w: W, h: H } }) -> { html, sound | null }` in `hf/Focus/scene.mjs`; `build` calls it with no options and its page HTML is byte for byte today's (pinned by `hf-focus.test.mjs`).
  - `Stack` props: `{ top: <Focus props>, bottom: <Focus props, mute: true>, rule: { y, h }, format }`. The page: the backdrop, the top panel's layers in `box = top`, a `#2a2a2a` rule (`var(--c-line)`), the bottom panel's layers in `box = bottom`, each panel `overflow:hidden`. Sound: the top panel's.
  - `stackTimes(raw, beat, { probe = probeCreation }) -> { top: Date | null, bottom: Date | null }` in `short-lint.mjs` (a panel's start: `creation_time` plus its `in`).
  - Lint warnings: `the stack panels are <n> s apart in real time (top <hh:mm:ss>, bottom <hh:mm:ss>); both should show the same moment, or say why in frame.apart` and `cannot tell whether the stack panels show the same moment (no recording time on <file>); check by eye, or say why in frame.apart`. With `frame.apart` set: one note line `stack panels apart on purpose: <why>`.

- [ ] **Step 1: Write the failing tests**

`tools/motion/test/hf-stack.test.mjs`:

```js
test('Focus page HTML is unchanged by the layer split', async () => { /* build() of the pinned Focus props equals the saved HTML of before the change */ })
test('Stack draws two windows, one rule in the line colour, and only the top sound', async () => {
  const { files, sound } = await buildStack(stackProps(), ctx)
  const html = files['index.html']
  assert.equal((html.match(/<video /g) ?? []).length, 2)
  assert.match(html, /top:958px;[^"]*height:4px;[^"]*background:var\(--c-line\)/)
  assert.deepEqual(sound, { media: 'top', rate: 1 })
  assert.doesNotMatch(html, /box-shadow|grain/)
})
```

In `reframe-focus.test.mjs`: a stack beat (top `crop`, bottom `follow` with `target: 'TIMER'`) gives one shot with `composition: 'Stack'`, `props.top.fit` inside `top` box, `props.bottom.mute === true`.

In `frame-lint.test.mjs`: `stackTimes` with a `probe` stub: 1 s apart passes; 30 s apart warns `/30 s apart in real time/`; probe null warns `/cannot tell/`; `apart: 'the build log is later'` gives the note and no warning.

- [ ] **Step 2: Run them and see them fail**

Run: `cd ~/Desktop/web/youtube/yt-worktrees/shorts && node --test tools/motion/test/hf-stack.test.mjs tools/roughcut/test/reframe-focus.test.mjs tools/roughcut/test/frame-lint.test.mjs`
Expected: FAIL.

- [ ] **Step 3: Implement** the split, the scene, its prop checks (both panels need `video`, `fit`, `samples`), the focus wiring (the bottom panel cuts its own clip from `bottom.src`/`bottom.in` for the beat's `dur`, its own OCR and plan, `toClip` for its rects) and the lint warning. Run `hf-focus.test.mjs` too: its pins must not move.

- [ ] **Step 4: Run the tests and one real stack still**

Run: `cd ~/Desktop/web/youtube/yt-worktrees/shorts && node --test tools/motion/test/hf-stack.test.mjs tools/motion/test/hf-focus.test.mjs tools/roughcut/test/reframe-focus.test.mjs tools/roughcut/test/frame-lint.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
cd ~/Desktop/web/youtube/yt-worktrees/shorts && git add tools/motion tools/roughcut && git commit -m "Stack: two real panels on one backdrop with a rule between, the result above the process; lint checks they show the same moment"
```

---

### Task 5: The portrait design box, portrait Card and Lines

**Status: done** (commits 48cac7e, dc3d05a). Revised by Task 19: Card and Lines leave the Shorts drafting menu (Ruling 30); the portrait design box stays.

**Files:**
- Modify: `tools/motion/hf/_shared/kit.mjs` (`designOf`, `kitPage`)
- Modify: `tools/motion/lib/shots.mjs` (`shotProps` adds `portrait`; no section `rules` on a portrait frame)
- Modify: `tools/motion/hf/Card/scene.mjs`, `tools/motion/hf/Lines/scene.mjs` (a portrait branch)
- Modify: `tools/motion/lib/props.mjs` (`HF_CHECKS.Card`/`Lines` refuse heading, more than 3 words and the devices on a portrait frame, the same texts as Task 1's lint)
- Test: `tools/motion/test/hf-portrait.test.mjs`

**Interfaces:**
- Produces:
  - `DESIGN_PORTRAIT = { w: 1080, h: 1920 }`; `designOf({ width, height }) -> DESIGN | DESIGN_PORTRAIT` (portrait when `height > width`). `kitPage` uses it: the box is 1080x1920, scale `min(w / 1080, h / 1920)` (1 at 1080x1920, 0.5 at 540x960). Landscape page HTML unchanged.
  - `portraitOf(config) -> { safeBox, captionBand, look }` from `config.shorts`; `shotProps` adds `portrait: portraitOf(config)` only when `format.height > format.width`, so a landscape shot's props (and render key) are unchanged.
  - `cardLayout(props, portrait, ratio) -> { card: rect, lines: [{ x, y, w, size }] }` and `linesLayout(props, portrait, ratio) -> { lines: [...] }` exported from the scenes, in portrait design units. Card: the card is the safe box (`x0..x1`, `y0..y1`) inset by nothing, text stacked inside it with `look.card.padX/padY`, font capped at `look.card.maxFontPx`, centred. Lines: left aligned at `safeBox.x0 + look.card.padX`, width to `safeBox.x1 - look.card.padX`, stacked and vertically centred in the safe box, font capped at `look.lines.maxFontPx`, `look.lines.gap`. One size per element. No heading.

- [ ] **Step 1: Write the failing tests** in `tools/motion/test/hf-portrait.test.mjs`

```js
test('a portrait frame gets the 1080x1920 design box at scale 1, a draft at 0.5; a landscape page is unchanged', () => {
  assert.match(kitPage({ ...ctx, width: 1080, height: 1920 }), /#design\{position:absolute;left:0px;top:0px;width:1080px;height:1920px;transform:scale\(1\)/)
  assert.match(kitPage({ ...ctx, width: 540, height: 960 }), /transform:scale\(0\.5\)/)
  assert.equal(kitPage(landscapeCtx), savedLandscapePage)
})
test('shotProps adds portrait only on a portrait frame and never section rules there', () => {})
test('a portrait Card sits in the safe box with every line inside it', () => {
  const p = portraitOf(cfg)
  const l = cardLayout({ lines: [{ text: 'It boots' }] }, p, ratio)
  assert.deepEqual([l.card.x, l.card.y, l.card.x + l.card.w, l.card.y + l.card.h], [65, 290, 888, 1250])
  for (const x of l.lines) assert.ok(x.x >= 65 && x.x + x.w <= 888 && x.size <= 132)
})
test('portrait Lines: left aligned in the safe box, one size, at most 3 words', () => {})
test('portrait Card and Lines refuse a heading, a fourth word and the 06 devices', () => {})
test('a changed config look moves the card: the layout reads config, not literals', () => {
  const p = portraitOf({ shorts: { ...cfg.shorts, safeBox: { x0: 100, x1: 900, y0: 300, y1: 1200 } } })
  assert.equal(cardLayout({ lines: [{ text: 'x' }] }, p, ratio).card.x, 100)
})
```

- [ ] **Step 2: Run them and see them fail**

Run: `cd ~/Desktop/web/youtube/yt-worktrees/shorts && node --test tools/motion/test/hf-portrait.test.mjs`
Expected: FAIL.

- [ ] **Step 3: Implement** as specified. Card's flat card is `surfaceHtml(card, { level: 2, radius: look.card.radius, ... })` with the 06 look's flat panel; no entrance bounce (keep the existing `card` entrance values).

- [ ] **Step 4: Run them and the existing scene pins**

Run: `cd ~/Desktop/web/youtube/yt-worktrees/shorts && node --test tools/motion/test/hf-portrait.test.mjs tools/motion/test/hf-card.test.mjs tools/motion/test/hf-lines.test.mjs tools/motion/test/hf-06.test.mjs`
Expected: PASS, the existing pins unchanged.

- [ ] **Step 5: Commit**

```bash
cd ~/Desktop/web/youtube/yt-worktrees/shorts && git add tools/motion && git commit -m "Portrait design box: Card and Lines lay out inside the phone safe box from config shorts"
```

---

### Task 6: Spike: can HyperFrames render the captions overlay with alpha?

**Status: done** (commit 7f7a8ba, see the ledger).

**Files:**
- Modify: `tools/motion/lib/hf.mjs` (`renderProject` takes `format = 'mp4' | 'mov'`)
- Modify: `tools/motion/hf/_shared/stage.mjs` (`page` takes `transparent`), `tools/motion/hf/_shared/kit.mjs` (`kitPage` passes `transparent`)
- Test: `tools/motion/test/hf-alpha.test.mjs`
- Modify (the result): `config/defaults.json` `shorts.look.captions.engine`, and the "Captions engine spike result" section at the end of this plan

**Interfaces:**
- Produces:
  - `renderProject({ ..., format = 'mp4' })`: `mov` adds `--format mov` (ProRes 4444 with alpha, per `hyperframes render --help` in 0.9.40) and writes `<out>.mov`; the "mute and cut" copy keeps `-c:v copy` and drops `-movflags +faststart` for mov.
  - `page(ctx, { transparent = false })`: `html,body{background:transparent}` and `#root` with no backdrop when true. `kitPage(ctx, { transparent })` skips the grid and grain too.

- [ ] **Step 1: Write the test** in `tools/motion/test/hf-alpha.test.mjs` (skip when the engine is missing, timeout 300000)

```js
test('a transparent kit page renders as ProRes 4444 with real alpha', async () => {
  // a 1 s, 1080x1920, 30 fps page: transparent, one #1a1a1a box 400x200 at the centre with the word "alpha" in Martian Mono
  renderProject({ dir, out, width: 1080, height: 1920, fps: 30, seconds: 1, format: 'mov', quality: 'draft' })
  assert.match(probe(out, 'stream=pix_fmt'), /yuva444p/)
  const px = rgbaAt(out, 0.5) // ffmpeg -ss 0.5 -frames:v 1 -pix_fmt rgba -f rawvideo
  assert.equal(px(10, 10).a, 0, 'a corner is fully transparent')
  const c = px(540, 960 - 80)
  assert.equal(c.a, 255); assert.ok(Math.abs(c.r - 26) <= 3 && Math.abs(c.g - 26) <= 3 && Math.abs(c.b - 26) <= 3)
})
```

- [ ] **Step 2: Implement the two options, then run the spike**

Run: `cd ~/Desktop/web/youtube/yt-worktrees/shorts && taskpolicy -c background node --test tools/motion/test/hf-alpha.test.mjs`

- [ ] **Step 3: Decide and record**

- PASS: keep `engine: "hyperframes"`. Task 7 builds the HyperFrames overlay.
- FAIL (no alpha, a black corner, or no mov): set `engine: "libass"`, keep the test as `test.skip` with the reason in its title, and Task 7 builds the libass overlay. Libass draws the variable Martian Mono at its default width, not SemiExpanded: say so in the result.

Append under "Captions engine spike result" at the end of this plan: the date, PASS or FAIL, the `pix_fmt`, the two pixel values, and the engine picked.

- [ ] **Step 4: Commit**

```bash
cd ~/Desktop/web/youtube/yt-worktrees/shorts && git add tools/motion config/defaults.json workspace/features/shorts/plan.md && git commit -m "Captions spike: HyperFrames renders a transparent page as ProRes 4444 (result and engine in the plan)"
```

(Word the message by the result, for example "...does not keep alpha, captions use libass".)

---

### Task 7: Short captions: word chunks, the overlay, the track

**Status: done** (commit a2a50cf). Revised by Task 7b: captions move to the word slot.

**Files:**
- Create: `tools/audio/lib/chunks.mjs`
- Modify: `tools/audio/lib/final-captions.mjs` (`split` and `skipBeats` options)
- Modify: `tools/audio/audio.mjs` (`captions` on a portrait cut writes `captions.srt` and `captions.json`)
- Create: `tools/motion/lib/captions-layout.mjs`, `tools/motion/hf/Captions/scene.mjs` (HyperFrames engine) or `assArgs` in `tools/roughcut/lib/captions.mjs` (libass engine), by Task 6's result
- Modify: `tools/roughcut/lib/captions.mjs` (`shortCaptionOverlay`), `tools/roughcut/build-timeline.mjs:299-301` (a portrait cut uses it)
- Test: `tools/audio/test/chunks.test.mjs`, `tools/audio/test/final-captions.test.mjs`, `tools/motion/test/captions-layout.test.mjs`, `tools/roughcut/test/short-captions.test.mjs`

**Interfaces:**
- Produces:
  - `chunkWords(words: [{ word, start, end }], { wordsPerChunk, maxWords, minSec, holdSec }) -> [{ start, end, words: [string] }]`: chunks of `wordsPerChunk` words; a chunk shorter than `minSec` takes the next word while it has fewer than `maxWords`; a chunk ends at the next chunk's start or its last word's end plus `holdSec`, whichever is first.
  - `finalCaptions(words, raw, read, spans, { ..., split = splitCaptions, skipBeats = new Set() })`: words on a skipped beat (1-based) go to `dropped` with `why: 'designed beat'`; `split` replaces `splitCaptions` per group. With defaults it returns exactly today's result.
  - `shortCues(words, raw, read, spans, opts, look) -> { cues: [{ start, end, words: [{ text, accent }] }], dropped }`: `finalCaptions` with `chunkWords`, `skipBeats` = the beats whose motion shot is a Card or Lines, `accent` true on the beat's `emphasis` word, and the first cue's start set to 0 when it is at most `look.firstAtMaxSec`.
  - `captionBoxes(cue, look, safeBox, band, ratio = FONT_RATIO.mono) -> [{ x, y, w, h }]` in frame pixels (`look` is `shorts.look.captions`), the card first then each text row: centred on x 540, width at most `2 * (safeBox.x1 - 540)`, at most `look.maxRows` rows of `look.fontPx * look.lineHeight`, plus `padX`/`padY`, vertically centred in the band (Ruling 10). Glyph width is `ratio * fontPx`; the scene passes the 06 look's Martian Mono ratio (`ratioOf`).
  - HyperFrames engine: `Captions` props `{ cues, look, safeBox, band, format }`; a transparent page (Task 6), one flat `var(--c-panel)` card per cue drawn from `captionBoxes`, Martian Mono weight `look.weight` in `var(--c-ink)`, the accent word in `var(--c-accent)`, each cue on at its start frame and off at its end frame, no fade, no motion.
  - libass engine: `assArgs(cues, look, safeBox, band, frame, out)` writing an `.ass` with one style (`Martian Mono`, `fontsdir` = `tools/motion/hf/_shared/fonts`, `BorderStyle=3`, back colour #1a1a1a, `\pos` from `captionBoxes`) and the same ProRes 4444 call as `captionArgs`.
  - `shortCaptionOverlay(jsonFile, sec, config, out) -> { file, sec, width, height, fps, fresh }`, cached by a key of the json text, the length, the look values and the engine, like `captionOverlay`.

- [ ] **Step 1: Write the failing tests**

`tools/audio/test/chunks.test.mjs`:

```js
const L = loadConfig(null).config.shorts.look.captions
const w = (word, start, end) => ({ word, start, end })
test('one word a chunk, each up until the next starts', () => {
  assert.deepEqual(chunkWords([w('It', 0, 0.3), w('failed', 0.35, 0.8), w('fast.', 0.85, 1.3)], L).map(c => [c.words.join(' '), c.start, c.end]), [['It', 0, 0.35], ['failed', 0.35, 0.85], ['fast.', 0.85, 1.3]])
})
test('a word under 0.25 s takes the next one, never past 3 words', () => {})
test('a chunk with a long pause after it stays 0.6 s past its word, not until the next', () => {})
```

`tools/audio/test/final-captions.test.mjs`: with no new options the result `deepEqual`s a saved run on the existing fixture; `skipBeats: new Set([2])` drops beat 2's words with `why: 'designed beat'`.

`tools/roughcut/test/short-captions.test.mjs`:

```js
test('the hook chunk starts at frame 0 when its first word is at 0.25 s', () => { /* shortCues(...).cues[0].start === 0 */ })
test('the emphasis word is the only accent', () => {})
test('words said over a Card beat are left out and reported', () => {})
test('yt audio captions on a Short writes captions.srt and captions.json in the Short folder', () => {})
test('a landscape cut still gets the libass overlay with the same args as before', () => { /* captionArgs golden */ })
```

`tools/motion/test/captions-layout.test.mjs`:

```js
test('a caption card stays inside the safe box and the band', () => {
  const s = loadConfig(null).config.shorts
  for (const text of ['It', 'failed', 'nine seconds flat', 'decompilation']) {
    const [card] = captionBoxes({ words: text.split(' ').map(t => ({ text: t })) }, s.look.captions, s.safeBox, s.captionBand)
    assert.ok(card.x >= 65 && card.x + card.w <= 888 && card.y >= 700 && card.y + card.h <= 1000, text)
  }
})
test('one word is centred on x 540', () => {})
```

If the HyperFrames engine was picked, add to `tools/motion/test/hf-alpha.test.mjs` one real 2 s render of `Captions` with two cues: frame at 0.2 s has the card's pixels at `captionBoxes` and alpha 0 outside; frame after the last cue is fully transparent.

- [ ] **Step 2: Run them and see them fail**

Run: `cd ~/Desktop/web/youtube/yt-worktrees/shorts && node --test tools/audio/test/chunks.test.mjs tools/audio/test/final-captions.test.mjs tools/roughcut/test/short-captions.test.mjs tools/motion/test/captions-layout.test.mjs`
Expected: FAIL.

- [ ] **Step 3: Implement** the chunks, the options, `shortCues`, the layout, the engine Task 6 picked, `shortCaptionOverlay` and the `build-timeline` switch (`config.timeline.height > config.timeline.width` and `captions.json` next to the srt). Its line says `captions: <file> on track V2 (Short chunks, <engine>)`.

- [ ] **Step 4: Run the tests**

Run: `cd ~/Desktop/web/youtube/yt-worktrees/shorts && node --test tools/audio/test/chunks.test.mjs tools/audio/test/final-captions.test.mjs tools/roughcut/test/short-captions.test.mjs tools/motion/test/captions-layout.test.mjs && taskpolicy -c background node --test tools/motion/test/hf-alpha.test.mjs`
Expected: PASS.

- [ ] **Step 5: Update `docs/how-to/make-shorts.md`**: captions (chunks, emphasis, not over a Card or Lines, the two files, the engine).

- [ ] **Step 6: Commit**

```bash
cd ~/Desktop/web/youtube/yt-worktrees/shorts && git add tools docs/how-to/make-shorts.md && git commit -m "Short captions: one word at a time from the real voice, a flat card in the caption band, on its own track"
```

---

### Task 7b: Captions in the word slot

Revises Task 7 (Ruling 32).

**Files:**
- Modify: `tools/motion/lib/captions-layout.mjs` (`captionBoxes(cue, style, kit, opts)` in the word slot), `tools/motion/hf/Captions/scene.mjs` (style faces and roles), `tools/audio/lib/chunks.mjs` (`shortCues` skips the type column's words), `config/defaults.json`, `schema/video.schema.json`
- Test: `tools/motion/test/captions-layout.test.mjs`, `tools/audio/test/short-captions.test.mjs`

- [ ] **Step 1: Failing tests**: a cue box sits inside the word slot (y 300 to 440) and inside x 65 to 888; with a spine it sits under the spine; with `plate: "none"` no panel box is drawn; the beat whose Short shot shows "SPEEDRUN" in the type column gets no chunk for "speedrun" and still gets the other words; the hook's first chunk starts at 0.
- [ ] **Step 2: Run** `node --test tools/motion/test/captions-layout.test.mjs tools/audio/test/short-captions.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same and `node --test tools/motion/test/hf-alpha.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** `Short captions in the kit's word slot, in the video's style, skipping words the type column shows`.

---

### Task 8: The storyboard strip and the phone look check

Replaces the vertical look sheet (owner withdrew the yes on 2026-11-17: "looks awful"). No look goes to the owner from this plan; the first real style comes from motion-design-comparison's own bakeoff. The sheet code (commits 7ffa3e4, 3b35fe0) stays as history.

**Files:**
- Create: `tools/roughcut/lib/short-strip.mjs`, CLI `yt cut strip <cut>` and `yt cut review <cut>` in `tools/roughcut/cut.mjs`
- Test: `tools/roughcut/test/short-strip.test.mjs`

**Interfaces:**
- Consumes: `reviewEncode` (Task 16).
- Produces: `stripTimes(beats) -> [{ t, beat, line }]` (0, 0.5, 1, 2, 4, 8 s that fall inside the Short, then the middle of each beat, sorted, no duplicates within 0.1 s); `stripArgs(preview, times, out)`; Ruling 35's outputs.
- [ ] **Step 1: Failing tests**: a 20 s Short of 3 beats gives 6 fixed times plus 3 beat middles; a 6 s Short drops the 8 s still; `strip.txt` names each tile's time, beat and line; `yt cut review` on a list that is not a Short says `yt cut review is for a Short (shorts/<name>/cut.json)`.
- [ ] **Step 2: Run** `node --test tools/roughcut/test/short-strip.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `yt cut strip and yt cut review: the storyboard strip and the phone look copy of a Short`.

---

### Task 9: Line vs picture, honesty and privacy on the vertical renders

**Status: done** (commit 4229748, see the ledger).

**Files:**
- Create: `tools/roughcut/lib/render-text.mjs`
- Modify: `tools/roughcut/lib/picture.mjs` (`linePicture` takes `portrait`)
- Modify: `tools/roughcut/cut.mjs:301-314` (honesty reads render text on a portrait cut)
- Modify: `tools/audio/audio.mjs` (`picture`: `footageText` reads the vertical render of a portrait beat)
- Modify: `tools/roughcut/build.mjs` (`buildSteps`: focus before honesty on a portrait cut, Ruling 12)
- Test: `tools/roughcut/test/render-text.test.mjs`, `tools/roughcut/test/picture.test.mjs`, `tools/roughcut/test/build.test.mjs`, `tools/roughcut/test/qa-final-scan.test.mjs`

**Interfaces:**
- Produces:
  - `renderTextByBeat({ config, raw, file, step, sample = sampleText }) -> Promise<{ [beat: number]: string | null }>`: for each portrait footage beat, the OCR text of the render `pickFocus` gives, sampled every `audio.pictureSync.ocrStepSec`, cached in `<output>/focus/render-ocr-cache.json`; `null` when the beat has no render.
  - `linePicture(cut, { config, ocrByBeat, shots, portrait = false })`: on a portrait cut, a beat with `frame` counts only `numbersShown`, the shot text and its render text, never `verify` or `fx.target` (they were read on the 16:9 source). A beat whose render text is `null`: `beat N "<label>" at m:ss.s: no vertical render to check the line against; run yt cut focus` (Ruling 13).
  - `yt audio picture` on a portrait beat: `footageText` samples the render at `t - b.start` (render seconds); no render is the same error.
  - `buildSteps(cutFile, { config, ... })`: when `config.timeline.height > config.timeline.width`, `focus` sits before `honesty`. A landscape list is unchanged (deepEqual test).

- [ ] **Step 1: Write the failing tests**

```js
// picture.test.mjs
test('a number the 16:9 source showed but the vertical crop cut out fails on a portrait cut', () => {
  const cut = { width: 1080, height: 1920, beats: [{ label: 'Win', src: 'A', in: 0, dur: 3, frame: { mode: 'follow' }, verify: ['42 tests'], voice: 'All 42 tests passed.' }] }
  assert.equal(linePicture(cut, { config, ocrByBeat: { 1: '42 tests' } }).length, 0)
  assert.match(linePicture(cut, { config, ocrByBeat: { 1: 'tests passed' }, portrait: true }).join('\n'), /42/)
})
test('no vertical render is an error with the fix', () => {})
// build.test.mjs
test('a portrait cut runs focus before honesty; a landscape cut keeps its order', () => {})
// render-text.test.mjs (fake OCR through YT_OCR_BIN, a 2 s 540x960 clip as the render)
test('render text is read from the render the timeline picks and cached', () => {})
// qa-final-scan.test.mjs
test('a leak word readable only in the vertical crop is flagged on the portrait preview', () => {
  // the existing leak fixture at 1080x1920 with FAKE_OCR_LEAK_FROM: privacy-leak error on that beat
})
```

- [ ] **Step 2: Run them and see them fail**

Run: `cd ~/Desktop/web/youtube/yt-worktrees/shorts && node --test tools/roughcut/test/render-text.test.mjs tools/roughcut/test/picture.test.mjs tools/roughcut/test/build.test.mjs tools/roughcut/test/qa-final-scan.test.mjs`
Expected: FAIL.

- [ ] **Step 3: Implement** as specified.

- [ ] **Step 4: Run them**

Run: the same command. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
cd ~/Desktop/web/youtube/yt-worktrees/shorts && git add tools && git commit -m "Line vs picture, honesty and privacy read the vertical renders of a portrait cut"
```

---

### Task 10: QA reads a portrait cut right: plan pixels, headings, caption band, portrait strips

**Revised 2026-11-17.** No longer waits for a look sheet. The caption zone of a portrait cut is the kit's word slot (`shorts.kit.wordSlot`, under the spine when there is one), not the caption band. Reference strips for portrait shots are cut from the kit's own pieces (a fixture-style render of type, counter and spine), not from Card or Lines: `skills/motion-craft/refs/short-<piece>.portrait.hyperframes.json`. The rest of the task stands.



**Files:**
- Modify: `tools/roughcut/lib/qa-config.mjs` (`qaForCut(config, frame)`; `look.refW/refH` reshaped on a portrait frame)
- Modify: `tools/roughcut/lib/qa-plan.mjs` (`planScale(frame)`, Ruling 15; reframe samples' pans are not drift)
- Modify: `tools/roughcut/lib/qa-camera.mjs` (`linesInCaptionZone` takes a band `{ top, bottom }`)
- Modify: `tools/roughcut/lib/qa-heading.mjs` (a portrait shot has no heading: skipped)
- Modify: `tools/roughcut/lib/ref-strip.mjs` (`stripFile(scene, { portrait })` reads `<scene>.portrait.hyperframes.json`)
- Modify: `tools/roughcut/qa.mjs:238-242` (`th = qaForCut(config, frame)`), `:836` (portrait strips instead of the skip)
- Create: `skills/motion-craft/refs/card.portrait.hyperframes.json`, `lines.portrait.hyperframes.json` (cut from the approved sheet's renders)
- Test: `tools/roughcut/test/qa-portrait.test.mjs`

**Interfaces:**
- Produces:
  - `qaForCut(config, frame) -> qa`: `qaForFrame(config.qa, frame)`, and on a portrait frame `captionZone.top = captionBand.y0 / height`, `captionZone.bottom = captionBand.y1 / height`, and `look.refW/refH` by `readSize`.
  - `planScale(frame) = Math.max(frame.width, frame.height) / 3840`; `checkCamera`, `checkSpot*` multiply every `*Px` threshold by it.
  - `checkCamera` skips a sample pair whose later sample has `move: true` in the shot's `reframe.windows` (a planned follow move); an unplanned pan is still drift.
  - `linesInCaptionZone(lines, th)`: a line counts when its box sits between `th.top` and `th.bottom ?? 1`.

- [ ] **Step 1: Write the failing tests** in `tools/roughcut/test/qa-portrait.test.mjs`

```js
test('a 16:9 cut gets exactly the qa it had', () => assert.deepEqual(qaForCut(cfg, { width: 3840, height: 2160 }), qaForFrame(cfg.qa, { width: 3840, height: 2160 })))
test('a portrait cut reads the caption band and portrait reference strips', () => {
  const q = qaForCut(cfg, { width: 1080, height: 1920 })
  assert.equal(+q.captionZone.top.toFixed(4), +(700 / 1920).toFixed(4)); assert.equal(+q.captionZone.bottom.toFixed(4), +(1000 / 1920).toFixed(4))
})
test('plan thresholds halve on 1080x1920', () => assert.equal(planScale({ width: 1080, height: 1920 }), 0.5))
test('a planned follow move is not drift; an unplanned pan is', () => {})
test('the portrait strips exist and read', () => { for (const s of ['Card', 'Lines']) assert.ok(readStrip(stripFile(s, { portrait: true }))) })
```

- [ ] **Step 2: Run them and see them fail**

Run: `cd ~/Desktop/web/youtube/yt-worktrees/shorts && node --test tools/roughcut/test/qa-portrait.test.mjs`

- [ ] **Step 3: Implement**, then cut the two strips from the approved sheet renders with `node tools/roughcut/lib/ref-strip.mjs ~/Movies/yt/_stage-sheet/shorts-look/video <Card|Lines> "portrait, from the owner-approved Shorts look sheet <date>"` (add a `--portrait` flag that writes the `.portrait.` name and reads at the reshaped size).

- [ ] **Step 4: Run the new tests and the QA suite**

Run: `cd ~/Desktop/web/youtube/yt-worktrees/shorts && node --test tools/roughcut/test/qa-portrait.test.mjs && node --test tools/roughcut/test/qa*.test.mjs`
Expected: PASS, every existing QA test unchanged.

- [ ] **Step 5: Commit**

```bash
cd ~/Desktop/web/youtube/yt-worktrees/shorts && git add tools/roughcut skills/motion-craft/refs && git commit -m "QA on a portrait cut: plan pixels to scale, the caption band, follow moves, portrait reference strips"
```

---

### Task 11: The Shorts QA rules from the layout and the plans

**Revised 2026-11-17.** No longer waits for a look sheet. Thresholds come from config `shorts.qa` (Task 15). The safe zone reads the kit layout of the `Short` scene and the word-slot captions instead of Card and Lines. `checkEndsOnResult` reads "the last beat is a stand-in" instead of a card. `checkFollowMoves` counts per Ruling 31. Added, each with a failing test first:
  - `checkFirstFrame` also errors when frame 0 has more than `firstFrameMaxWords` OCR words or text over `firstFrameMaxTextShare` of the frame: `frame 0 is <n> words of text; it shows the hook over real picture`.
  - `checkEdgeText(rowsByPanel, th)`, `shorts-edge-text`, error: text cut at a frame or panel edge, per panel box (`edgeText` read inside each box). The pending case: the look sheet's follow "1 1" and crop "TOP-010000" at a reframe window edge. Message: `text is cut at the <edge> edge of the <panel> at <t> s`.
  - `checkWhiteFlash(lumaRows, th)`, `shorts-white-flash`, error: a frame, or a share of the frame over `whiteFlash.share`, brighter than `whiteFlash.luma` between dark frames: `a white flash at <t> s on the dark stage`.
  - `checkInsetText(shots, kit)`, `shorts-inset-text`, error: a hero in a box whose source text reads under 36 px: `the footage in beat <n> is shrunk into a box; its text is <h> px, under 36 px`.
  - `checkIllustrationRun(shots, th)`, `shorts-illustration-run`: stand-in in a row over 4 s warns, over 6 s errors: `<s> s of stand-in in a row`.
  - `checkFootageShare(shots, timing, th)`, `shorts-footage-share`, warn: hero-size footage under half the runtime, or the artifact under 30% or not at the end.
  - `checkPanelFill(shots)`, `shorts-panel-fill`, error: bars inside a hero box, or a pixel source at a scale that is not whole.
  - `checkHoldMotion(shots, timing, th)`, `shorts-hold-motion`, warn: nothing lands or moves within 0.5 s of a beat's start.
  - `checkEncode(file, th)`, `shorts-encode`, error: the review copy or export under 8 Mbps: `<file> is <m> Mbps; a Short is at least 8`.



**Files:**
- Create: `tools/roughcut/lib/qa-shorts.mjs`
- Modify: `tools/roughcut/qa.mjs` (`shortsChecks(I, flag)` after `planChecks`, on a portrait frame)
- Test: `tools/roughcut/test/qa-shorts.test.mjs`

**Interfaces:**
- Consumes: `captionBoxes` (Task 7), `cardLayout`/`linesLayout` (Task 5), each focus shot's `reframe` and `samples` (Tasks 3, 4), `config.shorts`.
- Produces (each returns flags `{ beat, rule, severity, t?, evidence }`; messages exact):
  - `checkSafeZone({ beats, shots, cues, config })`, rule `shorts-safe-zone`, error. A reframe target box (target times the pan) outside the safe box on any sample: `the target "<text>" sits at <x0>-<x1>, <y0>-<y1>, outside the safe box 65-888, 290-1250, at <t> s`. A target never found: `the follow target "<text>" was never found, so the window could not follow it`. A caption box or a Card or Lines text box outside: `the caption "<words>" box runs to <edge>` / `the <Card|Lines> text runs to <edge>`. Footage text outside the box is not checked (it is picture).
  - `checkLength(totalSec, config)`, `shorts-length`, error: `the Short is <m:ss.s>; it runs 15 to 40 s`.
  - `checkVoiceStart(firstVoiceSec | null, { final })`, `shorts-voice-start`: over 0.3 s is an error `the hook voice starts at <s> s; it starts within 0.3 s of frame 0`; null warns `no voice yet` (error with `final`, Ruling 18).
  - `checkFirstFrame({ firstShare, cues, firstShot, final })`, `shorts-first-frame`, error: no picture (the `empty-start` measure under its threshold) or no text at 0 (no cue starting at 0 and no Card/Lines on beat 1): `frame 0 has no picture` / `frame 0 has no text: the hook's first caption chunk starts at <s> s`; no voice yet warns (Ruling 18).
  - `checkEndsOnResult(raw, shots)`, `shorts-ends-on-result`, error: `the last beat shows <shows>; a Short ends on the result (built or shows: artifact)` / `the last beat is a <Card|Lines>; a Short ends on the result, not a card`.
  - `checkCropScale(shots, config, raw)`, `shorts-crop-scale`: upscale above 1.25 warns, above 1.5 errors: `the window is shown at <k>x (1215x2160 needs a 4K recording; this one is <w>x<h>)`; a `sharp` source prints a note line only (Ruling 5).
  - `checkTextSize(shots, config)`, `shorts-text-size`, error: `the target text is <h> px tall on the 1080x1920 frame; it needs <minTextPx> px (shorts.reframe.minTextPx) to read on a phone`.
  - `checkFollowMoves(shots, motion, config)`, `shorts-follow-moves`, warn: `<n> follow moves and <m> transitions, over the budget of <b>` (config `motion.transitions.budget`).

- [ ] **Step 1: Write the failing tests** in `tools/roughcut/test/qa-shorts.test.mjs`: one test per rule with a passing and a failing input, the exact messages above, the values from config (65, 888, 290, 1250, 0.3, 15, 40, 1.25, 1.5, the approved `minTextPx`). Plus: a 1920x1080 recording under follow gives the `1.78x` error; the same with `sharp` gives only the note; a target at the recording's edge gives the safe-zone error and no exception.

- [ ] **Step 2: Run them and see them fail**

Run: `cd ~/Desktop/web/youtube/yt-worktrees/shorts && node --test tools/roughcut/test/qa-shorts.test.mjs`

- [ ] **Step 3: Implement** the rules and `shortsChecks` (reads the Short's `captions.json`, the timing for the first voice piece, the preview's first frame through the `emptyStart` read). Add the rules that belong to the whole cut (`shorts-length`, `shorts-follow-moves`, `shorts-ends-on-result`) to `GLOBAL_RULES`.

- [ ] **Step 4: Run them and the QA suite**

Run: `cd ~/Desktop/web/youtube/yt-worktrees/shorts && node --test tools/roughcut/test/qa-shorts.test.mjs && node --test tools/roughcut/test/qa*.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
cd ~/Desktop/web/youtube/yt-worktrees/shorts && git add tools/roughcut && git commit -m "Shorts QA: safe zone, length, voice start, first frame, ends on the result, crop scale, text size, follow moves"
```

---

### Task 12: Shorts QA: no foreign watermark, no synthetic voice

**Status: done** (commit da58b8d, see the ledger).

**Files:**
- Modify (or create, when it runs before Task 11): `tools/roughcut/lib/qa-shorts.mjs`, `tools/roughcut/qa.mjs`
- Test: `tools/roughcut/test/qa-shorts.test.mjs`

**Interfaces:**
- Produces:
  - `checkMediaOrigin(raw, { root, config })`, `shorts-no-watermark`, error: every media file resolves under one of `config.paths.raw` (against the video root), the casts folder, or the video's output folder: `media "<key>" is <file>, outside raw, casts and the output folder; a Short uses only the original recordings`.
  - `checkCornerText(cornerLines)`, `shorts-no-watermark`, warn: OCR of the four corners (each 25% by 12% of the frame) of the first, middle and last frame of each beat of the preview names a platform (`config.shorts.platformWords`, new: `["tiktok", "capcut", "instagram", "reels", "youtube shorts", "inshot"]`, with a `why`): `"<word>" in the <corner> corner at <t> s: a platform's watermark?`.
  - `checkNoSynthetic({ voiceFile, pieces, exists, read })`, `shorts-no-synthetic`, error: `voice.file` or any `pieces[].file` of `shorts/<name>/voice.json` has a clone sidecar (`sidecarFor`) whose `clone` is true: `the Short's reading uses <file>, a cloned voice; a Short is the owner's own voice only`. No reading yet: nothing (Ruling 19).

- [ ] **Step 1: Write the failing tests**: a media path in `~/Downloads` fails; one under `raw/` passes; a corner OCR "TikTok" warns; a piece with a sidecar `{ clone: true }` fails; a sidecar with `clone: false` or none passes.

- [ ] **Step 2: Run them and see them fail**

Run: `cd ~/Desktop/web/youtube/yt-worktrees/shorts && node --test tools/roughcut/test/qa-shorts.test.mjs`

- [ ] **Step 3: Implement**, adding `platformWords` and its `why` to config `shorts`.

- [ ] **Step 4: Run them**

Run: the same command, then `node --test tools/roughcut/test/qa*.test.mjs`. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
cd ~/Desktop/web/youtube/yt-worktrees/shorts && git add config tools/roughcut && git commit -m "Shorts QA: only original recordings, no platform watermark, no cloned voice"
```

---

### Task 13: Build at Short sizes, plan 1's minors, end to end, docs

**Revised 2026-11-17.** The end to end test adds a `shorts.style` (a fixture), a `Short` shot with one type line on the hook beat, and asserts the timeline plays the one Short render beat by beat. Its QA asserts add no `shorts-edge-text` and no `shorts-white-flash`. The docs step also covers `commands/shorts.md` (Task 20).


**Files:**
- Modify: `tools/motion/lib/cache.mjs` (`profileFor(name, format)`: draft scale 0.5 on a portrait format, Ruling 14), `tools/motion/render.mjs:90-105` (the draft source copy at the profile's scale), `tools/roughcut/focus.mjs` (passes the format)
- Modify: `tools/core/lib/short.mjs` (`shortOf` on real paths), `tools/roughcut/cut.mjs:60` (no list inside `shorts/<name>/` takes that Short's `cut.json`), `tools/roughcut/lib/cut.mjs:49` (relative media against `root`; `readCut(raw, { config, root })`, every caller passes `root`)
- Modify: `docs/how-to/make-shorts.md` (frame, the look sheet command, drafts at 540x960, QA rules), `docs/reference/cut-list.md`
- Test: `tools/motion/test/cache.test.mjs`, `tools/core/test/short.test.mjs`, `tools/roughcut/test/short-context.test.mjs`, `tools/roughcut/test/short-reframe-e2e.test.mjs`

**Interfaces:**
- Produces: `profileFor(name, format = null) -> profile` (landscape: today's profiles exactly); `shortOf(file, root)` compares `fs.realpathSync.native` of the existing parts; `readCut(raw, { config, root = null })`.

- [ ] **Step 1: Write the failing tests**

```js
// cache.test.mjs
test('a portrait draft is half size, a landscape draft a third as before', () => {
  assert.equal(profileFor('draft', { width: 1080, height: 1920 }).scale, 0.5)
  assert.deepEqual(profileFor('draft', { width: 3840, height: 2160 }), PROFILES.draft)
})
// short.test.mjs
test('shortOf sees a Short through a symlinked video folder', () => { /* symlink tmp/v -> tmp/real; shortOf('tmp/v/shorts/a/cut.json', 'tmp/real') is the Short */ })
// short-context.test.mjs
test('yt cut preview with no list inside shorts/demo/ previews the Short', () => {})
test('a relative media path resolves against the video root in build and lint alike', () => {})
```

`tools/roughcut/test/short-reframe-e2e.test.mjs` (skip without ffmpeg or the engine, timeout 900000): a tmp video folder with a 3840x2160 4 s clip (`testsrc2` plus `drawtext` "TIMER 10"), a long `cut.json` of two beats, `shorts/demo/cut.json` with a follow beat (hook, `voice`, `emphasis`) and a crop beat, `YT_OCR_BIN` the fake OCR with `FAKE_OCR_TEXT='TIMER 10'`. Through `yt cut` with `YT_PROJECT: ''`: `lint`, `focus`, `timeline`, `preview`, `qa`. Assert:
- lint exit 0, no `needs frame`;
- the focus drafts are 540x960 (ffprobe);
- the preview is 1080x1920;
- the QA report has no `shorts-safe-zone`, `shorts-crop-scale` or `shorts-text-size` flag, and has `shorts-voice-start` as a warning `no voice yet`;
- every long-video output's hash is unchanged (plan 1's snapshot helper from `short-e2e.test.mjs`).

- [ ] **Step 2: Run them and see them fail**

Run: `cd ~/Desktop/web/youtube/yt-worktrees/shorts && node --test tools/motion/test/cache.test.mjs tools/core/test/short.test.mjs tools/roughcut/test/short-context.test.mjs`

- [ ] **Step 3: Implement**, then the docs.

- [ ] **Step 4: Run the end to end test and the whole suite**

Run: `cd ~/Desktop/web/youtube/yt-worktrees/shorts && taskpolicy -c background node --test tools/roughcut/test/short-reframe-e2e.test.mjs && YT_TEST_JOBS=4 taskpolicy -c background npm test`
Expected: PASS. A failure in the e2e test is a real fault: fix it in the task that owns it, not in the test.

- [ ] **Step 5: Commit**

```bash
cd ~/Desktop/web/youtube/yt-worktrees/shorts && git add tools docs && git commit -m "Short drafts at 540x960; shortOf through symlinks, the Short's own list by default, media against the video root; end to end"
```

- [ ] **Step 6: Report** to the lead in the owner's short format: what changed, the test count and result, the look verdict and the minimum text height, the captions engine, and what plans 3 and 4 inherit (`shorts/<name>/voice.json` for `shorts-no-synthetic`; `captions.json`; the Shorts QA rules a final build needs a voice for). Then the fresh review of the whole branch runs.

---

### Task 14: Footage reach in Short lint

Replaces plan 1's exact-seconds check (Ruling 22).

**Files:**
- Modify: `tools/roughcut/lib/short-lint.mjs` (`spanProblem`, `fromProblems`), `tools/roughcut/lib/qa-shorts.mjs` (export `mediaOutside(raw, { root, config })` shared with lint), `schema/cut.schema.json` (`reach` on a beat and on `frame.bottom`)
- Modify: `docs/reference/cut-list.md`, `docs/how-to/make-shorts.md`
- Test: `tools/roughcut/test/short-lint.test.mjs`, `tools/roughcut/test/frame-lint.test.mjs`

**Interfaces:**
- Produces: `mediaOutside(raw, { root, config }) -> [{ key, file, where }]`; `checkMediaOrigin` maps it to flags as before.
- Messages: `this beat runs <a> to <z> s of <file>, past long beat <n>'s <c> to <d> s; say which moment it shows in reach: { "moment": "..." }`; `this beat plays <file>, not long beat <n>'s <file>; say which moment it shows in reach: { "moment": "..." }`; `from goes back to long beat <n> after long beat <m>; a Short keeps real order`; `media "<key>" is <file>, outside <where>; a Short uses only the original recordings and renders from real code`.

- [ ] **Step 1: Change the exact-seconds tests and add the new ones**: a span past the long beat with no `reach` fails with the first message; the same with `reach: { moment: "the boss fight, same take" }` passes; another file of the same moment without `reach` fails, with it passes; a stack bottom outside its span needs its own `reach`; beats from 3 then 2 fail with the order message, 2 then 2 pass; a media file outside raw and output fails at lint.
- [ ] **Step 2: Run** `node --test tools/roughcut/test/short-lint.test.mjs tools/roughcut/test/frame-lint.test.mjs`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement**, docs in the same change.
- [ ] **Step 4: Run** the same command and `node --test tools/roughcut/test/qa-shorts.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** `Short lint: footage may reach past the long cut's seconds with reach, real order kept, only original media`.

---

### Task 15: `shorts.style`, `shorts.kit` and `shorts.qa`, and the refusal without a style

**Files:**
- Create: `schema/short-style.schema.json`, `tools/motion/lib/short-style.mjs`, `tools/motion/test/fixtures/styles/{plain,stepped}.json` (fixture styles: one `set` style on Inter, one `slam` style on JetBrains Mono; neither is ep1's colours)
- Modify: `schema/video.schema.json` (`shorts.style` by `$ref`, `shorts.kit`, `shorts.qa`; drop `captionBand`), `config/defaults.json` (`shorts.kit` and `shorts.qa` with a `why` each, no style, no `captionBand`), `tools/roughcut/lib/short-lint.mjs` (the refusal)
- Test: `tools/motion/test/short-style.test.mjs`, `tools/roughcut/test/short-lint.test.mjs`, `tools/core/test/config*.test.mjs`

**Interfaces:**
- Produces:
  - `styleProblems(style) -> string[]` (schema plus `faceOf`), `styleOf(config) -> style` (throws Ruling 24's sentence when missing, the problems when wrong), `NO_STYLE` (that sentence), `styleCss(style) -> ':root{--s-stage:..;--s-ink:..;...}'` plus the face rule.
  - `kitOf(config) -> config.shorts.kit` with the word slot moved under the spine when asked: `wordSlot(kit, { spine })`.
  - `shorts.qa` keys (Task 11 reads them): `voiceStartSec 0.3`, `firstFrameMaxWords 12`, `firstFrameMaxTextShare 0.25`, `whiteFlash { luma: 200, share: 0.2 }`, `illustrationWarnSec 4`, `illustrationErrorSec 6`, `footageShare 0.5`, `artifactShare 0.3`, `heroShare 0.33`, `holdSec 0.5`, `minMbps 8`.
- [ ] **Step 1: Failing tests**: both fixtures pass `styleProblems`; a style with a face that is not embedded names it; a palette colour `red` is refused; `styleOf(defaults)` throws `NO_STYLE`; defaults have `shorts.kit.column` `{ x0: 68, x1: 886 }` and no `shorts.style` and no `captionBand`; `styleCss` writes one variable per role; lint on a Short with no style lists `NO_STYLE`; a portrait list outside `shorts/` gets no such problem.
- [ ] **Step 2: Run** `node --test tools/motion/test/short-style.test.mjs tools/roughcut/test/short-lint.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same plus `node --test tools/core/test/*.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** `Shorts style: each video names its own look in shorts.style; a Short build refuses without one`.

---

### Task 16: One render lock, the renderer's ffmpeg at 6 threads, the review encode

**Files:**
- Create: `tools/core/lib/render-lock.mjs`, `tools/motion/bin/ffmpeg-capped` (executable sh), `tools/motion/lib/review-encode.mjs`
- Modify: `tools/motion/lib/hf.mjs` (`renderProject` takes the lock, sets `HYPERFRAMES_FFMPEG_PATH` and `YT_REAL_FFMPEG`)
- Test: `tools/core/test/render-lock.test.mjs`, `tools/motion/test/hf.test.mjs`, `tools/motion/test/review-encode.test.mjs`

**Interfaces:**
- Produces:
  - `lockDir(env = process.env) -> string`; `withRenderLock(what, fn, { dir, env, wait = sleepMs, alive = pidAlive, log }) -> fn()` (sync; Ruling 33).
  - `cappedEnv(env = process.env) -> { HYPERFRAMES_FFMPEG_PATH, YT_REAL_FFMPEG }`.
  - `reviewArgs(src, out) -> string[]` (Ruling 35, exact), `reviewEncode(src, out, { run })`.
- [ ] **Step 1: Failing tests**: two `withRenderLock` calls on one dir run one after the other (the second waits while `owner.json` names a live pid); a dead pid's lock is taken over; `YT_RENDER_LOCK_HELD=1` runs `fn` without touching the dir; the lock is gone after `fn` throws. `ffmpeg-capped` with a fake `YT_REAL_FFMPEG` (an `echo` script) turns `-threads 18` into `-threads 6`, `-threads 0` into `-threads 6`, keeps `-threads 4`, and passes every other argument as is (spaces kept). `renderProject` with a fake `run` passes `HYPERFRAMES_FFMPEG_PATH` in the render call's env and takes the lock for a render, not for a still. `reviewArgs` holds `-b:v 12M -minrate 12M -maxrate 12M -bufsize 12M`, `nal-hrd=cbr`, `-tune animation`, `-threads 6`.
- [ ] **Step 2: Run** `node --test tools/core/test/render-lock.test.mjs tools/motion/test/hf.test.mjs tools/motion/test/review-encode.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same. Expected: PASS. Then one real 2 s render (`hf-alpha.test.mjs`) while `ps` shows the renderer's ffmpeg with `-threads 6`.
- [ ] **Step 5: Commit** `One render lock for every render; the renderer's own ffmpeg capped at 6 threads; review copies at constant 12 Mbps`.

---

### Task 17: Kit pieces, type: the column, `slam` and `set`, the word slot

**Files:**
- Create: `tools/motion/lib/short-time.mjs` (frame maths: `frameOf`, `steps`, `ease` by name, `rng`), `tools/motion/lib/short-type.mjs` (pure layout), `tools/motion/hf/_shorts/html.mjs` (`fr`, `pos`, `between`, `typeStyle`), `tools/motion/hf/_shorts/type.mjs`
- Test: `tools/motion/test/short-type.test.mjs`, `tools/motion/test/short-time.test.mjs`

**Interfaces:**
- Produces:
  - `fitSize(text, kit, style) = min(kit.sizeCap, (kit.column.x1 - kit.column.x0) / (chars * style.face.advance))`; throws when under `kit.minTextPx`: `"<text>" is <n> characters; at <px> px it reads under 36 px. Shorten the key phrase (at most 3 words)`.
  - `typeLayout(lines, kit, style) -> [{ text, size, x, y, w, h }]`: lines stacked upward from the word slot's bottom, `kit.lineGap` apart.
  - `typeHtml({ lines: [{ text, at }], until }, ctx) -> string`: each line enters by `style.entrance` (`slam`: seeded blocks in the stage colour removed in `n` steps on the stepped clock, a share open on frame 0; `set`: an eased rise and settle over `motion.enterSec` with `easeOut`), earlier lines leave by `style.exit` (`climb`: dim to the `dim` role and step up; `cut`: gone on the frame the next line starts).
- [ ] **Step 1: Failing tests**: `fitSize('SPEEDRUN', kit, plain)` equals `818 / (8 * advance)` capped at 188; a 40-character line throws the 36 px sentence; `typeLayout` of two lines puts the second's bottom at `wordSlot.y1` and the first above it; `typeHtml` with `slam` at 0 already shows part of the line at frame 0 and the whole line by the last step; with `set` the frame list ends on the rest position and nothing changes after it (no idle drift); no colour literal appears in the HTML (only `var(--s-...)`).
- [ ] **Step 2: Run** `node --test tools/motion/test/short-type.test.mjs tools/motion/test/short-time.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement**, porting the ep1 mechanics (`fit`, `slam`, `cover`, the climb) with every look value from `style`.
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `Shorts kit: the type column, the slam and set entrances, the word slot`.

---

### Task 18: Kit pieces, picture: hero panel, counter, spine, depth move, stand-in

**Files:**
- Create: `tools/motion/hf/_shorts/hero.mjs`, `counter.mjs`, `spine.mjs`, `depth.mjs`, `standin.mjs`, `tools/motion/lib/short-hero.mjs` (cover fit, whole-number pixel scale, the ffmpeg filter)
- Test: `tools/motion/test/short-pieces.test.mjs`

**Interfaces:**
- Produces:
  - `coverRect(src {w,h}, box {w,h}, focus {x,y}?) -> { x, y, w, h }` inside the picture's edges; `pixelScale(src, box) -> integer` (throws when below 1); `heroFilter(hero, src, box) -> string` (`crop,scale=:flags=lanczos` or `neighbor`, `negate,hue=h=180` for `invert`, `eq=brightness=` for `dim`).
  - `heroHtml({ id, box, at, until }, ctx)` (a canvas clip of the prepared frames), `counterHtml({ to, from = 0, at, sec, fill: 'trace'|'bar'|'grid'|'checks', data }, ctx)` (value and fill driven by one eased clock; the finish from `motion.punch`; throws when `data` does not end at `to`), `spineHtml({ steps, current, at }, ctx)` (cells at the top of the safe box, a cell fills when its step ends and stays), `depthAttrs({ from, to, cause {x,y}, at }, ctx)` (old picture out from the cause point, new one in, over `motion.depthSec`), `standInHtml({ heading, at, until }, ctx)` (the heading holds the word "illustration"; throws over `kit.standInMaxSec`).
- [ ] **Step 1: Failing tests**: `coverRect` of 3840x2160 into 818x700 stays inside the picture and keeps the box aspect within 1%; `pixelScale` of 256x240 into 818x700 is 2 and a 1.5 would throw; `heroFilter` for `invert` holds `negate,hue=h=180`; `counterHtml` to 42 shows `0` at its start frame and `42` at its end frame with the trace's width growing on the same frames, and refuses `data` ending at 41; `spineHtml` with 3 steps draws 3 cells and step 1 stays filled after step 2 starts; `depthAttrs` without a cause throws `a depth move needs a cause`; `standInHtml` without "illustration" in the heading throws, and over 4 s throws.
- [ ] **Step 2: Run** `node --test tools/motion/test/short-pieces.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement**, porting the ep1 counter, trace, spine and depth mechanics with every look value from `style`.
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `Shorts kit: hero panel, counter and fill, progress spine, depth move, stand-in`.

---

### Task 19: The `Short` scene, one render, one clip per beat

**Files:**
- Create: `tools/motion/hf/Short/scene.mjs`, `tools/motion/lib/short-props.mjs`
- Modify: `tools/motion/lib/shots.mjs` and `tools/motion/lib/props.mjs` (the Short composition and its checks), `tools/motion/render.mjs` (fills `timing` and `heroes`, prepares hero frames), `tools/roughcut/cut.mjs` (`focusMedia`, Ruling 29), `tools/roughcut/build-timeline.mjs` (`{ file, inSec }` entries), `tools/roughcut/lib/short-lint.mjs` (Card and Lines out, Ruling 30; one Short shot; the budget, Ruling 31)
- Modify: `docs/how-to/make-shorts.md`
- Test: `tools/motion/test/short-scene.test.mjs`, `tools/roughcut/test/short-timeline.test.mjs`, `tools/roughcut/test/frame-lint.test.mjs`

**Interfaces:**
- Consumes: Tasks 15, 17, 18.
- Produces: `shortProps({ cut, raw, config, root, shot }) -> props` (`timing: [{ beat, start, dur }]`, `heroes: { <beat>: file }`); `build(props, ctx)` in the scene; `focusMedia(ctx)` entries `{ file, inSec }`.
- [ ] **Step 1: Failing tests**: a Short shot with type on beat 1 and a counter on beat 2 builds one page whose length is the cut's length and whose beat-2 pieces start at beat 2's start; a beat with no piece and no footage is refused (`beat <n> has nothing to draw`); `runTimeline` with `{ file, inSec: 4.2 }` writes that clip from 4.2 s; a Card shot in a Short is a lint error with Ruling 30's text; two depth moves, one follow move and three spine moves count 4 against a budget of 3.
- [ ] **Step 2: Run** `node --test tools/motion/test/short-scene.test.mjs tools/roughcut/test/short-timeline.test.mjs tools/roughcut/test/frame-lint.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.** One draft render of a fixture Short at 540x960 under the lock; look at stills at 0, 0.5 s and each beat.
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `The Short scene: kit pieces per beat from the Short's motion list, rendered once, played beat by beat on the timeline`.

---

### Task 20: `commands/shorts.md`, the drafting brief

**Files:**
- Create: `commands/shorts.md`
- Modify: `docs/how-to/make-shorts.md`, the command list test if one pins the commands folder
- Test: `tools/core/test/commands*.test.mjs` (whatever already checks commands), plus a text check that the file names the steps

- [ ] **Step 1: Write** the brief from the spec's "Drafting a Short with the kit": the six steps, the style bakeoff (2 or 3 directions from reference study on one real beat, the owner picks at the style gate, the pick goes in `shorts.style`; a video reuses another's style only on the owner's say), the self-checks (lint, Shorts QA on the draft, privacy OCR at 3 to 4 fps, one still a second), the storyboard strip (`yt cut strip`) for the storyboard gate, the phone look check (`yt cut review`) after the owner's yes, then the Resolve build. Owner gates 1 to 9 named. Plain text, no em-dashes.
- [ ] **Step 2: Run** the commands tests. Expected: PASS.
- [ ] **Step 3: Commit** `commands/shorts.md: how a Short is drafted with the kit, with the style bakeoff`.

---

## Captions engine spike result

2026-11-17: PASS. A transparent 1080x1920 kit page rendered by HyperFrames 0.9.40 with `--format mov -q draft` comes out as ProRes 4444, `pix_fmt=yuva444p12le`. At 0.5 s the corner pixel (10, 10) is `{ r: 0, g: 0, b: 0, a: 0 }` and the box pixel (540, 880) is `{ r: 26, g: 26, b: 26, a: 255 }` (#1a1a1a, fully opaque). Engine kept: `shorts.look.captions.engine` stays `"hyperframes"`, so the captions draw in Martian Mono SemiExpanded like the rest of the 06 look. Test: `tools/motion/test/hf-alpha.test.mjs`.

## Look sheet verdict

2026-11-17: the owner first said yes, then withdrew it: "looks awful". The sheet is replaced by Task 8 (storyboard strip and phone look check) and the per-video style (Task 15). No look goes to the owner from this plan.
