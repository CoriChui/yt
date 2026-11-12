// The recorded terminal session: a zellij layout from recording.panes, a clean environment for its
// panes, and where each pane's cast goes.
import { join } from 'node:path';

import { runtimeName } from '../../core/lib/foundation.mjs';

const q = (s) => `"${String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

/**
 * One tab, each pane running `yt session pane <name>` (a shell inside asciinema). Layout "row" (the
 * default) puts the panes side by side; "grid" puts them in rows of ceil(sqrt(n)), so four agents get
 * a 2x2 grid with twice the line width of four columns. No tab or status bar, so the frame holds only
 * the named panes. Zellij ignores relative pane cwds unless the layout has an absolute base cwd, so
 * the video folder is written in.
 */
export function layoutKdl({ panes, root, node, yt, layout = 'row' }) {
  const pane = (p, i, indent) =>
    `${indent}pane name=${q(p.name)} cwd=${q(p.cwd ?? '.')}${i === 0 ? ' focus=true' : ''} command=${q(node)} { args ${[yt, 'session', 'pane', p.name].map(q).join(' ')}; }`;
  const head = ['layout {', `    cwd ${q(root)}`, '    tab name="main" focus=true {'];
  const tail = ['    }', '}', ''];
  if (layout !== 'grid') {
    return [...head, '        pane split_direction="vertical" {', ...panes.map((p, i) => pane(p, i, '            ')), '        }', ...tail].join('\n');
  }
  const cols = Math.ceil(Math.sqrt(panes.length));
  const rows = [];
  for (let r = 0; r < panes.length; r += cols) {
    rows.push('            pane split_direction="vertical" {', ...panes.slice(r, r + cols).map((p, j) => pane(p, r + j, '                ')), '            }');
  }
  return [...head, '        pane split_direction="horizontal" {', ...rows, '        }', ...tail].join('\n');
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

/** A word for a shell command line: single-quoted, so spaces and quotes in paths survive. */
export const shellQuote = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;

/** The recording window's fixed title. The scene's window pattern finds it by this. */
export function sessionTitle(config) {
  const session = config.recording?.session ?? config.slug;
  return String(config.recording?.windowTitle ?? '{session} | recording').replaceAll('{session}', session);
}

/**
 * `open` arguments for the recording window: a new instance of the terminal app (-n), so it can't land
 * as a tab in the owner's window and show their other tabs on camera. Window restore is off (it would
 * reopen the owner's tabs), and the title is fixed (a new instance doesn't take the title zellij sets).
 */
export function windowLaunch({ app, title, root, node, yt }) {
  return ['-na', app, '--args', '--window-save-state=never', `--title=${title}`, `--working-directory=${root}`, `--command=${shellQuote(node)} ${shellQuote(yt)} session attach`];
}

const pad = (n) => String(n).padStart(2, '0');
/** <video>/casts/<YYYY-MM-DD-HHMMSS>-<pane>.cast, in local time. */
export function castFile(root, name, d = new Date()) {
  const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  return join(root, 'casts', `${stamp}-${name}.cast`);
}
