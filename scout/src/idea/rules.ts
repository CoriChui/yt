import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { SCOUT_ROOT, activeChannel } from '../channel.js';
import type { IdeaInput } from './types.js';

/**
 * The Idea rules in skills/story-principles/creator-rules.md, read from the file so the checks follow it. A check runs
 * only when its rule id is still in the Idea section; the rule text is never copied into code.
 */

export const FOUNDATION_ROOT = join(SCOUT_ROOT, '..');
export const RULES_FILE = join(FOUNDATION_ROOT, 'skills', 'story-principles', 'creator-rules.md');
export const DEFAULTS_FILE = join(FOUNDATION_ROOT, 'config', 'defaults.json');

export interface Rule {
  /** R35 */
  id: string;
  line: string;
}
export interface RuleSection {
  name: string;
  /** the section's lines as written, without the heading */
  text: string;
  rules: Rule[];
}
export interface RuleWarning {
  rule: string;
  message: string;
}

/** One `## <name>` section of the rules file. Throws when the file or the section is missing: a gate must not pass on nothing. */
export function ruleSection(name: string, file = RULES_FILE): RuleSection {
  if (!existsSync(file)) throw new Error(`${file} is missing: the ${name} rules cannot be loaded`);
  const part = readFileSync(file, 'utf8').split(/^## /m).slice(1).find((p) => p.split('\n')[0].trim() === name);
  if (!part) throw new Error(`${file} has no "${name}" section`);
  const lines = part.split('\n').slice(1);
  const rules = lines.flatMap((line) => {
    const m = line.match(/^- ([A-Z]{1,2}\d+) \(/);
    return m ? [{ id: m[1], line }] : [];
  });
  return { name, text: lines.join('\n').trim(), rules };
}

const BANK_DIR = join(FOUNDATION_ROOT, 'rules', 'bank');
const ALIASES_FILE = join(FOUNDATION_ROOT, 'rules', 'aliases.json');
interface BankEntry { id: string; alias?: string; mergedInto?: string }

/** The rules bank as far as ids go: the aliases and each principle's alias and merge target. Empty when the bank is missing. */
function bankIds(): { aliases: Record<string, string>; byId: Map<string, BankEntry> } {
  const byId = new Map<string, BankEntry>();
  let aliases: Record<string, string> = {};
  try {
    aliases = JSON.parse(readFileSync(ALIASES_FILE, 'utf8'));
    for (const f of readdirSync(BANK_DIR).filter((x) => x.endsWith('.json'))) {
      for (const p of JSON.parse(readFileSync(join(BANK_DIR, f), 'utf8')) as BankEntry[]) byId.set(p.id, p);
    }
  } catch {
    // no bank: only the ids written in the section count
  }
  return { aliases, byId };
}

/** The ids a rule id stands for: itself, plus the new id and alias of the principle it resolves to (aliases, then mergedInto). */
function sameRule(id: string, bank = bankIds()): string[] {
  const out = [id];
  let cur: string | undefined = bank.aliases[id] ?? id;
  const seen = new Set<string>();
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const p = bank.byId.get(cur);
    if (!p) break;
    if (!p.mergedInto) {
      out.push(p.id, ...(p.alias ? [p.alias] : []));
      break;
    }
    cur = p.mergedInto;
  }
  return out;
}

/** Why a list of cited rule ids is refused, or null. Every id must be in the section; the list may not be empty. */
export function citeProblem(cited: unknown, section: RuleSection): string | null {
  const ids = section.rules.map((r) => r.id);
  const bank = bankIds();
  if (!Array.isArray(cited) || cited.length === 0) return `rulesApplied must list the ${section.name} rule ids you applied (${ids.join(', ')}): read the ${section.name} section of creator-rules.md, in judge-brief.md`;
  const bad = cited.find((c) => typeof c !== 'string' || !sameRule(c.trim(), bank).some((x) => ids.includes(x)));
  if (bad !== undefined) return `rulesApplied cites "${String(bad)}", which is not a rule in the ${section.name} section (${ids.join(', ')})`;
  return null;
}

/** The hook family table in config/defaults.json: the families, and the AI-headline lift. Empty when the file has none. */
export interface HookTable {
  provisional?: boolean;
  source?: string;
  families: Record<string, { lift: number; n: number; signals?: Record<string, string>; note?: string }>;
  aiHeadline?: { lift: number; n: number; pattern: string };
}
export function hookTable(file = DEFAULTS_FILE): HookTable {
  try {
    const h = JSON.parse(readFileSync(file, 'utf8')).hook;
    return { ...h, families: h?.families ?? {} };
  } catch {
    return { families: {} };
  }
}

const NUMBERS = 'two|three|four|five|six|seven|eight|nine|ten|\\d+';
const FILLER = `can|could|will|would|does|do|did|is|are|should|how|why|what|when|the|an?|${NUMBERS}`;
/** A title with AI as its subject: "AI builds", "Can AI predict", "Three AIs build", "An AI agent ...". */
const AI_OPENING = new RegExp(`^\\W*(?:(?:${FILLER})\\s+)*(?:ais?|a\\.i\\.|artificial intelligence)(?![\\p{L}\\p{N}])`, 'iu');

/** True when the title opens with AI as the headline: this pattern, or the one the hook table already holds. */
export function opensWithAi(title: string, table: HookTable = hookTable()): boolean {
  if (AI_OPENING.test(title)) return true;
  try {
    return table.aiHeadline?.pattern ? new RegExp(table.aiHeadline.pattern, 'i').test(title) : false;
  } catch {
    return false;
  }
}

/** Every title the pitch carries: the idea's, the rough package's and the pitch's own packaging title. */
export function pitchTitles(idea: IdeaInput): { field: string; title: string }[] {
  const pk = (idea.pitch?.packaging ?? {}) as { title?: unknown };
  const all: [string, unknown][] = [['title', idea.title], ['package.title', idea.package?.title], ['pitch.packaging.title', pk.title]];
  return all.flatMap(([field, t]) => (typeof t === 'string' && t.trim() ? [{ field, title: t }] : []));
}

const words = (s: unknown) => (typeof s === 'string' ? s.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length : 0);
const sentences = (s: string) => s.split(/(?<=[.!?])\s+/).filter((x) => x.trim()).length;

/** The sentence under "## Lane" in the channel profile, or null. */
export function laneSentence(profile: string): string | null {
  const m = profile.match(/^## Lane\s*\n+([^\n]+)/m);
  return m ? m[1].trim() : null;
}

export interface AiHeadlineException { why: string; date: string }

/**
 * The owner's R35 exception, from one of two places. First the video's own video.json (the folder the yt wrapper passes
 * as YT_VIDEO_ROOT): packaging.allowAiHeadline with the owner's words and a date. Then the channel's config.json: an
 * empty hook.aiHeadline with a dated why in hook.why.aiHeadline (the same switch that turns the check off in the hook
 * score and the packaging check). Null when neither is there, or the owner's words or the date are missing.
 */
export function aiHeadlineException(env: Record<string, string | undefined> = process.env, configDir?: string): AiHeadlineException | null {
  return videoAiException(env) ?? channelAiException(configDir);
}

function videoAiException(env: Record<string, string | undefined>): AiHeadlineException | null {
  const root = env.YT_VIDEO_ROOT?.trim();
  if (!root) return null;
  try {
    const a = JSON.parse(readFileSync(join(root, 'video.json'), 'utf8'))?.packaging?.allowAiHeadline;
    const why = typeof a?.why === 'string' ? a.why.trim() : '';
    const date = typeof a?.date === 'string' ? a.date.trim() : '';
    return why && date ? { why, date } : null;
  } catch {
    return null;
  }
}

function channelAiException(configDir?: string): AiHeadlineException | null {
  try {
    const hook = JSON.parse(readFileSync(join(configDir ?? activeChannel().configDir, '..', 'config.json'), 'utf8'))?.hook;
    const a = hook?.aiHeadline;
    if (!a || typeof a !== 'object' || Array.isArray(a) || Object.keys(a).length > 0) return null;
    const why = typeof hook?.why?.aiHeadline === 'string' ? hook.why.aiHeadline.trim() : '';
    const date = why.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0] ?? '';
    return why && date ? { why, date } : null;
  } catch {
    return null;
  }
}

type Ctx = { idea: IdeaInput; table: HookTable; profile: string | null; aiException: AiHeadlineException | null };
/** One check per rule the code can decide. Each returns what is missing, in plain words. */
const CHECKS: Record<string, (c: Ctx) => string[]> = {
  R1: ({ idea }) => {
    const p = idea.package;
    const out: string[] = [];
    if (!p?.title?.trim()) out.push('no rough title');
    else if (/\n/.test(p.title.trim())) out.push('the rough title is not one line');
    if (!p?.thumbnail?.trim()) out.push('no thumbnail sketch');
    if (!p?.promise?.trim()) out.push('no promise, so no visible result to check');
    return out;
  },
  R4: ({ idea }) => {
    const p = idea.package;
    const out: string[] = [];
    if (words(p?.outlierWhy) < 3) out.push('outlierWhy does not say why the outlier worked');
    if (words(p?.twist) < 3) out.push('twist does not say what we do differently');
    if (p?.outlierWhy && p?.twist && p.outlierWhy.trim().toLowerCase() === p.twist.trim().toLowerCase()) out.push('outlierWhy and twist are the same text');
    return out;
  },
  R35: ({ idea, table, aiException }) => aiException ? [] : pitchTitles(idea).filter((t) => opensWithAi(t.title, table)).map((t) => `${t.field} "${t.title}" opens with AI as the headline`),
  R41: ({ profile }) => {
    if (profile === null) return ['the channel has no profile.md, so no lane sentence'];
    const lane = laneSentence(profile);
    if (!lane) return ['the channel profile has no "## Lane" sentence'];
    return sentences(lane) === 1 ? [] : ['the lane is not one sentence'];
  },
};
/** The rule ids the code decides. */
export const CHECKED_RULES = Object.keys(CHECKS);

/** The channel's profile.md, or null when it has none. */
export function channelProfile(): string | null {
  const file = join(activeChannel().configDir, '..', 'profile.md');
  return existsSync(file) ? readFileSync(file, 'utf8') : null;
}

/** The Idea rules this pitch misses, one warning per miss. A check whose rule left the file is skipped. */
export function pitchWarnings(idea: IdeaInput, o: { profile?: string | null; file?: string; table?: HookTable; aiException?: AiHeadlineException | null } = {}): RuleWarning[] {
  const ids = new Set(ruleSection('Idea', o.file).rules.map((r) => r.id));
  const ctx: Ctx = { idea, table: o.table ?? hookTable(), profile: o.profile !== undefined ? o.profile : channelProfile(), aiException: o.aiException !== undefined ? o.aiException : aiHeadlineException() };
  const bank = bankIds();
  return CHECKED_RULES.filter((id) => sameRule(id, bank).some((x) => ids.has(x))).flatMap((id) => CHECKS[id](ctx).map((message) => ({ rule: id, message })));
}

/** True when the video this command runs for has its hook picked (hook/pick.json). The yt wrapper passes the folder as YT_VIDEO_ROOT. */
export function hookPicked(env: Record<string, string | undefined> = process.env): boolean {
  const root = env.YT_VIDEO_ROOT?.trim();
  return !!root && existsSync(join(root, 'hook', 'pick.json'));
}

export const HOOK_UNTESTED = 'hook untested: no hook/pick.json for this video yet, so every title here is a placeholder until /yt:hook picks a hook';
