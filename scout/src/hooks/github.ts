import { config } from '../config.js';
import { fetchJson, saveAll, type Signal } from './types.js';

interface Repo { id: number; full_name: string; html_url: string; stargazers_count: number; description?: string | null }

/** Repos created in the last 14 days with the most stars. */
export async function collectGithub(now = new Date()): Promise<Signal[]> {
  const since = new Date(now.getTime() - 14 * 86400_000).toISOString().slice(0, 10);
  const headers: Record<string, string> = { Accept: 'application/vnd.github+json' };
  if (config.githubToken) headers.Authorization = `Bearer ${config.githubToken}`;
  const data = await fetchJson<{ items?: Repo[] }>(
    `https://api.github.com/search/repositories?q=${encodeURIComponent(`created:>${since}`)}&sort=stars&order=desc&per_page=30`,
    headers,
  );
  if (!data) throw new Error('GitHub: search failed');
  const out = (data.items ?? []).map<Signal>((r) => ({
    id: `github:${r.id}`,
    source: 'github',
    url: r.html_url,
    title: r.description ? `${r.full_name}: ${r.description}`.slice(0, 200) : r.full_name,
    score: r.stargazers_count,
  }));
  return saveAll(out, now);
}
