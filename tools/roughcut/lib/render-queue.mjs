// The render job a final import queues in Resolve (resolve.renderQueue). The import script loads the Deliver preset,
// sets the folder and file name on the new timeline, and adds the job to the render queue. It never starts it: the
// owner opens the Deliver page and clicks Render. A draft, or a build that is not --final, queues nothing.
import { exportDir } from '../../export/lib/records.mjs';

/** A file name from a timeline name: no slash, and the colons of its time stamp become dots. */
export const renderFileName = (name) => String(name).replace(/\//g, '-').replace(/:/g, '.');

/**
 * The render job for this import, or null when none is wanted: { preset, targetDir, customName, width, height, fps }.
 * Wanted only for a final, non-draft build with resolve.renderQueue.on. A Short uses resolve.renderQueue.shortPreset.
 */
export function renderSpec({ config, cut, timelineName, final = false, draft = false }) {
  const q = config.resolve?.renderQueue;
  if (!final || draft || !q || q.on === false) return null;
  const preset = config.short ? q.shortPreset : q.preset;
  if (!preset) return null;
  return { preset, targetDir: exportDir(config), customName: renderFileName(timelineName), width: cut.width, height: cut.height, fps: cut.fps };
}
