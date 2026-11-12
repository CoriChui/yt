#!/usr/bin/env node
// yt session start        open the recording window: a new terminal app instance with a fixed title
//                         (recording.windowTitle), running yt session attach. Needs no terminal of
//                         its own, so an agent can run it. It checks the session first, here: a
//                         refusal exits 1 and opens nothing, and warnings print before the window opens.
// yt session attach       attach to the video's recorded zellij session, creating it from
//                         recording.panes the first time (session name: recording.session, else
//                         "<slug>-rec"). A running session by that name that runs no recording pane is
//                         refused (it may be the owner's own workspace); one made from other panes or
//                         another layout is opened with a warning that says how to recreate it.
// yt session pane <name>  a pane's shell inside asciinema, saved to <video>/casts/; the layout runs it.
//                         The cast doesn't depend on OBS: a stalled OBS can't lose terminal output.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadConfig, resolveProjectRoot } from '../core/lib/project.mjs';
import { protect } from '../rec/lib/protect.mjs';
import { statePaths } from '../rec/lib/state.mjs';
import { castFile, cleanEnv } from './lib/session.mjs';
import { attachSession, startSession } from './lib/steps.mjs';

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

// start and attach live in lib/steps.mjs; this is the real machine they run on. An existing session is
// opened only when it is this video's recording session (never the owner's own workspace), and start
// checks that in the caller's terminal before it opens any window.
const env = cleanEnv(process.env, { root });
const io = {
  node: process.execPath,
  yt: join(dirname(dirname(fileURLToPath(import.meta.url))), 'yt', 'yt.mjs'),
  layoutPath: join(statePaths(config, root).dir, 'session-layout.kdl'),
  exists: existsSync,
  run: (cmd, args) => spawnSync(cmd, args, { encoding: 'utf8', env }),
  interactive: (cmd, args) => spawnSync(cmd, args, { stdio: 'inherit', env }).status ?? 0,
  writeLayout: (path, text) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); },
  out: (line) => console.log(line),
  err: (line) => console.error(line),
};
process.exit((step === 'start' ? startSession : attachSession)({ config, root, io }));
