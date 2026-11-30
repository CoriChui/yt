// Transcript lines in the shapes real ones have.
const line = (o) => JSON.stringify(o)
let n = 0

export const START = {
  owner: { origin: { kind: 'human' }, promptSource: 'typed', turnOrigin: 'human' },
  task: { origin: { kind: 'task-notification', producer: 'session-task' }, promptSource: 'system', turnOrigin: 'task_notification' },
  helper: { origin: { kind: 'peer', from: 'x', senderTaskId: 'a1' }, promptSource: 'system', turnOrigin: 'peer', isMeta: true },
  peer: { origin: { kind: 'peer', from: 'uds:/tmp/x.sock' }, promptSource: 'system', turnOrigin: 'peer', isMeta: true },
  scheduled: { promptSource: 'system', turnOrigin: 'scheduled', isMeta: true },
}
export const started = (kind, text = 'go') => line({ type: 'user', ...START[kind], message: { role: 'user', content: text } })
export const compacted = (turnOrigin) => line({ type: 'user', isCompactSummary: true, ...(turnOrigin ? { turnOrigin } : {}), message: { role: 'user', content: 'summary' } })
export const meta = (text) => line({ type: 'user', isMeta: true, message: { role: 'user', content: text } })
/** A call and its answer: ok, a decision ({decision, source}), or null for none yet. */
export function call(name, input, { cwd = '/elsewhere', answer = 'ok', decision = { decision: 'accept', source: 'config' }, error = false } = {}) {
  const id = `t${++n}`
  const use = line({ type: 'assistant', cwd, message: { content: [{ type: 'tool_use', id, name, input }] } })
  if (answer === null) return use
  return `${use}\n${line({ type: 'user', cwd, ...(decision ? { permissionDecision: decision } : {}), message: { content: [{ type: 'tool_result', tool_use_id: id, content: answer, is_error: error }] } })}`
}
export const said = (text) => line({ type: 'assistant', message: { content: [{ type: 'text', text }] } })
