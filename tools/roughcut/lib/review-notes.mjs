// Review notes: a timeline time plus a line of text, saved to <output>/review-notes.json and read back as one numbered batch.
// The phone page (tools/roughcut/review.mjs) writes them; the options page copies the same batch text; the editor reads them
// with `yt cut review --notes`. A time is always a timeline time (the owner's times), never a source or preview time.
import fs from 'node:fs';
import path from 'node:path';

import { fmtTimeline, parseTime } from './timeline.mjs';

export const MAX_TEXT = 2000;
export const MAX_NOTES = 500;

export const notesFile = (config) => path.join(config.paths.output, 'review-notes.json');

/** The saved notes, oldest first, numbered from 1. A missing or unreadable file is no notes. */
export function readNotes(file) {
  try {
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    return (Array.isArray(j.notes) ? j.notes : []).map((n, i) => ({ ...n, n: i + 1 }));
  } catch {
    return [];
  }
}

/**
 * Checks one note from a page: { at: seconds or "m:ss.s", text, beat? }. Returns { at, text, beat } or throws with a reason the page can show.
 * total: the timeline length, so a time past the end is refused.
 */
export function checkNote(input, { total = Infinity } = {}) {
  const text = String(input?.text ?? '').replace(/\s+/g, ' ').trim();
  if (!text) throw new Error('the note is empty');
  if (text.length > MAX_TEXT) throw new Error(`the note is longer than ${MAX_TEXT} characters`);
  const at = parseTime(input?.at, 'time');
  if (!(at <= total + 1)) throw new Error(`time ${fmtTimeline(at)} is after the end of the cut (${fmtTimeline(total)})`);
  const beat = Number.isInteger(input?.beat) && input.beat > 0 ? input.beat : null;
  return { at: Number(at.toFixed(3)), text, beat };
}

/** Appends a note and writes the file in one step (write beside, then rename). Returns the notes. */
export function addNote(file, input, { total = Infinity, now = new Date() } = {}) {
  const note = checkNote(input, { total });
  const notes = readNotes(file);
  if (notes.length >= MAX_NOTES) throw new Error(`there are already ${MAX_NOTES} notes: read them with yt cut review --notes --clear first`);
  notes.push({ n: notes.length + 1, ...note, savedAt: now.toISOString() });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.part`, JSON.stringify({ notes: notes.map(({ n, ...rest }) => rest) }, null, 2) + '\n');
  fs.renameSync(`${file}.part`, file);
  return notes;
}

/** One numbered batch as plain text: "1. 0:12.4 (beat 3) the text". The order is the order they were taken. */
export function batchText(notes) {
  return notes.map((n, i) => `${i + 1}. ${fmtTimeline(n.at)}${n.beat ? ` (beat ${n.beat})` : ''} ${n.text}`).join('\n');
}

/** Moves the notes aside (never deletes them) so the next round starts empty. Returns the new file, or null when there were none. */
export function archiveNotes(file, { now = new Date() } = {}) {
  if (!fs.existsSync(file)) return null;
  const to = file.replace(/\.json$/, `-${now.toISOString().replace(/[:.]/g, '-')}.json`);
  fs.renameSync(file, to);
  return to;
}
