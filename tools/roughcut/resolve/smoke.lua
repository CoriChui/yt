-- Run inside DaVinci Resolve by the yt_import menu script, from <outputBase>/next-smoke.lua (written
-- by `yt doctor --resolve-smoke`, which fills in SPEC). Imports a one-clip fixture into the throwaway
-- project spec.project and reports what Resolve did. It proves the Lua scripting path works on this
-- Resolve version. The open project is saved first and stays on disk; the fixture project is left for the owner to delete.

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
    if proj and proj:GetName() ~= "Untitled Project" then pm:SaveProject() end
    proj = pm:LoadProject(spec.project) or pm:CreateProject(spec.project)
  end
  if not proj then error("Resolve could not open or create the project " .. spec.project) end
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
  pm:SaveProject()
end)
if not ok then log("error", err) end
log("done", "yes")
out:close()
os.remove(spec.report)
os.rename(spec.report .. ".part", spec.report)
