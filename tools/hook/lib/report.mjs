// The hook stage's markdown files. Pure: everything comes in through the arguments.

const signalText = s => ['clicks', 'talk', 'attention'].map(k => `${k} ${s?.[k] ?? 'unmeasured'}`).join(', ')
const fam = r => r.family ?? 'no family'
const local = r => (r.local ? `in this search, ${r.local.n} tagged ${fam(r)} ${r.local.n === 1 ? 'title' : 'titles'}, median ${r.local.median.toFixed(1)}x` : `no tagged ${fam(r)} titles in this search`)

// meta: { date, title, slug, table, skipped }
export function renderCandidates(rows, meta) {
  const out = [
    `# Hook candidates: ${meta.title} (${meta.date})`,
    '',
    `The angle table is provisional: ${meta.table.source}`,
    '',
    'The table only orders this list, so families come in the same order every run. The bakeoff judges the sentences, and the owner picks.',
    '',
    'Verdicts: lead (wins clicks, talk and attention), maybe (wins some), title only (wins clicks alone), unproven (wins none), context (a method question, never the stake).',
    '',
  ]
  rows.forEach((r, i) => {
    out.push(
      `## ${i + 1}. ${r.id}, ${fam(r)}: ${r.verdict}`,
      '',
      `> ${r.sentence}`,
      '',
      ...(r.lift === null ? [] : [`- Lift ${r.lift} (n=${r.n})${r.aiLift !== null ? `, AI as the headline ${r.aiLift}` : ''}. Signals: ${signalText(r.signals)}.`]),
      `- ${local(r)[0].toUpperCase()}${local(r).slice(1)}.`,
      ...r.notes.map(n => `- Note: ${n}.`),
      '- Titles:',
      ...r.titles.map(t => `  - ${t}`),
      `- First 20 seconds: ${r.first20}`,
      '- Facts:',
      ...r.facts.map(f => `  - ${f.text} (${f.ref})`),
      '',
    )
  })
  if (meta.skipped.length) {
    out.push('## Families skipped', '')
    for (const s of meta.skipped) out.push(`- ${s.family ?? 'no family'} (${s.id}), skipped: ${s.skipped}`)
    out.push('')
  }
  return out.join('\n')
}

export function renderBrief(rows, meta) {
  const out = [
    `# Bakeoff brief: the hook sentence for "${meta.title}"`,
    '',
    'This round is about the hook sentence only. Not the structure, not the edit. Judge each sentence below as the line a stranger hears in the first 20 seconds while the picture shows the result or the odd thing happening.',
    '',
    'Score each candidate on:',
    '- The stranger test: does someone who knows nothing about this video want the answer?',
    '- The three signals: would it win the click, the comments and the replay, not just the click?',
    '- Honesty: does every fact it rests on hold up? A sentence that promises more than its facts loses.',
    '',
    'A method question ("how do you do X?") is context for the story, not a stake. Score it as context. The order below comes from a provisional angle table and is not a judgment of the sentences.',
    '',
    ...(meta.rules ? ['## Hook rules (creator-rules.md, the Hook section, word for word)', '', meta.rules.text, '', `The candidates were written against: ${(meta.cited ?? []).join(', ')}. Judge the sentences against all of them.`, ''] : []),
  ]
  for (const r of rows) {
    out.push(`## ${r.id} (${fam(r)}${r.role === 'context' ? ', method question' : ''})`, '', `> ${r.sentence}`, '', 'Facts:')
    for (const f of r.facts) out.push(`- ${f.text} (${f.ref})`)
    out.push(`First 20 seconds: ${r.first20}`, '')
  }
  return out.join('\n')
}

// result: hook/check.json. Shows ids and the candidates' own fact text, never
// moment text: moments/ is untracked because it quotes transcripts.
export function renderCheck(result, doc, meta) {
  const byId = new Map(doc.candidates.map(c => [c.id, c]))
  const out = [`# Hook check after recording: ${meta.title} (${meta.date})`, '']
  if (result.pick) out.push(result.pickKept ? `The owner's pick, ${result.pick}, still holds: every planned fact was filmed and every ref is real.` : `The owner's pick, ${result.pick}, was dropped: some of its facts did not hold up after recording.`, '')
  out.push('## Kept', '')
  if (!result.kept.length) out.push('None.')
  for (const id of result.kept) {
    const c = byId.get(id)
    out.push(`- ${id} (${fam(c)}): ${c.sentence}`, ...c.facts.map(f => `  - ${f.text} (${f.ref})`))
  }
  out.push('', '## Dropped', '')
  if (!result.dropped.length) out.push('None.')
  for (const d of result.dropped) {
    const c = byId.get(d.id)
    out.push(`- ${d.id} (${fam(c)}): ${c.sentence}`, '  Facts that did not hold:', ...d.unmapped.map(u => `  - ${u.text} (${u.ref})`))
  }
  return out.join('\n') + '\n'
}
