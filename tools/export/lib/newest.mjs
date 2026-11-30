// Which export to check when none is named: the newest movie file in the export folder. Kept apart from lib/check.mjs so a
// reader of records (lib/current.mjs, the flow reader in a hook) loads no QA code.
import fs from 'node:fs';
import path from 'node:path';

const EXPORT = /\.(mp4|mov)$/i;

/** A file's stat, or null for an entry that cannot be read (a broken symlink, no permission). */
function statOrNull(f) {
  try {
    return fs.statSync(f);
  } catch {
    return null;
  }
}

/**
 * The newest .mp4 or .mov in the export folder (dotfiles left out): { file }, or { error } naming what is missing. An
 * entry that cannot be read (a broken symlink, no permission) is skipped.
 */
export function newestExport(dir) {
  if (!fs.existsSync(dir)) return { error: `no export folder ${dir}; export from Resolve into it (export.dir), or name the file` };
  const files = fs.readdirSync(dir)
    .filter((n) => EXPORT.test(n) && !n.startsWith('.'))
    .map((n) => ({ file: path.join(dir, n), st: statOrNull(path.join(dir, n)) }))
    .filter((e) => e.st?.isFile());
  if (!files.length) return { error: `no .mp4 or .mov in ${dir}; export from Resolve into it, or name the file` };
  return { file: files.reduce((best, e) => (e.st.mtimeMs > best.st.mtimeMs ? e : best)).file };
}
