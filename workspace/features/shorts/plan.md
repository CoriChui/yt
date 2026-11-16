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
