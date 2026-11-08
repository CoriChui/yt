import { config } from '../config.js';

export const MAX_MESSAGE = 4096;

export function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Cuts one oversized block at the last newline that fits. Formatters keep every tag on one line. */
function cutBlock(block: string, max: number): string[] {
  const out: string[] = [];
  let rest = block;
  while (rest.length > max) {
    let at = rest.lastIndexOf('\n', max);
    if (at <= 0) at = max;
    out.push(rest.slice(0, at));
    rest = rest.slice(at).replace(/^\n/, '');
  }
  if (rest) out.push(rest);
  return out;
}

/** Packs whole blocks into messages of at most `max` chars, separated by a blank line. */
export function splitMessage(blocks: string[], max = MAX_MESSAGE): string[] {
  const chunks: string[] = [];
  let cur = '';
  for (const b of blocks.flatMap((x) => (x.length > max ? cutBlock(x, max) : [x]))) {
    const next = cur ? `${cur}\n\n${b}` : b;
    if (next.length <= max) cur = next;
    else {
      if (cur) chunks.push(cur);
      cur = b;
    }
  }
  if (cur) chunks.push(cur);
  return chunks;
}

/** Sends one HTML message to the scout's forum topic. Dry-run prints it instead. */
export async function sendTelegram(text: string): Promise<boolean> {
  if (config.dryRun) {
    console.log(`\n--- telegram (dry run) ---\n${text.replace(/<[^>]+>/g, '')}\n--- end ---\n`);
    return true;
  }
  const body: Record<string, unknown> = {
    chat_id: config.tgChatId,
    text,
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
  };
  if (config.tgThreadId) body.message_thread_id = Number(config.tgThreadId);
  try {
    const res = await fetch(`https://api.telegram.org/bot${config.tgToken}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
    if (res.ok) return true;
    const err = (await res.json().catch(() => ({}))) as { description?: string };
    console.error(`[telegram] send failed: HTTP ${res.status} ${err.description ?? ''}`);
    return false;
  } catch (e) {
    console.error(`[telegram] send failed: ${e instanceof Error ? e.name : 'error'}`);
    return false;
  }
}

/** Sends each chunk in order; false if any chunk failed. */
export async function sendAll(chunks: string[]): Promise<boolean> {
  let ok = true;
  for (const c of chunks) ok = (await sendTelegram(c)) && ok;
  return ok;
}
