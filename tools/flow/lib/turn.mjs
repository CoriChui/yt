// What a turn was, read from the end of its transcript: who started it, whether it worked in the video folder, and whether
// something is still open for the owner. Anything that cannot be read is 'unknown', which never sends a session on.
import { closeSync, fstatSync, openSync, readSync } from 'node:fs'
import { basename, isAbsolute, resolve, sep } from 'node:path'

export const TAIL = 4 * 1024 * 1024
const STARTS = { human: 'owner', task_notification: 'task', 'task-notification': 'task', peer: 'peer' }
const EDITS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit'])
// yt as a command word, by name or by path, at the start of a command
const YT = /(?:^|[\n;&|(]|\b(?:do|then|else|exec|env|utility|background)\s)\s*(?:[A-Za-z_]\w*=\S*\s+)*["']?(?:[^\s"';&|]*\/)?yt["']?\s+([a-z-]+)(?:[ \t]+([^\s;&|)]+))?/g
// yt commands that only read: they are not work
const READS = new Set(['help', '-h', '--help', 'status', 'measure', 'tokens', 'doctor', 'bug', 'youtube', 'stats'])
const readOnly = (sub, arg) => READS.has(sub) || ['status', 'list', 'show', '--help', '-h'].includes(arg) || (sub === 'flow' && !['start', 'end'].includes(arg))
const works = (cmd) => [...cmd.matchAll(YT)].some((m) => !readOnly(m[1], m[2]))
const DENIED = /^(?:The user doesn't want to|Permission to use .{1,80} has been denied|.{0,60}\bpermission\b.{0,60}\bdenied\b)/i
const UNKNOWN = { startedBy: 'unknown', touched: false, asked: false, denied: false, plan: false }

function tail(file) {
  const fd = openSync(file, 'r')
  try {
    const { size } = fstatSync(fd)
    const n = Math.min(size, TAIL)
    const buf = Buffer.alloc(n)
    let got = 0
    while (got < n) {
      const r = readSync(fd, buf, got, n - got, size - n + got)
      if (!r) break
      got += r
    }
    const rows = buf.subarray(0, got).toString('utf8').split('\n')
    return size > n ? rows.slice(1) : rows
  } finally {
    closeSync(fd)
  }
}

const blocks = (e) => (Array.isArray(e.message?.content) ? e.message.content : [])
const textOf = (v) => (typeof v === 'string' ? v : Array.isArray(v) ? v.map((b) => b?.text ?? '').join('\n') : '')

/** Who a user entry starts a turn for, or null when it is not a start (a tool result, a hook's words, an image note). */
function startOf(e) {
  if (e.type !== 'user' || e.isSidechain || blocks(e).some((b) => b?.type === 'tool_result')) return null
  const text = textOf(e.message?.content)
  if (/^\s*Stop hook feedback/.test(text)) return null
  if (/^\s*(?:Another\b[^\n]{0,60}\bmessage:\s*)?<teammate-message\b/.test(text)) return 'task' // a helper of this session
  const kind = e.origin?.kind ?? e.turnOrigin
  if (!kind) return e.isCompactSummary ? 'unknown' : e.isMeta || /^\s*<(?:bash-|local-command)/.test(text) ? null : 'unknown'
  // a helper this session started hands back; another session's message has no task of ours behind it
  if (kind === 'peer' && e.origin?.senderTaskId) return 'task'
  return STARTS[kind] ?? 'unknown'
}

const inside = (root, p, cwd) => {
  if (typeof p !== 'string' || !p) return false
  const full = isAbsolute(p) ? resolve(p) : resolve(cwd ?? '/', p)
  return full === root || full.startsWith(root + sep)
}

// the scratchpad is notes: an edit of it alone is not work
const edits = (root, p, cwd) => inside(root, p, cwd) && basename(p) !== 'scratchpad.md'

/**
 * The turn at the end of a transcript: startedBy owner, task (a background task or a helper of this session), peer (another
 * session) or unknown; touched: it edited a file in root or ran a yt command there that does something; asked: a question to the owner is open;
 * denied: a call was refused and nothing went through after it, or the owner refused one; plan: a plan waits for approval.
 */
export function readTurn(transcriptPath, root) {
  let entries
  try {
    entries = tail(transcriptPath).flatMap((l) => {
      if (!l.includes('"type":"user"') && !l.includes('"type":"assistant"')) return []
      try { return [JSON.parse(l)] } catch { return [] }
    })
  } catch {
    return { ...UNKNOWN }
  }
  const from = entries.findLastIndex((e) => startOf(e) !== null)
  if (from < 0) return { ...UNKNOWN }
  const out = { ...UNKNOWN, startedBy: startOf(entries[from]) }
  const open = new Map() // question and plan calls with no answer yet
  let refused = false
  for (const e of entries.slice(from)) {
    if (e.isSidechain) continue
    for (const b of blocks(e)) {
      if (b?.type === 'tool_use') {
        if (['AskUserQuestion', 'ExitPlanMode'].includes(b.name)) open.set(b.id, b.name)
        if (EDITS.has(b.name)) out.touched ||= edits(root, b.input?.file_path ?? b.input?.notebook_path, e.cwd)
        if (b.name === 'Bash') {
          const cmd = String(b.input?.command ?? '')
          out.touched ||= works(cmd) && (inside(root, e.cwd, null) || cmd.includes(root))
        }
      } else if (b?.type === 'tool_result') {
        const d = e.permissionDecision
        const no = d ? d.decision !== 'accept' : b.is_error === true && DENIED.test(textOf(b.content))
        const asked = open.get(b.tool_use_id)
        if (!b.is_error) open.delete(b.tool_use_id)
        else if (asked === undefined && no && d?.source !== 'hook') out.denied = true
        // a hook's refusal is the agent's to fix: it counts only while nothing went through after it
        if (no) refused = true
        else if (!b.is_error) refused = false
      }
    }
  }
  out.denied ||= refused
  out.asked = [...open.values()].includes('AskUserQuestion')
  out.plan = [...open.values()].includes('ExitPlanMode')
  return out
}

// asking with no question mark
const ASKS = /\b(?:needs?|waits?|waiting|ready) (?:for |on |only )*(?:you|your|the owner)\b|\bi need (?:a|an|one) (?:yes|ok|pick|call|answer|decision|word)\b|\b(?:pick|choose|select) (?:one|between|the one|a |an |which|from|option)|\b(?:tell|let) me (?:which|what|if|whether|know|when|your)\b|\byour (?:call|pick|choice|turn|yes|ok|okay|decision|verdict|word|approval|move)\b|\b(?:say|reply|answer|type|send) (?:me )?(?:with )?(?:yes|no|go|ok|which|when|the (?:letter|number|id)|["“'`])|\breply with\b|\b(?:up to|waits? (?:for|on)|ready for) you\b|\bon your (?:yes|ok|word|go)\b|\bif you (?:want|like|prefer|agree|say)\b|\bonce you\b|\bwhich (?:one )?do you\b|\bto decide\b/i

/** True when a closing message asks something: a question mark outside code, links and quoted words, or words that ask. A message that is not there counts as asking. */
export function asksSomething(message) {
  if (typeof message !== 'string') return true
  const t = message.replace(/[’‘]/g, "'")
    .replace(/```[\s\S]*?(?:```|$)/g, ' ').replace(/`[^`\n]*`/g, ' ')
    .replace(/\bhttps?:\/\/\S+/g, ' ')
    .replace(/"[^"\n]{0,300}"|“[^”\n]{0,300}”/g, ' ')
  return /[?？]/.test(t) || ASKS.test(t)
}
