// Batch mode for bulk frame QA: write the frame requests now, read the answers later. OFF by default (qa.batch.enabled false).
//
// Why: reading every frame of a cut (the text a viewer sees, how a designed scene looks) with an outside reader costs money per
// frame. A batch job is cheaper and the answer can wait. The in-process checks (OCR, the look rules) stay the default.
//
// Three steps, each its own command (yt cut qa-batch write|submit|read):
//   write   cuts the frames and writes <output>/qa/batch/requests.jsonl, one neutral request a line:
//             { id, kind: "look" | "text", beat, at (timeline seconds), frame (file under the batch folder), prompt }
//           It needs no key and sends nothing.
//   submit  hands the requests to the adapter module named in qa.batch.adapter (a file the owner supplies; none ships). The
//           adapter exports submit({ requests, dir, getKey, config }) and fetch({ dir, getKey, config }); fetch writes
//           results.jsonl, one { id, text } a line. getKey() reads the key from the macOS Keychain (service qa.batch.keychain)
//           only when the adapter calls it; this code never prints, logs or writes a key, and never calls it itself.
//   read    joins results.jsonl with the requests: a "look" answer starts with PASS or FAIL and a short reason, a "text" answer is
//           the text read. Writes results.json and returns findings (a FAIL, an answer that is not PASS or FAIL, a missing answer).
// Nothing here runs unless the owner turns it on and runs it.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { fmtTimeline } from './timeline.mjs';

export const batchDir = (config) => path.join(config.paths.output, 'qa', 'batch');

export const LOOK_PROMPT = 'This is one frame of a designed scene in a video. Answer PASS or FAIL as the first word, then one short sentence. FAIL if: text is cut off or touches an edge, content is crowded or overlapping, the picture is mostly empty, or the backdrop differs from a plain dark one. Do not describe the frame otherwise.';
export const TEXT_PROMPT = 'Read all the text in this frame exactly as written, one line per row, top to bottom. Write nothing else.';

/** Is batch mode switched on in this config? */
export const enabled = (config) => config.qa?.batch?.enabled === true;

/** Refuses with the reason, or returns. Used by every step. */
export function requireEnabled(config) {
  if (!enabled(config)) throw new Error('batch QA is off. Set qa.batch.enabled to true in video.json to use it (it sends frames to an outside reader and costs money per frame).');
}

/**
 * The requests for a cut. beats: [{ n, tlStart, len, start (preview seconds), designed }]; frames are taken from the preview at:
 *   look  qa.batch.lookFrames evenly spaced frames of each designed beat
 *   text  one frame every audio.pictureSync.ocrStepSec seconds of each designed beat
 * Returns [{ id, kind, beat, at, tl, prompt, preview (seconds into the preview) }]; the frame files are cut by writeRequests.
 */
export function planRequests(beats, { look = 4, textStep = 0.5, max = 400 } = {}) {
  const out = [];
  for (const b of beats) {
    if (!b.designed || b.len <= 0) continue;
    for (let i = 0; i < look; i++) {
      const f = (i + 0.5) / look;
      out.push({ id: `look-${b.n}-${i + 1}`, kind: 'look', beat: b.n, at: Number((b.tlStart + f * b.len).toFixed(3)), preview: Number((b.start + f * b.len).toFixed(3)), prompt: LOOK_PROMPT });
    }
    for (let t = 0; t < b.len - 0.05; t += textStep) out.push({ id: `text-${b.n}-${Math.round(t * 1000)}`, kind: 'text', beat: b.n, at: Number((b.tlStart + t).toFixed(3)), preview: Number((b.start + t).toFixed(3)), prompt: TEXT_PROMPT });
  }
  if (out.length > max) throw new Error(`${out.length} requests is more than qa.batch.maxFrames (${max}); check fewer beats or raise the limit`);
  return out;
}

/** Cuts the frames and writes requests.jsonl and manifest.json. Returns { dir, file, count }. */
export function writeRequests(plan, { previewFile, dir, width = 960, cutHash = null, now = new Date() }) {
  fs.mkdirSync(path.join(dir, 'frames'), { recursive: true });
  const lines = [];
  for (const r of plan) {
    const frame = path.join('frames', `${r.id}.jpg`);
    const f = path.join(dir, frame);
    if (!fs.existsSync(f)) {
      const x = spawnSync('ffmpeg', ['-v', 'error', '-y', '-ss', String(r.preview), '-i', previewFile, '-frames:v', '1', '-vf', `scale=${width}:-2`, '-q:v', '4', f]);
      if (x.status !== 0) throw new Error(`ffmpeg could not cut the frame at ${r.preview} s of ${previewFile}`);
    }
    lines.push(JSON.stringify({ id: r.id, kind: r.kind, beat: r.beat, at: r.at, frame, prompt: r.prompt }));
  }
  const file = path.join(dir, 'requests.jsonl');
  fs.writeFileSync(file, lines.join('\n') + (lines.length ? '\n' : ''));
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ created: now.toISOString(), count: lines.length, cutHash, previewFile: path.basename(previewFile) }, null, 2) + '\n');
  return { dir, file, count: lines.length };
}

