// The recorded terminal session: a zellij layout from recording.panes, a clean environment for its
// panes, and where each pane's cast goes.
import { join } from 'node:path';

import { runtimeName } from '../../core/lib/foundation.mjs';

const q = (s) => `"${String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

/**
 * One tab, the panes side by side, each running `yt session pane <name>` (a shell inside asciinema).
 * No tab or status bar, so the frame holds only the named panes. Zellij ignores relative pane cwds
 * unless the layout has an absolute base cwd, so the video folder is written in.
 */
export function layoutKdl({ panes, root, node, yt }) {
  const lines = panes.map((p, i) =>
    `            pane name=${q(p.name)} cwd=${q(p.cwd ?? '.')}${i === 0 ? ' focus=true' : ''} command=${q(node)} { args ${[yt, 'session', 'pane', p.name].map(q).join(' ')}; }`);
  return ['layout {', `    cwd ${q(root)}`, '    tab name="main" focus=true {', '        pane split_direction="vertical" {', ...lines, '        }', '    }', '}', ''].join('\n');
}

/**
 * The panes' environment: without the variables a coding-agent session exports (its name prefix,
 * AI_AGENT, its MCP switch), so a pane opened from inside an agent session never inherits them.
 * Inherited, they would point a recorded session at the parent's messaging socket and turn its
 * transcript off. YT_PROJECT points every yt command at this video; RECORDING tells tools they are on camera.
 */
export function cleanEnv(env, { root }) {
  const prefix = runtimeName().toUpperCase();
  const drop = new RegExp(`^(${prefix}[A-Z0-9_]*|AI_AGENT|ENABLE_[A-Z]+AI_MCP_SERVERS)$`);
  const out = Object.fromEntries(Object.entries(env).filter(([k]) => !drop.test(k)));
  return { ...out, YT_PROJECT: root, RECORDING: '1' };
}

const pad = (n) => String(n).padStart(2, '0');
/** <video>/casts/<YYYY-MM-DD-HHMMSS>-<pane>.cast, in local time. */
export function castFile(root, name, d = new Date()) {
  const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  return join(root, 'casts', `${stamp}-${name}.cast`);
}
