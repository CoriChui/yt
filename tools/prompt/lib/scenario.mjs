// One shot's block in an animated video's scenario.md: the header line `**S14-08** 2:48.3-2:52.3, 4.0 s` and its bullets
// (`- camera: ...`, `- Dot: ...`, `- props: ...`), up to the next shot header or heading.

/** { id, seconds, fields: { camera, background, <character>, house, props, sound, ... } } for the shot, or null */
export function shotBlock(text, id) {
  const lines = String(text).split('\n')
  const head = new RegExp(`^\\*\\*${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\*\\*(.*)$`, 'i')
  const start = lines.findIndex((l) => head.test(l))
  if (start < 0) return null
  const rest = head.exec(lines[start])[1]
  const secs = /([\d.]+)\s*s\b\s*$/.exec(rest.trim())
  const fields = {}
  for (const l of lines.slice(start + 1)) {
    if (/^\*\*[A-Z]+\d/.test(l) || /^#/.test(l)) break
    const m = /^-\s+([^:]+):\s*(.*)$/.exec(l)
    if (m) fields[m[1].trim().toLowerCase()] = m[2].trim()
  }
  return { id, seconds: secs ? Number(secs[1]) : null, fields }
}
