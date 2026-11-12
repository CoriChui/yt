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

/**
 * The recorded zellij session's name: recording.session, else "<slug>-rec". Never the bare slug: the owner
 * names their own working session after the video folder, and attach must not land on that one.
 */
export function sessionName(config) {
  return config.recording?.session ?? `${config.slug}-rec`;
}

/** The recording window's fixed title. The scene's window pattern finds it by this. */
export function sessionTitle(config) {
  return String(config.recording?.windowTitle ?? '{session} | recording').replaceAll('{session}', sessionName(config));
}

/**
 * The recording panes of a `zellij action dump-layout`: the names in each `yt session pane <name>` the
 * session runs, and whether its tab is split into rows (a grid). The new-tab template and swap layouts
 * zellij adds after the tabs are not the session's panes, so they are cut off first.
 */
export function recordingPanes(kdl) {
  const tabs = String(kdl).split(/^\s*(?:new_tab_template|swap_tiled_layout|swap_floating_layout)\b/m)[0];
  const names = [...tabs.matchAll(/\bargs\s+(?:"(?:[^"\\]|\\.)*"\s+)*?"session"\s+"pane"\s+"([^"]+)"/g)].map((m) => m[1]);
  const tiled = tabs.split(/^\s*floating_panes\b/m)[0];
  return { names, grid: /split_direction="horizontal"/.test(tiled) };
}

/**
 * What `yt session attach` does with the session name. run(cmd, args) -> { status, stdout, error }, as
 * spawnSync gives it; only list-sessions and dump-layout are run here, nothing is attached or killed.
 * -> { action: 'create' } no session by that name yet
 *    { action: 'attach', warnings } a recording session of this video; warnings when it was made from
 *      other panes or another layout than video.json has now (those apply only to a new session)
 *    { action: 'refuse', message } a session that runs no recording pane, or whose panes can't be read:
 *      it may be the owner's own workspace, and the recording window must never show it
 *    { action: 'fail', message } zellij is missing
 */
export function attachPlan({ session, panes = [], layout = 'row', run }) {
  const list = run('zellij', ['list-sessions', '--short', '--no-formatting']);
  if (list.error) return { action: 'fail', message: 'zellij is not installed (brew install zellij)' };
  if (!String(list.stdout ?? '').split('\n').map((s) => s.trim()).includes(session)) return { action: 'create' };
  const fix = `Set recording.session in video.json to a name no other zellij session has, then run yt session start again.`;
  const dump = run('zellij', ['-s', session, 'action', 'dump-layout']);
  if (dump.status !== 0) {
    return { action: 'refuse', message: `could not read the panes of the zellij session "${session}", so it is not opened on camera (it may have exited, or be someone's own workspace). If it is an old recording session, remove it: zellij delete-session ${session}. Otherwise: ${fix}` };
  }
  const found = recordingPanes(dump.stdout);
  if (!found.names.length) {
    return { action: 'refuse', message: `the zellij session "${session}" is not this video's recording session: none of its panes runs yt session pane. It may be your own workspace, so it is not opened on camera. ${fix}` };
  }
  const warnings = [];
  const recreate = `To recreate it: zellij delete-session --force ${session}, then yt session start (this closes its panes and their casts).`;
  const want = panes.map((p) => p.name);
  const same = want.length === found.names.length && want.every((n, i) => n === found.names[i]);
  if (!same) warnings.push(`the zellij session "${session}" has the panes ${found.names.join(', ')}; video.json has ${want.join(', ')}. Pane changes apply only to a new session. ${recreate}`);
  // a grid of one row looks like a row, so the shape is compared only when the grid has two rows or more
  const wantGrid = layout === 'grid' && want.length > Math.ceil(Math.sqrt(want.length));
  if (same && wantGrid !== found.grid) {
    const shape = (g) => (g ? 'a grid' : 'a row');
    warnings.push(`the zellij session "${session}" is laid out as ${shape(found.grid)}; video.json asks for ${shape(wantGrid)}. Layout changes apply only to a new session. ${recreate}`);
  }
  return { action: 'attach', warnings };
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
