-- Run inside DaVinci Resolve by the yt_import menu script, from <outputBase>/next-smoke.lua (written
-- by `yt doctor --resolve-smoke`, which fills in SPEC). Imports a one-clip fixture into the throwaway
-- project spec.project and reports what Resolve did. It proves the Lua scripting path works on this
-- Resolve version. It only runs when spec.project is the open project; with another project open it
-- refuses and never switches. The fixture project is left for the owner to delete.

local spec = SPEC
local out = io.open(spec.report .. ".part", "w")
local function log(k, v) out:write(k .. "=" .. tostring(v) .. "\n") end

local ok, err = pcall(function()
  local r = resolve or Resolve()
  log("smoke", "ran")
  local okv, version = pcall(function() return r:GetVersionString() end)
  log("version", okv and version or "unknown")
  local pm = r:GetProjectManager()
  local proj = pm:GetCurrentProject()
  if not proj or proj:GetName() ~= spec.project then
    local open = proj and ("\"" .. proj:GetName() .. "\"") or "no project"
    error("Resolve has " .. open .. " open, but the smoke check needs \"" .. spec.project .. "\". Open \"" .. spec.project .. "\" in Resolve (File > Project Manager; create it once if it is not there), then run the check again. Nothing was changed.")
  end
  log("project", proj:GetName())
  local mp = proj:GetMediaPool()
  local tl = mp:ImportTimelineFromFile(spec.fcpxml, { timelineName = spec.timelineName, importSourceClips = true })
  if not tl then error("Resolve could not import " .. spec.fcpxml) end
  log("timeline", tl:GetName())
  local items = 0
  for _, it in pairs(tl:GetItemListInTrack("video", 1) or {}) do
    if type(it) == "userdata" then items = items + 1 end
  end
  log("items", items)
  if spec.vertical then
    -- the Shorts check: a 1080x1920 30 fps FCPXML over a 60 fps clip, the size and rate Resolve gave its
    -- timeline, and a render. No render frame rate is set: Resolve renders at the timeline's own rate.
    local okV, errV = pcall(function()
      local v = spec.vertical
      local vt = mp:ImportTimelineFromFile(v.fcpxml, { timelineName = v.timelineName, importSourceClips = true })
      if not vt then error("Resolve could not import " .. v.fcpxml) end
      log("v_timeline", vt:GetName())
      local function size() return tonumber(vt:GetSetting("timelineResolutionWidth")), tonumber(vt:GetSetting("timelineResolutionHeight")) end
      local w, h = size()
      log("v_width", w)
      log("v_height", h)
      log("v_fps", vt:GetSetting("timelineFrameRate"))
      if w ~= v.width or h ~= v.height then
        local set = vt:SetSetting("useCustomSettings", "1")
        set = vt:SetSetting("timelineResolutionWidth", tostring(v.width)) and set
        set = vt:SetSetting("timelineResolutionHeight", tostring(v.height)) and set
        log("v_size_set", set and "yes" or "failed")
        w, h = size()
      else
        log("v_size_set", "no")
      end
      log("v_width_final", w)
      log("v_height_final", h)
      proj:SetCurrentTimeline(vt)
      proj:SetCurrentRenderFormatAndCodec("mp4", "H264")
      proj:SetRenderSettings({ SelectAllFrames = true, TargetDir = v.renderDir, CustomName = v.renderName, FormatWidth = v.width, FormatHeight = v.height })
      local job = proj:AddRenderJob()
      if not job or not proj:StartRendering(job) then
        log("v_render", "failed")
      else
        local start = os.time()
        local state = "done"
        while proj:IsRenderingInProgress() do
          if os.time() - start > 60 then state = "timeout" break end
          bmd.wait(0.25)
        end
        log("v_render", state)
      end
      if job then proj:DeleteRenderJob(job) end
    end)
    if not okV then log("v_error", errV) end
  end
  pm:SaveProject()
end)
if not ok then log("error", err) end
log("done", "yes")
out:close()
os.remove(spec.report)
os.rename(spec.report .. ".part", spec.report)
