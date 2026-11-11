-- DaVinci Resolve menu script (Workspace > Scripts > yt_import). Installed by `yt cut install-resolve`,
-- which writes the path of the next import (<outputBase>/next-import.lua) in place of the token below.
-- Imports the timeline `yt cut timeline` prepared last into the video's own Resolve project, adds a
-- timeline marker for every beat, and writes a short report that `yt build` reads. It only runs when
-- that project is the open one. With another project open it refuses; it never switches projects.

local nextImport = "__NEXT_IMPORT__"

-- A waiting task file beside the import file (next-prune.lua from yt cut prune-resolve, next-smoke.lua
-- from yt doctor --resolve-smoke) runs instead of an import, once, and is deleted. The task writes its own report.
local dir = nextImport:match("^(.*)/[^/]*$") or "."
for _, name in ipairs({ "next-prune.lua", "next-smoke.lua" }) do
  local path = dir .. "/" .. name
  local f = io.open(path, "r")
  if f then
    f:close()
    local okTask, errTask = pcall(dofile, path)
    os.remove(path)
    if not okTask then
      local e = io.open(dir .. "/task-error.txt", "w")
      if e then e:write("error=" .. tostring(errTask) .. "\ndone=yes\n") e:close() end
    end
    return
  end
end

local spec = dofile(nextImport)
-- the report is written to a part file and renamed when done, so a reader never sees half of it
local out = io.open(spec.report .. ".part", "w")
local function log(k, v) out:write(k .. "=" .. tostring(v) .. "\n") end

local ok, err = pcall(function()
  local r = resolve or Resolve()
  local pm = r:GetProjectManager()
  local proj = pm:GetCurrentProject()
  local want = spec.project
  if want == nil or want == "" then want = "yt" end
  if not proj or proj:GetName() ~= want then
    local open = proj and ("\"" .. proj:GetName() .. "\"") or "no project"
    error("Resolve has " .. open .. " open, but this video's project is \"" .. want .. "\". Open \"" .. want .. "\" in Resolve (File > Project Manager), then run the import again. Nothing was changed.")
  end
  log("project", proj:GetName())
  local mp = proj:GetMediaPool()
  local tl = mp:ImportTimelineFromFile(spec.fcpxml, { timelineName = spec.timelineName, importSourceClips = true })
  if not tl then error("Resolve could not import " .. spec.fcpxml) end
  proj:SetCurrentTimeline(tl)
  log("timeline", tl:GetName())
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
  local tracks = tl:GetTrackCount("audio") or 0
  log("audio_tracks", tracks)

  -- Optional (resolve.hookAudioCheck): every audio item that starts before the end of the hook. A
  -- video that opens silent wants none on A1, and A2 holding the current, content-hashed music bed.
  if spec.hookAudioCheck then
    local startF = tl:GetStartFrame()
    local hookEnd = startF + (spec.hookEndFrame or 0)
    local hookItems, a1InHook = 0, 0
    local bedSeen = ""
    for ti = 1, tracks do
      for _, it in pairs(tl:GetItemListInTrack("audio", ti) or {}) do
        if type(it) == "userdata" then
          local m = it:GetMediaPoolItem()
          local fname = m and (m:GetClipProperty("File Name") or "") or ""
          if fname:find("music") then bedSeen = fname end
          if it:GetStart() < hookEnd then
            hookItems = hookItems + 1
            if ti == 1 then a1InHook = a1InHook + 1 end
            local vol = "n/a"
            local okv, v = pcall(function() return it:GetProperty("Volume") end)
            if okv and v ~= nil then vol = tostring(v) end
            log("hook_audio", "A" .. ti .. " start=" .. (it:GetStart() - startF) .. " end=" .. (it:GetEnd() - startF) .. " file=" .. fname .. " volume=" .. vol)
          end
        end
      end
    end
    log("hook_audio_items", hookItems)
    log("hook_a1_items", a1InHook)
    log("bed_file", bedSeen)
    log("bed_expected", spec.bedFile or "")
    log("hook_check", (a1InHook == 0 and bedSeen == (spec.bedFile or "")) and "PASS" or "FAIL")
  else
    log("hook_check", "SKIP")
  end
  pm:SaveProject()
end)
if not ok then log("error", err) end
out:close()
os.remove(spec.report)
os.rename(spec.report .. ".part", spec.report)
