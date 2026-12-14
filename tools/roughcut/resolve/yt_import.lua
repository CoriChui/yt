-- DaVinci Resolve menu script (Workspace > Scripts > yt_import). Installed by `yt cut install-resolve`,
-- which writes the path of the next import (<outputBase>/next-import.lua) in place of the token below.
-- Imports the timeline `yt cut timeline` prepared last into the video's own Resolve project, adds a
-- timeline marker for every beat, and writes a short report that `yt build` reads. It only runs when
-- that project is the open one: it saves any other open project first, then loads the video's own project (created only
-- when resolve.createProject says so). It never closes, deletes or edits another project.

local nextImport = "__NEXT_IMPORT__"

-- A waiting task file beside the import file (next-prune.lua from yt cut prune-resolve, next-smoke.lua
-- from yt doctor --resolve-smoke, next-probe-music.lua from yt cut probe-music) runs instead of an import,
-- once, and is deleted. The task writes its own report. A task that returns "waiting" (the music probe, when
-- its own project is not the open one) is left in place and the import goes ahead as usual.
local dir = nextImport:match("^(.*)/[^/]*$") or "."
for _, name in ipairs({ "next-prune.lua", "next-smoke.lua", "next-probe-music.lua" }) do
  local path = dir .. "/" .. name
  local f = io.open(path, "r")
  if f then
    f:close()
    local okTask, errTask = pcall(dofile, path)
    if not (okTask and errTask == "waiting") then
      os.remove(path)
      if not okTask then
        local e = io.open(dir .. "/task-error.txt", "w")
        if e then e:write("error=" .. tostring(errTask) .. "\ndone=yes\n") e:close() end
      end
      return
    end
  end
end

