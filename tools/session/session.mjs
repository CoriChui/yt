#!/usr/bin/env node
// yt session start        open the recording window: a new terminal app instance with a fixed title
//                         (recording.windowTitle), running yt session attach. Needs no terminal of
//                         its own, so an agent can run it.
// yt session attach       attach to the video's recorded zellij session, creating it from
//                         recording.panes the first time (session name: recording.session, else the slug)
// yt session pane <name>  a pane's shell inside asciinema, saved to <video>/casts/; the layout runs it.
//                         The cast doesn't depend on OBS: a stalled OBS can't lose terminal output.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadConfig, resolveProjectRoot } from '../core/lib/project.mjs';
import { protect } from '../rec/lib/protect.mjs';
import { statePaths } from '../rec/lib/state.mjs';
import { castFile, cleanEnv, layoutKdl, sessionTitle, windowLaunch } from './lib/session.mjs';

const [step, ...rest] = process.argv.slice(2);
if (!((['start', 'attach'].includes(step) && rest.length === 0) || (step === 'pane' && rest.length === 1))) {
  console.error('usage: yt session start | attach | pane <name>');
  process.exit(2);
}
const fail = (msg) => {
  console.error(`yt session ${step}: ${msg}`);
  process.exit(1);
};

const root = resolveProjectRoot({ cwd: process.cwd(), env: process.env });
if (!root) fail('run it in a video folder (no video.json found)');
const { config, errors } = loadConfig(root);
if (errors.length) fail(errors.join('\n'));
const panes = config.recording?.panes ?? [];
const session = config.recording?.session ?? config.slug;

if (step === 'pane') {
  const name = rest[0];
  if (!panes.some((p) => p.name === name)) fail(`no pane "${name}" in recording.panes (have: ${panes.map((p) => p.name).join(', ')})`);
  const shell = process.env.SHELL || '/bin/zsh';
  if (spawnSync('which', ['asciinema']).status !== 0) {
    console.error('yt session pane: asciinema is not installed, so this pane is not recorded as a cast');
    process.exit(spawnSync(shell, [], { stdio: 'inherit' }).status ?? 0);
  }
  const file = castFile(root, name);
  mkdirSync(dirname(file), { recursive: true });
  const r = spawnSync('asciinema', ['rec', '--quiet', '--title', name, '--command', shell, file], { stdio: 'inherit' });
  // the cast is closed: lock it against an accidental delete
  if (existsSync(file)) console.error(`yt session pane: ${protect(file).line}`);
  process.exit(r.status ?? 0);
}

const yt = join(dirname(dirname(fileURLToPath(import.meta.url))), 'yt', 'yt.mjs');
if (step === 'start') {
  const app = config.recording?.terminalApp ?? '/Applications/Ghostty.app';
  if (!existsSync(app)) fail(`no terminal app at ${app} (set recording.terminalApp)`);
  const title = sessionTitle(config);
  const r = spawnSync('open', windowLaunch({ app, title, root, node: process.execPath, yt }), { encoding: 'utf8' });
  if (r.status !== 0) fail(`could not open ${app}: ${(r.stderr || '').trim()}`);
  console.log(`session: opened a window titled "${title}" with the zellij session ${session}. Point OBS at it: yt obs window <scene>`);
  process.exit(0);
}

const env = cleanEnv(process.env, { root });
const sessions = spawnSync('zellij', ['list-sessions', '--short'], { encoding: 'utf8', env });
if (sessions.error) fail('zellij is not installed (brew install zellij)');
if ((sessions.stdout ?? '').split('\n').includes(session)) process.exit(spawnSync('zellij', ['attach', session], { stdio: 'inherit', env }).status ?? 0);
const layout = join(statePaths(config, root).dir, 'session-layout.kdl');
mkdirSync(dirname(layout), { recursive: true });
writeFileSync(layout, layoutKdl({ panes, root, node: process.execPath, yt, layout: config.recording?.layout }));
// No mouse hover tips: zellij 0.45 draws "Alt <Click> - group" help over the panes, on camera
const r = spawnSync('zellij', ['--session', session, '--new-session-with-layout', layout, 'options', '--mouse-hover-tips', 'false', '--mouse-hover-effects', 'false'], { stdio: 'inherit', env });
process.exit(r.status ?? 0);
