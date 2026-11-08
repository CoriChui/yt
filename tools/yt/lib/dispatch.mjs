// Maps each `yt <tool>` subcommand to its entry file, relative to tools/.
export const TOOLS = {
  doctor: 'doctor/doctor.mjs',
  init: 'init/init.mjs',
  pitch: 'init/pitch.mjs',
}

export function resolveTool(name) {
  if (Object.hasOwn(TOOLS, name)) return { entry: TOOLS[name] }
  return { error: `unknown tool "${name}". Tools: ${Object.keys(TOOLS).join(', ')}` }
}
