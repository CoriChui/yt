// The outliers.md report, built from ranked rows. Pure: the date comes in.

export const fmtViews = n => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n))
export const fmtDur = s => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`
const cell = s => String(s ?? '').replace(/\|/g, '/').replace(/\n/g, ' ')
const date = d => (d ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : '')

// meta: { date, cfg, searches, hits, channels, fixture, sheet }
export function renderMarkdown(ranked, meta) {
  const { cfg } = meta
  const about = meta.fixture
    ? `Read from the fixture ${meta.fixture}, not a live search.`
    : `Score = views / the channel's median views over ${cfg.channelSample} recent long-form uploads, skipping the newest ${cfg.skipNewest} (still collecting views); channels over ${fmtViews(cfg.maxFollowers)} subscribers left out. ${meta.searches} searches, ${meta.hits} results, ${meta.channels} channels. Filters: at least ${cfg.minViews} views, at least ${fmtDur(cfg.minDurationSec)} long. Older videos have had longer to collect views: read the date with the score.`
  return [
    `# Outlier videos (${meta.date})`,
    '',
    about,
    '',
    ...(meta.sheet ? ['Thumbnails: `sheet.png` (rank and score on each), files in `thumbs/`.', ''] : []),
    '| # | Score | Views | Channel median | Subs | Date | Length | Title | Channel | Found by |',
    '|---|---|---|---|---|---|---|---|---|---|',
    ...ranked.map(h => `| ${h.rank} | ${Number(h.score).toFixed(1)}x | ${fmtViews(h.view_count)} | ${fmtViews(h.channelMedian)} | ${h.followers ? fmtViews(h.followers) : ''} | ${date(h.upload_date)} | ${fmtDur(h.duration)} | [${cell(h.title)}](https://www.youtube.com/watch?v=${h.id}) | ${cell(h.channel)} | ${cell((h.queries ?? []).join('; '))} |`),
  ].join('\n') + '\n'
}
