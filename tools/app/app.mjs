#!/usr/bin/env node
// yt app open <name>   opens apps.<name> as a clean browser window (its own empty profile, sound the
//                      window capture records) and points its scene's window capture at it
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

import { loadConfigOrExit, resolveProjectRoot } from '../core/lib/project.mjs';
import { ObsError, obsRequests, pickWindow, repointWindow, windowRegex } from '../obs/lib/obs.mjs';
import { sceneConfig, shellArg } from '../rec/lib/audio.mjs';
import { statePaths } from '../rec/lib/state.mjs';
import { chromeArgs } from './lib/browser.mjs';

const [step, name, ...extra] = process.argv.slice(2);
if (step !== 'open' || !name || extra.length) {
  console.error('usage: yt app open <name>');
  process.exit(2);
}
const fail = (msg) => {
  console.error(`yt app open: ${msg}`);
  process.exit(1);
};
const root = resolveProjectRoot({ cwd: process.cwd(), env: process.env });
if (!root) fail('run it in a video folder (no video.json found)');
const { config } = loadConfigOrExit(root, 'yt app');
const app = config.apps?.[name];
if (!app) fail(`no app "${name}" in apps (have: ${Object.keys(config.apps ?? {}).join(', ') || 'none'})`);
const scene = sceneConfig(config, app.scene);
if (scene?.kind !== 'window') fail(`apps.${name}.scene "${app.scene}" must be a window scene in recording.scenes`);
const browserPath = app.browser ?? config.browser.path;
if (!existsSync(browserPath)) fail(`no browser at ${browserPath} (set ${app.browser ? `apps.${name}.browser` : 'browser.path'})`);

const obs = (requests) => obsRequests(requests, { config });
const re = windowRegex(scene, config);
const windows = async () => (await obs([['GetInputPropertiesListPropertyItems', { inputName: scene.input, propertyName: 'window' }]]))[0].propertyItems;
try {
  const before = (await windows()).map((i) => i.itemValue);
  const profile = join(statePaths(config, root).dir, 'profiles', name);
  mkdirSync(profile, { recursive: true });
  spawn(browserPath, chromeArgs({ url: app.url, profile, width: app.width, height: app.height, x: app.x, y: app.y, debugPort: app.debugPort }), { stdio: 'ignore', detached: true }).unref();
  let id = null;
  for (let i = 0; i < 30 && id === null; i++) {
    await new Promise((r) => setTimeout(r, 500));
    id = pickWindow(await windows(), re, before);
  }
  if (id === null) fail(`the window opened, but none matches ${re} for "${scene.input}": check recording.scenes.${scene.name}.window`);
  await repointWindow(obs, scene, re, { ignore: before });
  console.log(`app: "${name}" is open; OBS "${scene.input}" captures window ${id}. Show it: yt obs scene ${shellArg(scene.name)}`);
} catch (e) {
  if (!(e instanceof ObsError)) throw e;
  fail(e.message);
}