const readLines = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);

/** The key from the macOS Keychain, for an adapter to call. Never printed or stored here. */
export function keychainKey(service) {
  if (!service) throw new Error('qa.batch.keychain names no Keychain service');
  const r = spawnSync('security', ['find-generic-password', '-s', service, '-w'], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`no key in the Keychain under "${service}"`);
  return r.stdout.trim();
}

/** Hands the requests to the owner's adapter. Returns whatever its submit returns (a job id, say). */
export async function submit({ config, dir }) {
  requireEnabled(config);
  const adapter = config.qa.batch.adapter;
  if (!adapter) throw new Error('qa.batch.adapter names no adapter module: none ships with the framework (the owner writes one for the reader they use)');
  const mod = await import(path.resolve(adapter));
  if (typeof mod.submit !== 'function') throw new Error(`${adapter} exports no submit()`);
  const requests = readLines(path.join(dir, 'requests.jsonl'));
  if (!requests.length) throw new Error('no requests yet: run yt cut qa-batch write first');
  return mod.submit({ requests, dir, config, getKey: () => keychainKey(config.qa.batch.keychain) });
}

/** Lets the adapter fetch finished answers into results.jsonl. */
export async function fetchResults({ config, dir }) {
  requireEnabled(config);
  const adapter = config.qa.batch.adapter;
  if (!adapter) throw new Error('qa.batch.adapter names no adapter module');
  const mod = await import(path.resolve(adapter));
  if (typeof mod.fetch !== 'function') throw new Error(`${adapter} exports no fetch()`);
  return mod.fetch({ dir, config, getKey: () => keychainKey(config.qa.batch.keychain) });
}

/** One "look" answer: { ok, reason } from "PASS ..." or "FAIL ...", or null when it is neither. */
export function parseLook(text) {
  const m = /^\s*(PASS|FAIL)\b[\s:.,-]*(.*)$/is.exec(String(text ?? ''));
  return m ? { ok: m[1].toUpperCase() === 'PASS', reason: m[2].trim() } : null;
}

/**
 * Joins answers with requests. Returns { findings: [{ beat, at, where, kind, evidence }], text: Map(beat -> lines), counts }.
 * A FAIL, an answer that is neither PASS nor FAIL, and a request with no answer each give a finding (a missing answer is never a pass).
 */
export function readResults(dir) {
  const requests = readLines(path.join(dir, 'requests.jsonl'));
  const answers = new Map(readLines(path.join(dir, 'results.jsonl')).map((r) => [r.id, String(r.text ?? '')]));
  const findings = [];
  const text = new Map();
  const counts = { asked: requests.length, answered: 0, pass: 0, fail: 0, missing: 0, unclear: 0 };
  for (const r of requests) {
    const where = `beat ${r.beat} at ${fmtTimeline(r.at)}`;
    if (!answers.has(r.id)) {
      counts.missing++;
      findings.push({ beat: r.beat, at: r.at, where, kind: r.kind, evidence: `no answer for ${r.id}` });
      continue;
    }
    counts.answered++;
    const a = answers.get(r.id);
    if (r.kind === 'text') {
      text.set(r.beat, [...(text.get(r.beat) ?? []), { at: r.at, lines: a.split('\n').map((l) => l.trim()).filter(Boolean) }]);
      continue;
    }
    const p = parseLook(a);
    if (!p) {
      counts.unclear++;
      findings.push({ beat: r.beat, at: r.at, where, kind: r.kind, evidence: `the answer is neither PASS nor FAIL: "${a.slice(0, 80)}"` });
    } else if (p.ok) counts.pass++;
    else {
      counts.fail++;
      findings.push({ beat: r.beat, at: r.at, where, kind: r.kind, evidence: `look check failed: ${p.reason || '(no reason given)'}` });
    }
  }
  const result = { counts, findings, text: Object.fromEntries(text) };
  fs.writeFileSync(path.join(dir, 'results.json'), JSON.stringify(result, null, 2) + '\n');
  return { counts, findings, text };
}
