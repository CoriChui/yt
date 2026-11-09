// The OBS audio a scene needs: inputs in audio.muted must be muted (a missing one is fine, nothing to
// hear), inputs in audio.live must exist and be on. Used by rec start and rec preflight.

/** A scene name as the owner types it in a command: quoted when it has a space ("yt Terminal"). */
export const shellArg = (s) => (/^[\w./:-]+$/.test(s) ? s : `"${String(s).replace(/(["\\$`])/g, '\\$1')}"`);

export function sceneConfig(config, scene) {
  const scenes = config.recording?.scenes ?? {};
  const key = Object.keys(scenes).find((k) => k.toLowerCase() === String(scene).toLowerCase());
  return key ? { name: key, ...scenes[key] } : null;
}

/** obs(requests) -> responses. Returns plain problem lines, empty when all is well. */
export async function audioProblems(obs, sceneCfg) {
  const { muted = [], live = [] } = sceneCfg?.audio ?? {};
  if (!muted.length && !live.length) return [];
  const [{ inputs }] = await obs([['GetInputList', {}]]);
  const names = new Set(inputs.map((i) => i.inputName));
  const isMuted = async (inputName) => (await obs([['GetInputMute', { inputName }]]))[0].inputMuted;
  const out = [];
  for (const name of muted) if (names.has(name) && !(await isMuted(name))) out.push(`"${name}" is not muted`);
  for (const name of live) {
    if (!names.has(name)) out.push(`no "${name}" source in OBS`);
    else if (await isMuted(name)) out.push(`"${name}" is muted`);
  }
  return out;
}
