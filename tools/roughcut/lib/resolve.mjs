// What DaVinci Resolve needs beyond the FCPXML: Resolve imports the clips but not their names or
// markers, so the import script (resolve/yt_import.lua, run from Workspace > Scripts) adds a
// timeline marker per beat from a small Lua file that yt cut timeline writes: <outputBase>/next-import.lua,
// the next import for whichever video was built last.

import os from 'node:os';
import path from 'node:path';

import { shortOf } from '../../core/lib/short.mjs';
import { frames } from './fcpxml.mjs';

/** A Lua string literal. */
export const luaString = (s) =>
  '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r') + '"';

/** Timeline markers: one per beat at its start frame. Placeholders red, clips blue. */
export function beatMarkers(cut) {
  let at = 0;
  return cut.beats.map((b) => {
    const m = {
      frame: at,
      color: b.kind === 'placeholder' ? 'Red' : 'Blue',
      name: [b.scene, b.label].filter(Boolean).join(' '),
      note: b.note || '',
    };
    at += Math.max(1, frames(b.durSec, cut.fps));
    return m;
  });
}

/**
 * The import file a cut list writes. Only the video's main cut (cut.json in the video folder) writes next-import.lua, the file
 * the Resolve menu script imports; any other list (an options cut, a test cut) writes next-import-<list name>.lua, so it can
 * never replace the main cut's import by accident. To import such a list on purpose, copy its file over next-import.lua.
 * A Short (shorts/<name>/cut.json) writes next-import-short-<name>.lua.
 * root: the video folder; without it the file name decides.
 */
export const importFileName = (listFile, root = null) => {
  const short = root ? shortOf(listFile, root) : null;
  if (short) return `next-import-short-${short.name}.lua`;
  const main = root ? path.resolve(listFile) === path.resolve(root, 'cut.json') : path.basename(listFile) === 'cut.json';
  return main ? 'next-import.lua' : `next-import-${path.basename(listFile, '.json')}.lua`;
};

/**
 * A one-time import file beside next-import.lua. The menu script imports it (and deletes it) before it looks at
 * next-import.lua. yt build --resolve writes a Short's hand-off here just for its click, so a Short never replaces
 * the long video's import.
 */
export const ONCE_IMPORT = 'next-import-once.lua';

/**
 * The Lua file the Resolve script reads: what to import, its name, and the markers. musicFiles: the file names of this
 * build's music clips (one per cue, lib/music.mjs musicClips), for the hook audio check. clipSoundFiles: the file names of the
 * clips' own sound baked under the voice (lib/clip-sound.mjs), which the check counts as the clip's sound, not as music.
 * masterPreset: the Fairlight preset the import applies to the new timeline (resolve.masterPreset), or null for none.
 * lut: the terminal-neutral LUT's name in Resolve's LUT folder (resolve.lut.terminals), or '' for none; lutFiles: the file
 * names of the clips it goes on (lib/lut.mjs lutFilesOf).
 * width, height: the timeline's size; the import sets it on a timeline that took the project's size instead.
 * render: the job to queue in Resolve's render queue (lib/render-queue.mjs renderSpec), or null for none; the import never starts it.
 * videoTrackNames: { [track number]: name }, video tracks the import names (2: "Kinetic type" for the beat overlays); {} for none.
 */
export function importFile({ fcpxml, timelineName, project, createProject = false, markers, report, hookAudioCheck = false, hookEndFrame = 0, musicFiles = [], clipSoundFiles = [], cutHash = '', masterPreset = null, lut = '', lutFiles = [], width = null, height = null, videoTrackNames = {}, render = null, patch = null }) {
  const rows = markers.map((m) => `    { frame = ${m.frame}, color = ${luaString(m.color)}, name = ${luaString(m.name)}, note = ${luaString(m.note)} },`);
  return [
    '-- Written by yt cut timeline. Read by the yt_import script in DaVinci Resolve.',
    'return {',
    `  fcpxml = ${luaString(fcpxml)},`,
    `  timelineName = ${luaString(timelineName)},`,
    `  project = ${luaString(project ?? '')},`,
    // whether the import may create the project when Resolve has none of that name (resolve.createProject)
    `  createProject = ${createProject ? 'true' : 'false'},`,
    `  report = ${luaString(report)},`,
    `  hookAudioCheck = ${hookAudioCheck ? 'true' : 'false'},`,
    `  hookEndFrame = ${hookEndFrame},`,
    `  musicFiles = { ${musicFiles.map(luaString).join(', ')}${musicFiles.length ? ' ' : ''}},`,
    `  clipSoundFiles = { ${clipSoundFiles.map(luaString).join(', ')}${clipSoundFiles.length ? ' ' : ''}},`,
    // the fingerprint of the cut list this was made from (lib/stamp.mjs); the build refuses a hand-off that does not match
    `  cutHash = ${luaString(cutHash)},`,
    // the owner's Fairlight preset (master bus limiter, loudness meter), applied to the new timeline; "" for none
    `  masterPreset = ${luaString(masterPreset ?? '')},`,
    // the terminal-neutral LUT and the clips it goes on; "" for none
    `  lut = ${luaString(lut ?? '')},`,
    `  lutFiles = { ${lutFiles.map(luaString).join(', ')}${lutFiles.length ? ' ' : ''}},`,
    // the size the timeline must have (the cut's); nil leaves whatever Resolve made
    `  width = ${Number.isInteger(width) ? width : 'nil'},`,
    `  height = ${Number.isInteger(height) ? height : 'nil'},`,
    // video tracks to name, by track number (the beat overlays' "Kinetic type")
    `  videoTrackNames = { ${Object.entries(videoTrackNames).map(([i, n]) => `[${Number(i)}] = ${luaString(n)}`).join(', ')}${Object.keys(videoTrackNames).length ? ' ' : ''}},`,
    // the render job to queue (never started), or nil for none
    render ? `  render = { preset = ${luaString(render.preset)}, targetDir = ${luaString(render.targetDir)}, customName = ${luaString(render.customName)}, width = ${Number(render.width)}, height = ${Number(render.height)}, fps = ${Number(render.fps)} },` : '  render = nil,',
    // clips to swap in the timeline Resolve already has (lib/resolve-patch.mjs), or nil for a full import
    patch ? `  patch = { timeline = ${luaString(patch.timeline)}, clips = { ${patch.clips.map((c) => `{ beat = ${c.beat}, frame = ${c.frame}, oldFile = ${luaString(c.oldFile)}, newFile = ${luaString(c.newFile)} }`).join(', ')} } },` : '  patch = nil,',
    '  markers = {',
    ...rows,
    '  },',
    '}',
    '',
  ].join('\n');
}

/**
 * Where Resolve looks for menu scripts. The Mac App Store build is sandboxed and reads its own
 * container; the download from Blackmagic reads Application Support.
 */
export function resolveScriptDirs(home = os.homedir()) {
  return {
    appStore: path.join(home, 'Library/Containers/com.blackmagic-design.DaVinciResolveLite/Data/Library/Application Support/Fusion/Scripts/Utility'),
    download: path.join(home, 'Library/Application Support/Blackmagic Design/DaVinci Resolve/Fusion/Scripts/Utility'),
  };
}

