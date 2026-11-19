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
// yt session run <pane> -- <command...>   type a command and Enter into a pane of the recording session
//                         (only this video's own recording session; any other is refused).
//                         --agent [--mode <m>] starts the agent there with its permission mode set
//                         and the pane's name as its session name, so no mode prompt shows on camera.
// yt session keys <pane> [--text <t>] [<key>...]   answer a prompt: literal text, then named keys
//                         (Enter, Down, "Ctrl c", y, 1), one send-keys each. Same refusals as run.
// yt session screen <pane>   print what the pane shows now (to read a prompt before answering it)
// yt session pane <name>  a pane's shell inside asciinema, saved to <video>/casts/; the layout runs it.
//                         The cast doesn't depend on OBS: a stalled OBS can't lose terminal output.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadConfigOrExit, resolveProjectRoot } from '../core/lib/project.mjs';
import { protect } from '../rec/lib/protect.mjs';
import { statePaths } from '../rec/lib/state.mjs';
import { castFile, cleanEnv } from './lib/session.mjs';
import { attachSession, parseTyping, startSession, typeIntoPane } from './lib/steps.mjs';

const [step, ...rest] = process.argv.slice(2);
const USAGE = 'usage: yt session start | attach | pane <name> | run <pane> [--agent [--mode <m>]] [-- <command...>] | keys <pane> [--text <t>] [<key>...] | screen <pane>';
const parsed = ['run', 'keys', 'screen'].includes(step) ? parseTyping(step, rest) : null;
if (!(['start', 'attach'].includes(step) && rest.length === 0) && !(step === 'pane' && rest.length === 1) && !parsed) {
  console.error(USAGE);
  process.exit(2);
}
const fail = (msg) => {
  console.error(`yt session ${step}: ${msg}`);
  process.exit(1);
};

const root = resolveProjectRoot({ cwd: process.cwd(), env: process.env });
if (!root) fail('run it in a video folder (no video.json found)');
const { config } = loadConfigOrExit(root, 'yt session');
const panes = config.recording?.panes ?? [];

if (parsed) {
  const r = typeIntoPane({ config, parsed, run: (cmd, args) => spawnSync(cmd, args, { encoding: 'utf8' }) });
  if (!r.ok) fail(r.message);
  console.log(r.message);
  process.exit(0);
}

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
