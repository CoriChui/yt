// Build a demo cast from a script: typed commands, their output printed line by line, scrolled files, pauses.
// The result is an asciicast v3 object (see cast.mjs). Nothing here touches the disk except reading a scrolled
// file and, through the runner, running a command. The command (demo.mjs) writes the file, the sidecar and checks it.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const DEFAULTS = { cols: 110, rows: 30, prompt: '\x1b[32m$\x1b[0m ', typeSpeed: 0.04, enterPause: 0.3, linePace: 0.05 };
const round = (n) => Math.round(n * 1e6) / 1e6;
const shq = (s) => `'${String(s).replaceAll("'", `'\\''`)}'`;

/** The local calendar date as YYYY-MM-DD. */
export function localDate(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** "<name>-YYYY-MM-DD.cast". */
export function demoFileName(name, date) {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name ?? '')) throw new Error(`demo name "${name}" must be letters, digits, dot, dash or underscore`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? '')) throw new Error(`demo date "${date}" must be YYYY-MM-DD`);
  return `${name}-${date}.cast`;
}

const num = (v, what, { min = 0 } = {}) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min) throw new Error(`${what} must be a number of at least ${min}`);
  return v;
};

const linesOf = (text) => text.replace(/\r?\n$/, '').split(/\r?\n/);

/** Runs a shell command in `cwd` and returns what it printed (both streams). Replaced by a fake in tests. */
export function shellRunner(cmd, cwd) {
  const r = spawnSync('sh', ['-c', cmd], { cwd, encoding: 'utf8', env: { ...process.env, TERM: 'xterm-256color' } });
  if (r.error) throw new Error(`could not run "${cmd}": ${r.error.message}`);
  return (r.stdout ?? '') + (r.stderr ?? '');
}

/**
 * script: { cols, rows, prompt, typeSpeed, enterPause, linePace, steps }
 * steps: { type: "cmd", speed? } types a command and Enter; { run: "cmd", speed?, output?: [lines] } types it,
 * runs it (or prints `output`) line by line at linePace; { scroll: "file", pace?, after?, highlight? } prints a
 * file line by line (highlight uses bat); { print: [lines], pace? }; { pause: seconds }.
 */
export function buildDemo(script, { runCommand = shellRunner, cwd = process.cwd(), now = Math.floor(Date.now() / 1000) } = {}) {
  const s = { ...DEFAULTS, ...script };
  num(s.cols, 'cols', { min: 20 });
  num(s.rows, 'rows', { min: 3 });
  num(s.typeSpeed, 'typeSpeed');
  num(s.enterPause, 'enterPause');
  num(s.linePace, 'linePace');
  if (!Array.isArray(script.steps) || !script.steps.length) throw new Error('the script has no steps');
  const events = [];
  const out = (wait, data) => events.push([round(wait), 'o', data]);
  const typeLine = (cmd, speed) => {
    out(0, s.prompt);
    for (const ch of cmd) out(speed, ch);
    out(s.enterPause, '\r\n');
  };
  const printLines = (lines, pace) => lines.forEach((l) => out(pace, `${l}\r\n`));
  script.steps.forEach((step, i) => {
    const at = `step ${i + 1}`;
    const kind = ['type', 'run', 'scroll', 'print', 'pause'].filter((k) => k in (step ?? {}));
    if (kind.length !== 1) throw new Error(`${at}: needs exactly one of type, run, scroll, print, pause`);
    const speed = 'speed' in step ? num(step.speed, `${at}: speed`) : s.typeSpeed;
    if (kind[0] === 'pause') return out(num(step.pause, `${at}: pause`), '');
    if (kind[0] === 'type') return typeLine(String(step.type), speed);
    if (kind[0] === 'print') return printLines(step.print.map(String), 'pace' in step ? num(step.pace, `${at}: pace`) : s.linePace);
    if (kind[0] === 'run') {
      typeLine(String(step.run), speed);
      const text = Array.isArray(step.output) ? step.output.join('\n') : runCommand(String(step.run), cwd);
      return text.length ? printLines(linesOf(text), s.linePace) : undefined;
    }
    const file = path.resolve(cwd, String(step.scroll));
    if (!fs.existsSync(file)) throw new Error(`${at}: no file ${step.scroll} (looked at ${file})`);
    const pace = 'pace' in step ? num(step.pace, `${at}: pace`) : s.linePace;
    const text = step.highlight
      ? runCommand(`bat --color=always --style=numbers,header --theme=OneHalfDark --paging=never --terminal-width=${s.cols} -- ${shq(file)}`, cwd)
      : fs.readFileSync(file, 'utf8');
    printLines(linesOf(text), pace);
    if ('after' in step) out(num(step.after, `${at}: after`), '');
  });
  return { header: { version: 3, term: { cols: s.cols, rows: s.rows }, timestamp: now }, events };
}
