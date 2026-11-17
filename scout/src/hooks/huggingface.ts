import { getDb } from '../db.js';
import { HF_DEFAULTS, loadSources, type HfConfig, type Sources } from '../config.js';
import { fetchJson, saveAll, type Signal } from './types.js';

const API = 'https://huggingface.co/api';
const DAY = 86400_000;

export { HF_DEFAULTS };

interface Item {
  id: string;
  likes?: number;
  downloads?: number;
  trendingScore?: number;
  lastModified?: string;
  tags?: string[];
  gated?: boolean | string;
  pipeline_tag?: string;
  sdk?: string;
  cardData?: { title?: string; short_description?: string };
  baseModels?: { relation?: string; models?: Array<{ id: string }> };
}

const n = (x: number) => x.toLocaleString('en-US');

function url(kind: 'models' | 'spaces', limit: number): string {
  const fields = ['likes', 'trendingScore', 'lastModified', 'tags'];
  if (kind === 'models') fields.push('downloads', 'pipeline_tag', 'gated', 'baseModels');
  else fields.push('sdk', 'cardData');
  return `${API}/${kind}?sort=trendingScore&limit=${limit}&${fields.map((f) => `expand[]=${f}`).join('&')}`;
}

/** Whether a model is a third-party derivative (finetune, quant, adapter, merge). An org's own derivative of its base stays. */
function spamDerivative(m: Item, cfg: HfConfig): boolean {
  const rel = m.baseModels?.relation;
  if (!rel || !cfg.skipRelations.includes(rel)) return false;
  const author = m.id.split('/')[0].toLowerCase();
  return !(m.baseModels?.models ?? []).some((b) => b.id.split('/')[0].toLowerCase() === author);
}

function keep(it: Item, kind: 'model' | 'space', cfg: HfConfig, now: Date): boolean {
  if ((it.likes ?? 0) < cfg.minLikes) return false;
  if (it.gated) return false;
  if ((it.tags ?? []).some((t) => cfg.skipTags.includes(t.toLowerCase()))) return false;
  const modified = it.lastModified ? new Date(it.lastModified).getTime() : NaN;
  if (!Number.isFinite(modified) || now.getTime() - modified > cfg.windowDays * DAY) return false;
  return kind === 'space' || !spamDerivative(it, cfg);
}

function toSignal(it: Item, kind: 'model' | 'space'): Signal {
  const likes = `${n(it.likes ?? 0)} likes`;
  let title: string;
  if (kind === 'model') {
    const task = it.pipeline_tag ? ` (${it.pipeline_tag})` : '';
    const dl = it.downloads ? `, ${n(it.downloads)} downloads` : '';
    title = `Hugging Face model ${it.id}${task}: trending, ${likes}${dl}`;
  } else {
    const card = [it.cardData?.title, it.cardData?.short_description].filter(Boolean).join(' - ');
    title = `Hugging Face Space ${it.id}${it.sdk ? ` (${it.sdk})` : ''}: ${card ? `${card}, ` : ''}trending, ${likes}`;
  }
  return {
    id: `hf:${kind}:${it.id}`,
    source: 'hf',
    url: kind === 'model' ? `https://huggingface.co/${it.id}` : `https://huggingface.co/spaces/${it.id}`,
    title: title.slice(0, 200),
    score: it.trendingScore ?? 0,
  };
}

/** Repos the release feeds already reported in the last week, as one lowercase text to search. */
function releaseText(now: Date): string {
  const since = new Date(now.getTime() - 7 * DAY).toISOString();
  const rows = getDb()
    .prepare(`SELECT url, title FROM signals WHERE source = 'release' AND last_seen >= ?`)
    .all(since) as Array<{ url: string; title: string }>;
  return rows.map((r) => `${r.url} ${r.title}`).join('\n').toLowerCase();
}

/**
 * Trending Hub models and Spaces from the public API (no token; the anonymous limit is 500 requests per
 * 5 minutes and this makes 2). `trendingScore` is the Hub's own measure of recent likes, so the sort is the
 * weekly window; `windowDays` also drops repos not touched since. Noise is cut by config, and anything a
 * release feed already reported is skipped.
 */
export async function collectHuggingface(sources: Sources = loadSources(), now = new Date()): Promise<Signal[]> {
  const cfg = sources.huggingface ?? HF_DEFAULTS;
  const models = await fetchJson<Item[]>(url('models', cfg.modelLimit));
  const spaces = await fetchJson<Item[]>(url('spaces', cfg.spaceLimit));
  if (!models && !spaces) throw new Error('Hugging Face: both requests failed');
  const reported = releaseText(now);
  const out: Signal[] = [];
  for (const [kind, items] of [['model', models], ['space', spaces]] as const) {
    for (const it of items ?? []) {
      if (!it.id || !keep(it, kind, cfg, now)) continue;
      if (reported.includes(it.id.toLowerCase())) continue;
      out.push(toSignal(it, kind));
    }
  }
  return saveAll(out, now);
}
