// yt session start and attach, with everything that touches the machine passed in as io, so tests run
// them with a fake zellij, window opener and terminal.
// io: { run(cmd, args) -> { status, stdout, stderr, error } (captured), interactive(cmd, args) -> exit status
// (on the caller's terminal), exists(path), writeLayout(path, text), out(line), err(line), node, yt, layoutPath }
import { agentLine, commandLine, findPane, sendKeys, typeLine } from './type.mjs';
import { attachPlan, layoutKdl, sessionName, sessionTitle, windowLaunch } from './session.mjs';

/**
 * yt session start: opens the recording window, which runs yt session attach. The session check runs here
 * first, in the caller's terminal: the window closes on a refusal (or shows the owner's workspace on camera
 * if it didn't refuse), so a refusal or warning printed only there is never read. Returns the exit code.
 */
export function startSession({ config, root, io }) {
  const fail = (msg) => { io.err(`yt session start: ${msg}`); return 1; };
  const app = config.recording?.terminalApp ?? '/Applications/Ghostty.app';
  if (!io.exists(app)) return fail(`no terminal app at ${app} (set recording.terminalApp)`);
  const plan = attachPlan({ session: sessionName(config), panes: config.recording?.panes ?? [], layout: config.recording?.layout, run: io.run });
  if (plan.action === 'fail' || plan.action === 'refuse') return fail(plan.message);
  for (const w of plan.warnings ?? []) io.err(`yt session start: warning: ${w}`);
  const title = sessionTitle(config);
  const r = io.run('open', windowLaunch({ app, title, root, node: io.node, yt: io.yt }));
  if (r.status !== 0) return fail(`could not open ${app}: ${(r.stderr || '').trim()}`);
  io.out(`session: opened a window titled "${title}" with the zellij session ${sessionName(config)}. Point OBS at it: yt obs window <scene>`);
  return 0;
}

/** yt session attach: attaches to the recording session, or makes it from recording.panes. Returns the exit code. */
export function attachSession({ config, root, io }) {
  const session = sessionName(config);
  const panes = config.recording?.panes ?? [];
  const plan = attachPlan({ session, panes, layout: config.recording?.layout, run: io.run });
  if (plan.action === 'fail' || plan.action === 'refuse') { io.err(`yt session attach: ${plan.message}`); return 1; }
  if (plan.action === 'attach') {
    for (const w of plan.warnings) io.err(`yt session attach: warning: ${w}`);
    return io.interactive('zellij', ['attach', session]);
  }
  io.writeLayout(io.layoutPath, layoutKdl({ panes, root, node: io.node, yt: io.yt, layout: config.recording?.layout }));
  // No mouse hover tips: zellij 0.45 draws "Alt <Click> - group" help over the panes, on camera
  return io.interactive('zellij', ['--session', session, '--new-session-with-layout', io.layoutPath, 'options', '--mouse-hover-tips', 'false', '--mouse-hover-effects', 'false']);
}

/**
 * The arguments of `yt session run|keys`, or null when they are wrong.
 * run <pane> -- <command...> | run <pane> --agent [--mode <m>] [-- <extra agent args...>]
 * keys <pane> [--text <t>] [<key>...]
 */
export function parseTyping(step, rest) {
  const [pane, ...args] = rest;
  if (!pane || pane.startsWith('-')) return null;
  if (step === 'screen') return args.length ? null : { step, pane };
  if (step === 'keys') {
    const keys = [];
    let text;
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '--text') { if (text !== undefined || i + 1 >= args.length) return null; text = args[++i]; } else keys.push(args[i]);
    }
    return text === undefined && !keys.length ? null : { step, pane, text, keys };
  }
  const dash = args.indexOf('--');
  const flags = dash < 0 ? args : args.slice(0, dash);
  const command = dash < 0 ? [] : args.slice(dash + 1);
  const agent = flags.includes('--agent');
  const mi = flags.indexOf('--mode');
  const mode = mi < 0 ? undefined : flags[mi + 1];
  if (flags.some((f, i) => f !== '--agent' && f !== '--mode' && flags[i - 1] !== '--mode')) return null;
  if (mi >= 0 && (!agent || !mode)) return null;
  if (!agent && !command.length) return null;
  return { step, pane, agent, mode, command };
}

/** yt session run / keys: types into a pane of the recording session. -> { ok, message } */
export function typeIntoPane({ config, parsed, run }) {
  const found = findPane({ config, name: parsed.pane, run });
  if (!found.ok) return found;
  const { session, paneId } = found;
  if (parsed.step === 'screen') {
    const d = run('zellij', ['-s', session, 'action', 'dump-screen', '-p', paneId]);
    return d.status === 0 ? { ok: true, message: String(d.stdout ?? '').replace(/\s+$/, '') } : { ok: false, message: `zellij could not read the pane: ${(d.stderr || '').trim()}` };
  }
  if (parsed.step === 'keys') {
    const r = sendKeys({ session, paneId, text: parsed.text, keys: parsed.keys, run });
    return r.ok ? { ok: true, message: `session: sent ${[parsed.text !== undefined ? 'text' : null, ...parsed.keys].filter(Boolean).join(', ')} to ${parsed.pane}` } : r;
  }
  let line;
  try {
    line = parsed.agent
      ? agentLine({ pane: parsed.pane, mode: parsed.mode ?? config.recording?.agentMode ?? 'acceptEdits', extra: parsed.command })
      : commandLine(parsed.command);
  } catch (e) {
    return { ok: false, message: e.message };
  }
  const r = typeLine({ session, paneId, line, run });
  return r.ok ? { ok: true, message: `session: typed into ${parsed.pane}: ${line}` } : r;
}
