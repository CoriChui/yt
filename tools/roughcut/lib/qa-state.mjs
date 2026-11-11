// What a QA run remembers between runs, and per-rule severity.
//   rulesKey       a fingerprint of the QA code and the settings it reads. The state file keeps it, so a --changed run
//                  knows when the rules changed since the flags it would carry over were made, and checks every beat again.
//   applySeverity  qa.severity in config: { "<rule>": "error" | "warn" | "info" }. New rules start as warnings; a video
//                  that trusts one promotes it here. Privacy and waiver flags are never moved.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const roughcut = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const LEVELS = new Set(['error', 'warn', 'info']);
const FIXED = (rule) => rule === 'privacy' || rule.startsWith('privacy-') || rule === 'waiver';

/** The source files whose code decides what a QA flag says. */
function ruleFiles() {
  const lib = path.join(roughcut, 'lib');
  const extra = ['still.mjs', 'leak-words.mjs', 'ocr.mjs', 'ffpool.mjs', 'shot-beats.mjs', 'focus.mjs'];
  return [path.join(roughcut, 'qa.mjs'), ...fs.readdirSync(lib).filter((f) => /^qa-.*\.mjs$/.test(f) || extra.includes(f)).sort().map((f) => path.join(lib, f))];
}

export function rulesKey(config) {
  const h = crypto.createHash('sha1');
  for (const f of ruleFiles()) h.update(path.basename(f)).update(fs.readFileSync(f));
  h.update(JSON.stringify({ qa: config.qa, loudness: config.loudness, privacy: config.privacy, bannedWords: config.story?.bannedWords ?? [], motion: config.look?.motion ?? null }));
  return h.digest('hex');
}

export function applySeverity(flags, overrides) {
  if (!overrides || typeof overrides !== 'object') return flags;
  return flags.map((f) => (LEVELS.has(overrides[f.rule]) && !FIXED(f.rule) ? { ...f, severity: overrides[f.rule] } : f));
}
