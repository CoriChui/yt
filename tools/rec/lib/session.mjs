// What the recording session looks like right now, from `zellij action dump-layout` and `ps`.

/** { hideFloating, floating: number of floating panes, floatingNames: named floating panes, panes: { name: command } } */
export function parseLayout(kdl) {
  const hideFloating = /hide_floating_panes=true/.test(kdl);
  const panes = {};
  for (const m of kdl.matchAll(/pane command="([^"]+)" name="([^"]+)"/g)) panes[m[2]] = m[1];
  const body = floatingBody(kdl);
  // only panes directly inside floating_panes count, not blocks nested in them
  const top = body === null ? [] : topLevelLines(body);
  const floating = top.filter((l) => /^\s*pane\b/.test(l)).length;
  const floatingNames = top.map((l) => l.match(/^\s*pane\b[^\n]*\bname="([^"]+)"/)?.[1]).filter(Boolean);
  return { hideFloating, floating, floatingNames, panes };
}

/** The text inside `floating_panes { ... }`, found by matching braces (any indent), or null. */
function floatingBody(kdl) {
  const m = /floating_panes\s*\{/.exec(kdl);
  if (!m) return null;
  const open = m.index + m[0].length;
  let depth = 1;
  let quoted = false;
  for (let i = open; i < kdl.length; i++) {
    const c = kdl[i];
    if (quoted) {
      if (c === '\\') i++;
      else if (c === '"') quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return kdl.slice(open, i);
  }
  return null;
}

/** The lines of a block body that are at its own level (depth 0 when the line starts). */
function topLevelLines(body) {
  const out = [];
  let depth = 0;
  for (const line of body.split('\n')) {
    if (depth === 0) out.push(line);
    const bare = line.replace(/"(?:[^"\\]|\\.)*"/g, '');
    depth += (bare.match(/\{/g) ?? []).length - (bare.match(/\}/g) ?? []).length;
  }
  return out;
}

/** `zellij action list-panes` -> { title: pane id } */
export function paneIds(text) {
  const ids = {};
  for (const line of text.split('\n').slice(1)) {
    const m = line.match(/^(\S+)\s+(\S+)\s+(.*\S)\s*$/);
    if (m) ids[m[3]] = m[1];
  }
  return ids;
}

/** Floating panes are on screen when there are some and they aren't hidden. */
export function floatingVisible(layout) {
  return layout.floating > 0 && !layout.hideFloating;
}

/**
 * How many floating panes on screen preflight should complain about. allow: that many panes are
 * fine (a tool started from one). ignorePrefix: named panes starting with it never count (a tool's
 * own panes). Unnamed panes can't be ignored by name, only allowed by count.
 */
export function extraFloating(layout, { allow = 0, ignorePrefix = null } = {}) {
  if (!floatingVisible(layout)) return 0;
  const ignored = ignorePrefix ? layout.floatingNames.filter((n) => n.startsWith(ignorePrefix)).length : 0;
  return Math.max(0, layout.floating - ignored - allow);
}

/** rec preflight [--allow-floating <n>] [--ignore-floating <name prefix>] -> options for extraFloating. */
export function preflightOptions(args) {
  const o = { allow: 0, ignorePrefix: null };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--allow-floating') {
      const n = Number(args[++i]);
      if (!Number.isInteger(n) || n < 0) throw new Error('--allow-floating takes a number of panes');
      o.allow = n;
    } else if (args[i] === '--ignore-floating') {
      const p = args[++i];
      if (!p || p.startsWith('--')) throw new Error('--ignore-floating takes a name prefix');
      o.ignorePrefix = p;
    } else throw new Error(`unknown option ${args[i]}`);
  }
  return o;
}

/**
 * ps -A -o pid=,ppid=,%cpu=,comm= -> heavy processes (over `limit` % CPU) that aren't part of the
 * recording itself: not the process names in `ignore` (OBS, the window server, ...), and not anything
 * started inside the Zellij session (the agents' own work is fine).
 */
export function heavyOutsiders(psText, { limit = 150, keepRoots = [], ignore = ['OBS', 'WindowServer', 'kernel_task'] } = {}) {
  const procs = psText.split('\n').filter((l) => l.trim()).map((l) => {
    const [pid, ppid, cpu, ...comm] = l.trim().split(/\s+/);
    return { pid: +pid, ppid: +ppid, cpu: +cpu, comm: comm.join(' ') };
  });
  const children = new Map();
  for (const p of procs) children.set(p.ppid, [...(children.get(p.ppid) ?? []), p.pid]);
  const inside = new Set();
  const walk = (pid) => {
    if (inside.has(pid)) return;
    inside.add(pid);
    for (const c of children.get(pid) ?? []) walk(c);
  };
  for (const r of keepRoots) walk(r);
  const ignored = (comm) => ignore.includes(comm.split('/').pop());
  return procs.filter((p) => p.cpu > limit && !inside.has(p.pid) && !ignored(p.comm));
}
