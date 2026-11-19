// Typing into a pane of this video's own recording session (yt session run / keys). Everything that
// touches zellij goes through run(cmd, args) -> { status, stdout, stderr, error }, as spawnSync gives it,
// so tests use a fake. The target is only ever the session yt session start made: it must be running,
// its layout must hold yt session pane entries, and the pane must be one of them. Anything else is
// refused, so an agent can never type into the owner's own workspace.
import { runtimeName } from '../../core/lib/foundation.mjs';
import { recordingPanes, sessionName, shellQuote } from './session.mjs';

/** The permission modes the agent runtime takes on its command line. */
export const AGENT_MODES = ['default', 'acceptEdits', 'plan', 'auto', 'dontAsk', 'bypassPermissions'];

/** A word typed as it is when it is plain, single-quoted when the shell would read it as more than a word. */
const word = (s) => (/^[\w./:=@%+,-]+$/.test(s) ? s : shellQuote(s));

/**
 * The line typed for `yt session run <pane> -- <command...>`. One argument is a whole command line and
 * is typed as it is (so pipes and && work); several are words, quoted where needed.
 */
export function commandLine(args) {
  const line = args.length === 1 ? args[0] : args.map(word).join(' ');
  if (!line.trim()) throw new Error('no command to type');
  if (/[\r\n]/.test(line)) throw new Error('a command is one line: it has a line break (run it as a script instead)');
  return line;
}

/**
 * The line that starts the agent in a pane with no first-run questions beyond folder trust: the
 * permission mode is set on the command line (so no mode prompt shows on camera) and the session is
 * named after the pane. Folder trust is the runtime's one question left; it is asked once per folder.
 */
export function agentLine({ pane, mode, extra = [] }) {
  if (!AGENT_MODES.includes(mode)) throw new Error(`permission mode "${mode}" is not one of ${AGENT_MODES.join(', ')}`);
  return ['--permission-mode', mode, '-n', pane, ...extra].reduce((line, a) => `${line} ${word(a)}`, runtimeName());
}

/**
 * Finds the pane to type into. -> { ok: true, session, paneId: 'terminal_<n>' } or { ok: false, message }.
 * Refuses (never guesses) when the session is not running, is not a recording session, has no pane by
 * that name, or the pane's program has exited.
 */
export function findPane({ config, name, run }) {
  const session = sessionName(config);
  const no = (message) => ({ ok: false, message });
  const panes = config.recording?.panes ?? [];
  if (!panes.some((p) => p.name === name)) return no(`no pane "${name}" in recording.panes (have: ${panes.map((p) => p.name).join(', ')})`);
  const list = run('zellij', ['list-sessions', '--short', '--no-formatting']);
  if (list.error) return no('zellij is not installed (brew install zellij)');
  if (!String(list.stdout ?? '').split('\n').map((s) => s.trim()).includes(session)) {
    return no(`the recording session "${session}" is not running. Start it with yt session start (it opens the window and makes the session).`);
  }
  const dump = run('zellij', ['-s', session, 'action', 'dump-layout']);
  if (dump.status !== 0) return no(`could not read the layout of the zellij session "${session}", so nothing is typed into it`);
  const found = recordingPanes(dump.stdout).names;
  if (!found.length) return no(`the zellij session "${session}" is not this video's recording session (none of its panes runs yt session pane), so nothing is typed into it`);
  if (!found.includes(name)) return no(`the recording session "${session}" has no pane "${name}" (it has: ${found.join(', ')}). Panes change only in a new session: zellij delete-session --force ${session}, then yt session start`);
  const ls = run('zellij', ['-s', session, 'action', 'list-panes', '--json']);
  let all;
  try { all = JSON.parse(ls.stdout); } catch { all = null; }
  if (ls.status !== 0 || !Array.isArray(all)) return no(`could not list the panes of the zellij session "${session}"`);
  const mine = new RegExp(`session\\W+pane\\W+${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`);
  const hits = all.filter((p) => !p.is_plugin && mine.test(String(p.terminal_command ?? '')));
  const hit = hits.length ? hits : all.filter((p) => !p.is_plugin && p.title === name);
  if (hit.length !== 1) return no(`found ${hit.length} panes named "${name}" in the zellij session "${session}", expected 1, so nothing is typed`);
  if (hit[0].exited) return no(`the pane "${name}" has exited (its shell is gone). Recreate the session: zellij delete-session --force ${session}, then yt session start`);
  return { ok: true, session, paneId: `terminal_${hit[0].id}` };
}

const act = (run, session, paneId, verb, args) => run('zellij', ['-s', session, 'action', verb, '-p', paneId, ...args]);

/** Types `line` and presses Enter. -> { ok, message? } */
export function typeLine({ session, paneId, line, run }) {
  const w = act(run, session, paneId, 'write-chars', [line]);
  if (w.status !== 0) return { ok: false, message: `zellij could not type: ${(w.stderr || '').trim()}` };
  const k = act(run, session, paneId, 'send-keys', ['Enter']);
  return k.status === 0 ? { ok: true } : { ok: false, message: `zellij could not press Enter: ${(k.stderr || '').trim()}` };
}

/** Sends literal text (no Enter) and then each key, one send-keys call per key. -> { ok, message? } */
export function sendKeys({ session, paneId, text, keys = [], run }) {
  if (text) {
    const w = act(run, session, paneId, 'write-chars', [text]);
    if (w.status !== 0) return { ok: false, message: `zellij could not type: ${(w.stderr || '').trim()}` };
  }
  for (const key of keys) {
    const k = act(run, session, paneId, 'send-keys', [key]);
    if (k.status !== 0) return { ok: false, message: `zellij could not send "${key}": ${(k.stderr || '').trim()}` };
  }
  return { ok: true };
}
