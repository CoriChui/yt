-- Run inside DaVinci Resolve by the yt_import menu script, from <outputBase>/next-probe-music.lua (written
-- by `yt cut probe-music`, which fills in SPEC). It imports the music probe timeline (two tone clips whose
-- volume steps by keyframes) and renders the timeline's sound to a WAV, so `yt cut probe-music --measure`
-- can tell whether this Resolve reads volume keyframes.
--
-- It only runs in its own throwaway project, spec.project, and only when the owner opens that project and
-- runs the menu script. With any other project open it changes nothing and returns "waiting": the task file
-- stays, and the menu script goes on with its usual import. It never switches or creates projects.

local spec = SPEC
local r = resolve or Resolve()
local pm = r:GetProjectManager()
local proj = pm:GetCurrentProject()
if not proj or proj:GetName() ~= spec.project then return "waiting" end

local out = io.open(spec.report .. ".part", "w")
local function log(k, v) out:write(k .. "=" .. tostring(v) .. "\n") end
local function wait(sec)
  if bmd and bmd.wait then
    bmd.wait(sec)
  else
    local t = os.clock() + sec
    while os.clock() < t do end
  end
end

local ok, err = pcall(function()
  log("probe", "ran")
  local okv, version = pcall(function() return r:GetVersionString() end)
  log("version", okv and version or "unknown")
  log("project", proj:GetName())
  local mp = proj:GetMediaPool()
  local tl = mp:ImportTimelineFromFile(spec.fcpxml, { timelineName = spec.timelineName, importSourceClips = true })
  if not tl then error("Resolve could not import " .. spec.fcpxml, 0) end
  proj:SetCurrentTimeline(tl)
  log("timeline", tl:GetName())
  pm:SaveProject()

  -- The render: Wave, a PCM codec, sound only, the whole timeline. When a step fails it is named, and the
  -- owner exports the timeline's sound by hand (yt cut probe-music says how).
  local okr, errr = pcall(function()
    -- the format by its name first (Wave), then any format whose extension is wav
    local formats = proj:GetRenderFormats() or {}
    local fmt
    if formats["Wave"] then fmt = "Wave" end
    if not fmt then
      for name, ext in pairs(formats) do
        if string.lower(tostring(ext)) == "wav" then fmt = name end
      end
    end
    if not fmt then error("no render format named Wave or with the extension wav", 0) end
    local codec
    for desc, name in pairs(proj:GetRenderCodecs(fmt) or {}) do
      if string.lower(desc):find("pcm") or string.lower(name):find("pcm") then codec = name end
    end
    if not codec then error("no PCM codec for the render format " .. fmt, 0) end
    if not proj:SetCurrentRenderFormatAndCodec(fmt, codec) then error("Resolve refused the render format " .. fmt .. " " .. codec, 0) end
    local settings = { SelectAllFrames = true, TargetDir = spec.renderDir, CustomName = spec.renderName, ExportVideo = false, ExportAudio = true, AudioBitDepth = 24, AudioSampleRate = 48000 }
    if not proj:SetRenderSettings(settings) then error("Resolve refused the render settings", 0) end
    local job = proj:AddRenderJob()
    if not job or job == "" then error("Resolve did not add the render job", 0) end
    if not proj:StartRendering(job) then error("Resolve did not start the render", 0) end
    local waited = 0
    while proj:IsRenderingInProgress() and waited < (spec.waitSec or 300) do
      wait(1)
      waited = waited + 1
    end
    local st = proj:GetRenderJobStatus(job) or {}
    log("render_status", tostring(st.JobStatus) .. " " .. tostring(st.CompletionPercentage))
    pcall(function() proj:DeleteRenderJob(job) end)
    if st.JobStatus ~= "Complete" then error("the render ended as " .. tostring(st.JobStatus), 0) end
    log("render", spec.renderDir .. "/" .. spec.renderName .. ".wav")
  end)
  if not okr then log("render_error", errr) end
end)
if not ok then log("error", err) end
log("done", "yes")
out:close()
os.remove(spec.report)
os.rename(spec.report .. ".part", spec.report)
