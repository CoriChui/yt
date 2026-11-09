// Raw recordings and casts are never deleted or written over. The guard hook stops a delete typed in a
// session, but not one from a tool or by hand, so a closed raw file is also locked with the macOS user
// immutable flag. Removing or moving it then needs `chflags nouchg <file>` first, on purpose.
import { spawnSync } from 'node:child_process';

/** Locks a closed file. Never throws: a failure is a warning line, since the recording itself is fine. */
export function protect(file, run = (cmd, args) => spawnSync(cmd, args, { encoding: 'utf8' })) {
  const r = run('chflags', ['uchg', file]);
  if (r.status === 0) return { ok: true, line: `locked ${file} (chflags nouchg to change it on purpose)` };
  return { ok: false, line: `could not lock ${file}: ${String(r.stderr ?? r.error?.message ?? '').trim() || `exit ${r.status}`}` };
}
