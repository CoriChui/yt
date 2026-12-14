import fs from 'node:fs';
import path from 'node:path';
import { isRecording } from '../../hooks/lib/context.mjs';
import { withHeavy } from '../core/lib/heavy-lock.mjs';
import { fmtTimeline } from '../roughcut/lib/timeline.mjs';
import { RECORDING } from './sfx.mjs';
import { artifactRows, artifactSettings, writeJson } from './lib/artifact.mjs';
import { buildArtifact, wireArtifact } from './lib/artifact-build.mjs';

export function artifact(ctx, argv) {
  const [action, ...args] = argv;
  const json = args.includes('--json');
  const full = args.includes('--full');
  const pos = args.filter((a) => a !== '--json' && a !== '--full');
  if (!['build', 'wire', 'verify'].includes(action) || pos.length > 1 || pos.some((a) => a.startsWith('--'))) throw new Error('usage: yt audio artifact build|wire|verify [cut.json] [--json] [--full]');
  const file = path.resolve(ctx.root, pos[0] ?? 'cut.json');
  const task = { ...ctx, file, raw: JSON.parse(fs.readFileSync(file, 'utf8')) };
  if (isRecording(ctx.config, ctx.root)) throw new Error(RECORDING);
  return withHeavy(`artifact sound ${action}`, () => {
    if (action === 'build') {
      const rows = buildArtifact(task, { full });
      const reused = rows.filter((r) => r.reused).length;
      if (json) console.log(JSON.stringify(rows));
      else console.log(`${rows.length - reused} of ${rows.length} source-time artifact stems rebuilt, ${reused} reused${full ? ' (--full)' : ''}`);
      return rows;
    }
    if (action === 'wire') {
      const result = wireArtifact(task);
      console.log(json ? JSON.stringify(result) : `${result.muxed} stream copies muxed, ${result.repointed} media paths repointed`);
      return result;
    }
    const rows = artifactRows(task);
    const settings = artifactSettings(task);
    if (settings) writeJson(path.join(settings.out, 'verify.json'), rows);
    if (json) console.log(JSON.stringify(rows));
    else {
      for (const r of rows.filter((r) => !r.ok)) console.log(`beat ${r.beat} at ${fmtTimeline(r.t)}: ${r.src}, ${r.error ?? (r.lufs === null ? 'digital silence' : `${r.lufs.toFixed(1)} LUFS`)} (minimum ${r.minLufs})`);
      console.log(`${rows.length} artifact windows checked, ${rows.filter((r) => !r.ok).length} failed`);
    }
    if (rows.some((r) => !r.ok)) process.exitCode = 1;
    return rows;
  });
}
