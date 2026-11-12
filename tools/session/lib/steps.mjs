// yt session start and attach, with everything that touches the machine passed in as io, so tests run
// them with a fake zellij, window opener and terminal.
// io: { run(cmd, args) -> { status, stdout, stderr, error } (captured), interactive(cmd, args) -> exit status
// (on the caller's terminal), exists(path), writeLayout(path, text), out(line), err(line), node, yt, layoutPath }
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
