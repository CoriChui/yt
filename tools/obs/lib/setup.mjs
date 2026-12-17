// yt obs setup: the scenes and inputs recording.scenes needs, created in OBS when missing. It never
// edits or removes anything that is there: the owner's OBS setup is theirs. It does not list any
// property of an input either (listing a screen capture's display_uuid crashed OBS 33.0.1).

import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const INPUTS = {
  window: { inputKind: 'screen_capture', inputSettings: { type: 1, show_cursor: false } },
  // a display capture with no display_uuid records black: planSetup fills it in (see displayUuid)
  display: { inputKind: 'screen_capture', inputSettings: { type: 0, show_cursor: false } },
  // an application capture; the owner picks the app in OBS (listing apps can crash OBS 33.0.1)
  app: { inputKind: 'screen_capture', inputSettings: { type: 2 } },
};

const sceneIn = (names, wanted) => names.find((n) => n.toLowerCase() === wanted.toLowerCase());

/**
 * obsState: { scenes: [name], inputs: [{ inputName, inputKind }], items: { scene: [sourceName] } }.
 * opts.displayUuid: the main display's UUID, put into every new display input (a display capture without
 * one records black). Without it the plan carries a note instead of a silent black input.
 * Returns [{ action: 'create-scene' | 'create-input' | 'add-item', sceneName, inputName?, inputKind?,
 * inputSettings?, note? }].
 */
export function planSetup(obsState, config, { displayUuid = null } = {}) {
  const plan = [];
  const kinds = new Map(obsState.inputs.map((i) => [i.inputName, i.inputKind]));
  for (const [wanted, cfg] of Object.entries(config.recording?.scenes ?? {})) {
    // scene names match without case (as resolveScene does); the plan uses the name OBS has
    const there = sceneIn(obsState.scenes, wanted);
    const sceneThere = there !== undefined;
    const sceneName = there ?? wanted;
    if (!sceneThere) plan.push({ action: 'create-scene', sceneName });
    const inScene = sceneThere && (obsState.items[sceneName] ?? []).includes(cfg.input);
    if (inScene) continue;
    if (kinds.has(cfg.input)) {
      const kind = kinds.get(cfg.input);
      const note = kind !== 'screen_capture' ? `"${cfg.input}" is a ${kind}, not a window capture: left as it is` : undefined;
      plan.push({ action: 'add-item', sceneName, inputName: cfg.input, ...(note ? { note } : {}) });
    } else {
      const input = { ...INPUTS[cfg.kind] };
      if (cfg.kind === 'display') {
        if (displayUuid) input.inputSettings = { ...input.inputSettings, display_uuid: displayUuid };
        else input.note = 'no display_uuid found: this capture will record black until you pick the display in OBS';
      }
      plan.push({ action: 'create-input', sceneName, inputName: cfg.input, ...input });
    }
  }
  return plan;
}

export const describe = (a) => ({
  'create-scene': `create scene "${a.sceneName}"`,
  'create-input': `create input "${a.inputName}" (${a.inputKind} ${JSON.stringify(a.inputSettings)}) in scene "${a.sceneName}"`,
  'add-item': `add the existing input "${a.inputName}" to scene "${a.sceneName}"`,
})[a.action] + (a.note ? ` (${a.note})` : '');

/** Runs a plan through obs(requests). Only create requests. */
export async function applySetup(obs, plan) {
  for (const a of plan) {
    if (a.action === 'create-scene') await obs([['CreateScene', { sceneName: a.sceneName }]]);
    else if (a.action === 'create-input') await obs([['CreateInput', { sceneName: a.sceneName, inputName: a.inputName, inputKind: a.inputKind, inputSettings: a.inputSettings }]]);
    else if (a.action === 'add-item') await obs([['CreateSceneItem', { sceneName: a.sceneName, sourceName: a.inputName }]]);
    else throw new Error(`unknown setup action ${a.action}`);
  }
}

/** What OBS has now, for planSetup. */
export async function readObsState(obs, config) {
  const [{ scenes }, { inputs }] = await obs([['GetSceneList'], ['GetInputList', {}]]);
  const names = scenes.map((s) => s.sceneName);
  const items = {};
  for (const wanted of Object.keys(config.recording?.scenes ?? {})) {
    const name = sceneIn(names, wanted);
    if (name === undefined || items[name]) continue;
    const [{ sceneItems }] = await obs([['GetSceneItemList', { sceneName: name }]]);
    items[name] = sceneItems.map((i) => i.sourceName);
  }
  return { scenes: names, inputs: inputs.map((i) => ({ inputName: i.inputName, inputKind: i.inputKind })), items };
}

const SWIFT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'skills', 'record', 'scripts', 'display-uuid.swift');

/** The main display's UUID (skills/record/scripts/display-uuid.swift), or null. run(cmd, args) -> { status, stdout } is a test seam. */
export function displayUuid(run = (c, a) => spawnSync(c, a, { encoding: 'utf8' })) {
  const r = run('swift', [SWIFT]);
  const out = String(r?.stdout ?? '').trim();
  return r?.status === 0 && /^[0-9A-Fa-f-]{36}$/.test(out) ? out : null;
}

/** Whether a plan creates a display input (only then is the UUID looked up). */
export const needsDisplayUuid = (plan, config) => plan.some((a) => a.action === 'create-input' && config.recording?.scenes && Object.values(config.recording.scenes).some((s) => s.input === a.inputName && s.kind === 'display'));
