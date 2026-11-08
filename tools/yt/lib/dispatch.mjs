// Maps each `yt <tool>` subcommand to its entry. A string is a node file
// relative to tools/; {exec} is a program relative to the foundation root,
// run with the arguments unchanged.
export const TOOLS = {
  doctor: 'doctor/doctor.mjs',
  init: 'init/init.mjs',
  pitch: 'init/pitch.mjs',
  root: 'core/root.mjs',
  scout: { exec: 'scout/bin/scout' },
}

export function resolveTool(name) {
  if (Object.hasOwn(TOOLS, name)) {
    const t = TOOLS[name]
    return typeof t === 'string' ? { entry: t } : { exec: t.exec }
  }
  return { error: `unknown tool "${name}". Tools: ${Object.keys(TOOLS).join(', ')}` }
}
