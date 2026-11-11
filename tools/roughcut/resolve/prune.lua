-- Run inside DaVinci Resolve by the yt_import menu script, from <outputBase>/next-prune.lua (written
-- by `yt cut prune-resolve`, which fills in SPEC). Two modes:
--   inventory: only reads. Lists every timeline (with the Media Pool clips it uses) and every pool clip.
--   apply:     deletes exactly the timelines and clips the plan named by unique id, then saves.
-- It touches only the project named in the spec, and refuses (never switches) when another is open. It never deletes files on disk.

local spec = SPEC
local out = io.open(spec.report .. ".part", "w")
local function log(k, v) out:write(k .. "=" .. tostring(v) .. "\n") end
local function clean(s) return (tostring(s or ""):gsub("[\t\r\n]", " ")) end
-- Resolve hands lists back as Lua tables; take the objects whether they sit in the keys or the values
local function objects(t)
  local list = {}
  for k, v in pairs(t or {}) do
    if type(v) == "userdata" or type(v) == "table" then list[#list + 1] = v
    elseif type(k) == "userdata" or type(k) == "table" then list[#list + 1] = k end
  end
  return list
end
local function uidOf(o)
  local ok, id = pcall(function() return o:GetUniqueId() end)
  if ok and id then return id end
  return nil
end

local ok, err = pcall(function()
  local r = resolve or Resolve()
  local pm = r:GetProjectManager()
  local proj = pm:GetCurrentProject()
  if not proj then error("Resolve has no project open. Open \"" .. tostring(spec.project) .. "\", then run again. Nothing was changed.") end
  log("project", proj:GetName())
  if spec.project and spec.project ~= "" and proj:GetName() ~= spec.project then
    error("Resolve has \"" .. proj:GetName() .. "\" open, but this video's project is \"" .. spec.project .. "\". Open \"" .. spec.project .. "\" in Resolve (File > Project Manager), then run again. Nothing was changed.")
  end
  local mp = proj:GetMediaPool()
  local current = proj:GetCurrentTimeline()
  if current then log("current", uidOf(current) or current:GetName()) end

  local timelines = {}
  for i = 1, proj:GetTimelineCount() do timelines[#timelines + 1] = proj:GetTimelineByIndex(i) end

  if spec.mode == "inventory" then
    for _, tl in ipairs(timelines) do
      local used, seen = {}, {}
      for _, kind in ipairs({ "video", "audio", "subtitle" }) do
        for ti = 1, (tl:GetTrackCount(kind) or 0) do
          for _, it in ipairs(objects(tl:GetItemListInTrack(kind, ti))) do
            local m = it:GetMediaPoolItem()
            local id = m and uidOf(m)
            if id and not seen[id] then seen[id] = true; used[#used + 1] = id end
          end
        end
      end
      log("timeline", (uidOf(tl) or tl:GetName()) .. "\t" .. clean(tl:GetName()) .. "\t" .. table.concat(used, ","))
    end
    local function walk(folder)
      for _, c in ipairs(objects(folder:GetClipList())) do
        log("clip", (uidOf(c) or "") .. "\t" .. clean(c:GetClipProperty("Type")) .. "\t" .. clean(c:GetClipProperty("File Path")) .. "\t" .. clean(c:GetClipProperty("Clip Name")))
      end
      for _, sub in ipairs(objects(folder:GetSubFolderList())) do walk(sub) end
    end
    walk(mp:GetRootFolder())
  elseif spec.mode == "apply" then
    local want = {}
    for _, id in ipairs(spec.timelines) do want[id] = true end
    local dropTl = {}
    for _, tl in ipairs(timelines) do
      if want[uidOf(tl) or tl:GetName()] then dropTl[#dropTl + 1] = tl end
    end
    local wantClip = {}
    for _, id in ipairs(spec.clips) do wantClip[id] = true end
    local dropClip = {}
    local function walk(folder)
      for _, c in ipairs(objects(folder:GetClipList())) do
        if wantClip[uidOf(c) or ""] then dropClip[#dropClip + 1] = c end
      end
      for _, sub in ipairs(objects(folder:GetSubFolderList())) do walk(sub) end
    end
    walk(mp:GetRootFolder())
    if #dropTl > 0 then log("deleted_timelines", #dropTl .. " of " .. #spec.timelines .. " " .. tostring(mp:DeleteTimelines(dropTl))) end
    if #dropClip > 0 then log("deleted_clips", #dropClip .. " of " .. #spec.clips .. " " .. tostring(mp:DeleteClips(dropClip))) end
    pm:SaveProject()
    log("applied", "yes")
  else
    error("unknown mode " .. tostring(spec.mode))
  end
end)
if not ok then log("error", err) end
log("done", "yes")
out:close()
os.remove(spec.report)
os.rename(spec.report .. ".part", spec.report)
