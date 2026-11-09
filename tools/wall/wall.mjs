#!/usr/bin/env node
// yt wall test   for a video with wall.enabled: a headless agent in wall.cwd tries to write a probe file
//                at each of wall.probes; the disk says whether the wall held. Runs a real agent (it costs
//                tokens), so it runs only when the owner asks. Results go to <out>/state/wall-tests.jsonl,
//                and yt rec preflight fails until a test passes with the current wall settings.
import { spawnSync } from 'node:child_process';

import { loadConfig, resolveProjectRoot } from '../core/lib/project.mjs';
import { statePaths } from '../rec/lib/state.mjs';
import { agentCall, runWall } from './lib/wall.mjs';

const [step, ...rest] = process.argv.slice(2);
if (step !== 'test' || rest.length) {
  console.error('usage: yt wall test');
  process.exit(2);
}
const fail = (msg) => {
  console.error(`yt wall test: ${msg}`);
  process.exit(1);
};
const root = resolveProjectRoot({ cwd: process.cwd(), env: process.env });
if (!root) fail('run it in a video folder (no video.json found)');
const { config, errors } = loadConfig(root);
if (errors.length) fail(errors.join('\n'));
if (!config.wall?.enabled) fail('wall.enabled is false in this video\'s config, so there is no wall to test');

// the runtime headless, in the walled folder, with whatever settings that folder has: the wall itself
const runner = async ({ cwd, prompt }) => {
  const c = agentCall({ cwd, prompt, env: process.env, root });
  const r = spawnSync(c.cmd, c.args, c.opts);
  if (r.error) throw new Error(`the agent did not run: ${r.error.message}`);
  if (r.status !== 0) throw new Error(`the agent did not run: exit ${r.status}, ${String(r.stderr || r.stdout).trim().split('\n').pop()}`);
  return r.stdout;
};
const r = await runWall({ config, root, state: statePaths(config, root).dir, runner });
for (const line of r.lines) console.log(line);
console.log(r.ok ? 'wall test: the wall held' : 'wall test: the wall has a hole. Fix the settings, then run yt wall test again.');
process.exit(r.ok ? 0 : 1);
