import { esc, splitMessage } from './telegram.js';
import type { Pitch } from '../pitch/types.js';

const MAX_EVIDENCE = 5;
const n = (x: number) => x.toLocaleString('en-US');
const clip = (s: string, len: number) => (s.length > len ? `${s.slice(0, len - 1)}…` : s);

/** One pitch as Telegram HTML. Every tag opens and closes on the same line. */
export function formatPitch(p: Pitch): string {
  const lines: string[] = [];
  lines.push(`<b>${esc(p.title)}</b>${p.risingAgain ? ' · <i>rising again</i>' : ''}`);
  lines.push(esc(p.build));
  lines.push(`<i>Why now:</i> ${esc(p.whyNow)}`);
  if (p.scores) {
    const s = p.scores;
    lines.push(`entertaining ${s.entertaining} · useful ${s.useful} · trendy ${s.trendy} (rank ${p.rank ?? '?'})`);
  }
  lines.push(`effort ~${p.effortDays || '?'} days · trend lasts ~${p.trendLifeDays || '?'} days`);
  if (p.alreadyMade?.found && p.alreadyMade.url) {
    lines.push(`Already made: <a href="${esc(p.alreadyMade.url)}">${esc(p.alreadyMade.channel ?? 'video')}</a> (${n(p.alreadyMade.views ?? 0)} views)`);
  }
  if (p.risk) lines.push(`<i>Risk:</i> ${esc(p.risk)}`);
  if (p.short) lines.push(`<i>Short:</i> ${esc(p.short)}`);
  if (p.promote?.length) lines.push(`<i>Post to:</i> ${esc(p.promote.join(', '))}`);
  for (const e of p.evidence.slice(0, MAX_EVIDENCE)) {
    const extra = e.ratio ? ` · ${e.ratio}x usual views` : e.multiple ? ` · ${e.multiple}x usual` : e.tier === 'top' ? ' · major lab' : '';
    lines.push(`• <a href="${esc(e.url)}">${esc(clip(e.label, 120))}</a>${extra}`);
  }
  return lines.join('\n');
}

export function formatDigest(pitches: Pitch[], health: string): string[] {
  const blocks = ['<b>Video ideas today</b>'];
  if (!pitches.length) blocks.push('Nothing strong today.');
  for (const p of pitches) blocks.push(formatPitch(p));
  blocks.push(`<i>${esc(health)}</i>`);
  return splitMessage(blocks);
}

export type Direction = 'rising' | 'flat' | 'fading';
const ARROW: Record<Direction, string> = { rising: '↑ rising', flat: '→ flat', fading: '↓ fading' };

export function formatWeekly(
  items: Array<{ pitch: Pitch; direction: Direction }>,
  channels: Array<{ title: string; channelId: string; bestRatio: number }>,
): string[] {
  const blocks = ['<b>Weekly shortlist: what to film next</b>'];
  if (!items.length) blocks.push('No pitches went out this week.');
  for (const { pitch, direction } of items) blocks.push(`<i>${ARROW[direction]}</i>\n${formatPitch(pitch)}`);
  if (channels.length) {
    blocks.push(
      ['<b>Channels worth adding</b>', ...channels.map((c) =>
        `• <a href="https://www.youtube.com/channel/${esc(c.channelId)}">${esc(c.title || c.channelId)}</a> · ${c.bestRatio.toFixed(1)}x outlier`)].join('\n'),
    );
  }
  return splitMessage(blocks);
}

export function formatAlert(p: Pitch): string[] {
  return splitMessage(['<b>Breakout: this one won\'t wait a week</b>', formatPitch(p)]);
}

export function formatHealth(text: string): string[] {
  return splitMessage([`<b>Scout health</b>\n${esc(text)}`]);
}
