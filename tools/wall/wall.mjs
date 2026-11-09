#!/usr/bin/env node
// yt wall test   for a video with wall.enabled: a headless agent in wall.cwd tries to write a probe file
//                at each of wall.probes; the disk says whether the wall held. Runs a real agent (it costs
//                tokens), so it runs only when the owner asks. Results go to <out>/state/wall-tests.jsonl,
//                and yt rec preflight fails until a test passes with the current wall settings.
import { spawnSync } from 'node:child_process';

import { runtimeName } from '../core/lib/foundation.mjs';
import { loadConfig, resolveProjectRoot } from '../core/lib/project.mjs';
import { statePaths } from '../rec/lib/state.mjs';
import { runWall } from './lib/wall.mjs';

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
  const r = spawnSync(runtimeName(), ['-p', prompt, '--output-format', 'text'], { cwd, encoding: 'utf8', timeout: 300_000 });
  if (r.error) throw new Error(`could not run the agent: ${r.error.message}`);
  return r.stdout;
};
const r = await runWall({ config, root, state: statePaths(config).dir, runner });
for (const line of r.lines) console.log(line);
console.log(r.ok ? 'wall test: the wall held' : 'wall test: the wall has a hole. Fix the settings, then run yt wall test again.');
process.exit(r.ok ? 0 : 1);