-- A one-time import (next-import-once.lua, a Short's hand-off written by yt build --resolve just for its click)
-- wins over next-import.lua and is deleted once read, so the long video's import file is never replaced.
local spec
local once = dir .. "/next-import-once.lua"
local fOnce = io.open(once, "r")
if fOnce then
  fOnce:close()
  spec = dofile(once)
  os.remove(once)
else
  spec = dofile(nextImport)
end
-- the report is written to a part file and renamed when done, so a reader never sees half of it
local out = io.open(spec.report .. ".part", "w")
local function log(k, v) out:write(k .. "=" .. tostring(v) .. "\n") end

-- Make the video's own project the open one. Another open project is saved first, so nothing of it is lost, and is
-- then left alone (never closed, deleted or edited). A project Resolve does not have is created only when the
-- config says so (create); by default it is refused. Returns the project and the name it switched from, or nil.
local function ensureProject(pm, want, create)
  local proj = pm:GetCurrentProject()
  if proj and proj:GetName() == want then return proj, nil end
  local from = proj and proj:GetName() or nil
  if proj and pm:SaveProject() == false then
    error("Resolve has \"" .. from .. "\" open and could not save it, so it was not switched to this video's project \"" .. want .. "\". Nothing was changed.")
  end
  local loaded = pm:LoadProject(want)
  if not loaded and create then loaded = pm:CreateProject(want) end
  if not loaded then
    error("Resolve has no project named \"" .. want .. "\" (this video's project)." .. (from and (" The open project \"" .. from .. "\" was saved and left open.") or "") .. " Create it in Resolve (File > Project Manager), or set resolve.createProject to true in video.json, then run again.")
  end
  return loaded, from
end

-- A timeline name the project already has gets the seconds added to its stamp ("... 14:05" becomes "... 14:05:37"),
-- so a second import in the same minute still lands and yt cut prune-resolve still reads the stamp. A name with no
-- stamp gets " HH:MM:SS". A Resolve that cannot list its timelines keeps the name as it is.
local function freeName(proj, want)
  local taken = {}
  local okList = pcall(function()
    for i = 1, proj:GetTimelineCount() do
      local t = proj:GetTimelineByIndex(i)
      if t then taken[t:GetName()] = true end
    end
  end)
  if not okList or not taken[want] then return want end
  local base = want:match("%d%d%d%d%-%d%d%-%d%d %d%d:%d%d$") and (want .. ":" .. os.date("%S")) or (want .. " " .. os.date("%H:%M:%S"))
  local name, n = base, 1
  while taken[name] do
    n = n + 1
    name = base .. "-" .. n
  end
  return name
end

local ok, err = pcall(function()
  local r = resolve or Resolve()
  local pm = r:GetProjectManager()
  local want = spec.project
  if want == nil or want == "" then want = "yt" end
  local proj, from = ensureProject(pm, want, spec.createProject == true)
  if from then log("switched_from", from) end
  log("project", proj:GetName())
  local mp = proj:GetMediaPool()
  -- An update of the timeline Resolve already has (spec.patch, from lib/resolve-patch.mjs): each changed beat's clip plays a new
  -- file, put in with MediaPoolItem:ReplaceClip, so its place, in point and length stay. Only a clip that sits where the
  -- build says and plays the old file is touched. Anything that does not match, or any refusal, is logged as patch=failed and
  -- the import below goes on as a full import (a new timeline), so a half-updated timeline is never the answer.
  if spec.patch then
    local okp, why = pcall(function()
      local target
      for i = 1, proj:GetTimelineCount() do
        local t = proj:GetTimelineByIndex(i)
        if t and t:GetName() == spec.patch.timeline then target = t end
      end
      if not target then return "Resolve has no timeline named " .. spec.patch.timeline end
      local startF = target:GetStartFrame()
      local found = {}
      for ti = 1, (target:GetTrackCount("video") or 0) do
        for _, it in pairs(target:GetItemListInTrack("video", ti) or {}) do
          if type(it) == "userdata" and ti == 1 then
            local m = it:GetMediaPoolItem()
            found[it:GetStart() - startF] = m
          end
        end
      end
      local items = {}
      for _, c in ipairs(spec.patch.clips) do
        local m = found[c.frame]
        if not m then return "no clip on V1 at frame " .. c.frame .. " (beat " .. c.beat .. ")" end
        if (m:GetClipProperty("File Path") or "") ~= c.oldFile then return "beat " .. c.beat .. " plays another file than the last import" end
        items[#items + 1] = { m = m, c = c }
      end
      for _, x in ipairs(items) do
        if not x.m:ReplaceClip(x.c.newFile) then return "Resolve refused to replace the media of beat " .. x.c.beat end
      end
      proj:SetCurrentTimeline(target)
      log("timeline", target:GetName())
      log("patched", #items)
      return nil
    end)
    if okp and why == nil then
      log("patch", "ok")
      pm:SaveProject()
      return
    end
    log("patch", "failed")
    log("patch_error", tostring(okp and why or why):gsub("\n", " "))
  end
  local name = freeName(proj, spec.timelineName)
  if name ~= spec.timelineName then log("renamed_from", spec.timelineName) end
  local tl = mp:ImportTimelineFromFile(spec.fcpxml, { timelineName = name, importSourceClips = true })
  if not tl then error("Resolve could not import " .. spec.fcpxml) end
  proj:SetCurrentTimeline(tl)
  log("timeline", tl:GetName())
  -- the timeline's size: a timeline that took the project's size instead of the hand-off's (a 9:16 Short in a 16:9
  -- project) gets its own custom size. The build fails the import when the final size is still wrong.
  local function size()
    local okw, w = pcall(function() return tl:GetSetting("timelineResolutionWidth") end)
    local okh, h = pcall(function() return tl:GetSetting("timelineResolutionHeight") end)
    return okw and tonumber(w) or nil, okh and tonumber(h) or nil
  end
  local w, h = size()
  if spec.width and spec.height and (w ~= spec.width or h ~= spec.height) then
    local set = tl:SetSetting("useCustomSettings", "1")
    set = tl:SetSetting("timelineResolutionWidth", tostring(spec.width)) and set
    set = tl:SetSetting("timelineResolutionHeight", tostring(spec.height)) and set
    log("size_set", set and "yes" or "failed")
    w, h = size()
  else
    log("size_set", "no")
  end
  if w then log("width", w) end
  if h then log("height", h) end
  -- The owner's Fairlight preset (resolve.masterPreset: the master bus limiter and the loudness meter) on the new
  -- timeline. ApplyFairlightPresetToCurrentTimeline takes only a preset GetFairlightPresets lists. A preset saved from a
  -- plugin's own preset menu (the Limiter's "yt master") is a plugin preset, never listed, and Resolve refuses it on
  -- every import; so the name is checked against the list first and reported as "absent", without the call. A Resolve
  -- that cannot list them goes straight to the call. Every step is guarded: the import goes on, and yt build prints one line.
  local preset = spec.masterPreset or ""
  if preset == "" then
    log("master_preset", "off")
  else
    log("master_preset_name", preset)
    local listed
    local okl, names = pcall(function() return proj:GetFairlightPresets() end)
    if okl and type(names) == "table" then
      listed = {}
      for _, n in pairs(names) do listed[#listed + 1] = tostring(n) end
    end
    local found = listed == nil
    for _, n in ipairs(listed or {}) do if n == preset then found = true end end
    if not found then
      log("master_preset", "absent")
      log("master_preset_listed", table.concat(listed, ","))
    else
      local okp, applied = pcall(function() return proj:ApplyFairlightPresetToCurrentTimeline(preset) end)
      if not okp then
        log("master_preset", "missing")
        log("master_preset_error", tostring(applied):gsub("\n", " "))
      elseif applied then
        log("master_preset", "applied")
      else
        log("master_preset", "refused")
      end
    end
  end
  log("frames", tl:GetEndFrame() - tl:GetStartFrame())
  local items, offline = 0, 0
  for _, it in pairs(tl:GetItemListInTrack("video", 1) or {}) do
    if type(it) == "userdata" then
      items = items + 1
      local m = it:GetMediaPoolItem()
      if m and (m:GetClipProperty("File Path") or "") == "" then offline = offline + 1 end
    end
  end
  log("items", items)
  log("offline", offline)
  local added = 0
  for _, m in ipairs(spec.markers) do
    if tl:AddMarker(m.frame, m.color, m.name, m.note, 1) then added = added + 1 end
  end
  log("markers", added .. " of " .. #spec.markers)

  -- The terminal-neutral LUT (resolve.lut.terminals): set only on the clips that play a terminal recording (spec.lutFiles),
  -- so a terminal's navy greys match the 06 stage. Resolve 19 and later set it on the clip's node graph, older versions on
  -- the item. A clip Resolve refuses is counted, never fatal; yt build prints a reminder for it.
  local lut = spec.lut or ""
  if lut == "" then
    log("lut", "off")
  else
    pcall(function() proj:RefreshLUTList() end)
    local want = {}
    for _, n in ipairs(spec.lutFiles or {}) do want[n] = true end
    local graded, listed = 0, 0
    for ti = 1, (tl:GetTrackCount("video") or 0) do
      for _, it in pairs(tl:GetItemListInTrack("video", ti) or {}) do
        if type(it) == "userdata" then
          local m = it:GetMediaPoolItem()
          local fname = m and (m:GetClipProperty("File Name") or "") or ""
          if want[fname] then
            listed = listed + 1
            local okl, res = pcall(function()
              local g = it.GetNodeGraph and it:GetNodeGraph() or nil
              if g then return g:SetLUT(1, lut) end
              return it:SetLUT(1, lut)
            end)
            if okl and res then graded = graded + 1 end
          end
        end
      end
    end
    log("lut", lut)
    log("lut_graded", graded .. " of " .. listed)
  end
  -- Video tracks named from the spec (the beat overlays' "Kinetic type" lane); a name Resolve refuses is counted, never fatal.
  local named, toName = 0, 0
  for ti, name in pairs(spec.videoTrackNames or {}) do
    toName = toName + 1
    local okn, res = pcall(function() return tl:SetTrackName("video", ti, name) end)
    if okn and res then named = named + 1 end
  end
  if toName > 0 then log("video_track_names", named .. " of " .. toName) end
  local tracks = tl:GetTrackCount("audio") or 0
  log("audio_tracks", tracks)

  -- Optional (resolve.hookAudioCheck): every audio item that starts before the end of the hook. A
  -- video that opens silent wants none on A1, and every music clip in the hook one of this build's music
  -- files (spec.musicFiles, one per cue, content-hashed or the ready track). A music clip is a file in the
  -- list, an older render of a listed track (the same name with another hash, or the ready track under a baked
  -- clip and the reverse), or an old one-file music bed ("<cut>-music-<hex>.wav"). Other audio is not music,
  -- wherever it lives: a sound cue from an Epidemic download, or a file in a folder named music.
  -- Every listed file must be on the timeline. A clip-sound file (spec.clipSoundFiles: a clip's own sound baked with the
  -- duck under the voice, on its own track) is the clip's sound, never music, even when its name looks like an older
  -- render of a music track; in the hook it counts like the clip sound on A1, and each listed one must be on the timeline.
  if spec.hookAudioCheck then
    local startF = tl:GetStartFrame()
    local hookEnd = startF + (spec.hookEndFrame or 0)
    local hookItems, a1InHook, clipInHook = 0, 0, 0
    local listed, seen = {}, {}
    local clipListed, clipSeen = {}, {}
    for _, n in ipairs(spec.musicFiles or {}) do listed[n] = true end
    for _, n in ipairs(spec.clipSoundFiles or {}) do clipListed[n] = true end
    -- a name without its .wav, and without its trailing content hash (4 or more hex digits)
    local function bare(s) return (s:gsub("%.[Ww][Aa][Vv]$", "")) end
    local function unhashed(s) return (s:gsub("%-%x%x%x%x+$", "")) end
    local function oldRender(fname)
      local f = bare(fname)
      for _, n in ipairs(spec.musicFiles or {}) do
        local b = bare(n)
        if unhashed(f) == unhashed(b) or f == unhashed(b) or unhashed(f) == b then return true end
      end
      return false
    end
    local stale, staleSeen = {}, {}
    for ti = 1, tracks do
      for _, it in pairs(tl:GetItemListInTrack("audio", ti) or {}) do
        if type(it) == "userdata" then
          local m = it:GetMediaPoolItem()
          local fname = m and (m:GetClipProperty("File Name") or "") or ""
          local isClip = clipListed[fname] and true or false
          local isMusic = not isClip and (listed[fname] or fname:find("%-music%-%x+%.wav$") or oldRender(fname))
          if listed[fname] then seen[fname] = true end
          if isClip then clipSeen[fname] = true end
          if it:GetStart() < hookEnd then
            hookItems = hookItems + 1
            if ti == 1 then a1InHook = a1InHook + 1 end
            if isClip and ti ~= 1 then clipInHook = clipInHook + 1 end
            if isMusic and not listed[fname] and not staleSeen[fname] then
              staleSeen[fname] = true
              stale[#stale + 1] = fname
            end
            local vol = "n/a"
            local okv, v = pcall(function() return it:GetProperty("Volume") end)
            if okv and v ~= nil then vol = tostring(v) end
            log("hook_audio", "A" .. ti .. " start=" .. (it:GetStart() - startF) .. " end=" .. (it:GetEnd() - startF) .. " file=" .. fname .. " volume=" .. vol)
          end
        end
      end
    end
    local missing = {}
    for _, n in ipairs(spec.musicFiles or {}) do
      if not seen[n] then missing[#missing + 1] = n end
    end
    local clipMissing = {}
    for _, n in ipairs(spec.clipSoundFiles or {}) do
      if not clipSeen[n] then clipMissing[#clipMissing + 1] = n end
    end
    log("hook_audio_items", hookItems)
    log("hook_a1_items", a1InHook)
    log("hook_clip_sound_items", clipInHook)
    log("music_expected", #(spec.musicFiles or {}))
    log("music_stale", table.concat(stale, ","))
    log("music_missing", table.concat(missing, ","))
    log("clip_sound_expected", #(spec.clipSoundFiles or {}))
    log("clip_sound_missing", table.concat(clipMissing, ","))
    log("hook_check", (a1InHook == 0 and clipInHook == 0 and #stale == 0 and #missing == 0 and #clipMissing == 0) and "PASS" or "FAIL")
  else
    log("hook_check", "SKIP")
  end
  -- A final import (spec.render) queues the render job in Resolve's render queue and stops there: the Deliver preset, the
  -- folder and the file name on the new timeline (it is the current one). The job is never started; the owner clicks Render.
  -- A draft import has no spec.render. A preset Resolve does not have, or a refusal, is logged and the import goes on.
  local rn = spec.render
  if not rn then
    log("render_queue", "off")
  else
    log("render_preset", rn.preset)
    local okr, res, why = pcall(function()
      if not proj:LoadRenderPreset(rn.preset) then return "no-preset" end
      local set = proj:SetRenderSettings({ SelectAllFrames = true, TargetDir = rn.targetDir, CustomName = rn.customName, FormatWidth = rn.width, FormatHeight = rn.height, FrameRate = rn.fps })
      if not set then return "failed", "Resolve refused the render settings" end
      local id = proj:AddRenderJob()
      if not id or id == "" then return "failed", "Resolve did not add the render job" end
      log("render_job", id)
      log("render_file", rn.targetDir .. "/" .. rn.customName)
      return "queued"
    end)
    if okr then
      log("render_queue", res)
      if why then log("render_error", why) end
    else
      log("render_queue", "failed")
      log("render_error", tostring(res):gsub("\n", " "))
    end
  end
  pm:SaveProject()
end)
if not ok then log("error", err) end
out:close()
os.remove(spec.report)
os.rename(spec.report .. ".part", spec.report)
