// The scorecard: one row per video, built from the records the tools already keep. A field with no record is null with a
// reason in `why`, never a guess. Pure functions here; yt eval card reads the files and appends the row.

const ts = (v) => (typeof v === 'string' ? Date.parse(v) : NaN)

/** Hours of work from message times. A gap over gapMin minutes is dropped (a break, not work). Unreadable times are skipped. */
export function workingHours(timestamps, gapMin = 30) {
  const t = timestamps.map(ts).filter(Number.isFinite).sort((a, b) => a - b)
  let ms = 0
  for (let i = 1; i < t.length; i++) if (t[i] - t[i - 1] <= gapMin * 60000) ms += t[i] - t[i - 1]
  return Math.round((ms / 3600000) * 100) / 100
}

/** Build runs whose qa step ran (a gate round), up to `lockedAt` when given. rows are timings.jsonl lines. */
export function gateRounds(rows, lockedAt = null) {
  const lock = lockedAt === null ? Infinity : ts(lockedAt)
  return rows.filter((r) => r?.kind === 'build' && Array.isArray(r.steps) && r.steps.some((s) => s?.name === 'qa') && !(ts(r.at) > lock)).length
}

const last = (rows, pick) => {
  const list = rows.filter(pick)
  return list.length ? list[list.length - 1] : null
}

/**
 * sources: { video, channel, now, glitches, timings, rounds, tokens: { weighted }, times, forecast, views48h, history, lockedAt }.
 * A source that is undefined or null means "no record". An empty glitch list is a real 0.
 */
export function cardRow(src) {
  const why = {}
  const miss = (field, reason) => { why[field] = reason; return null }
  const row = { video: src.video, channel: src.channel, at: (src.now ?? new Date()).toISOString() }

  row.glitches = Array.isArray(src.glitches)
    ? { n: src.glitches.length, list: src.glitches.map(({ time, what, rule }) => ({ time, what, ...(rule ? { rule } : {}) })) }
    : miss('glitches', 'no glitches.jsonl in the video folder (nothing was logged with yt eval glitch)')

  const gates = Array.isArray(src.timings) ? gateRounds(src.timings, src.lockedAt ?? null) : 0
  row.gateRounds = gates || miss('gateRounds', Array.isArray(src.timings) ? 'no build in timings.jsonl ran the qa step' : 'no timings.jsonl for this video')

  row.criticRounds = Array.isArray(src.rounds) && src.rounds.length
    ? { n: src.rounds.length, first: src.rounds[0].total ?? null, last: src.rounds[src.rounds.length - 1].total ?? null }
    : miss('criticRounds', 'no critic/rounds.jsonl in the video folder')

  row.tokens = Number.isFinite(src.tokens?.weighted) ? src.tokens.weighted : miss('tokens', 'no session transcripts found for this video folder')
  row.hours = Array.isArray(src.times) && src.times.length > 1 ? workingHours(src.times) : miss('hours', 'fewer than two session message times for this video folder')

  row.forecast = src.forecast ?? miss('forecast', 'no forecast row for this video\'s pitch id in forecasts.jsonl')
  row.views48h = Number.isFinite(src.views48h) ? src.views48h : miss('views48h', 'no 48h reading for this video in the measure ledger yet')

  const history = Array.isArray(src.history) ? src.history : []
  const p = last(history, (r) => r?.type === 'pipeline')
  const a = last(history, (r) => r?.type === 'agents')
  row.eval = {
    pipeline: p ? { at: p.at, name: p.name, exit: p.exit } : miss('eval.pipeline', 'no pipeline run in the eval history'),
    agentsRun: a ? a.run : miss('eval.agentsRun', 'no scored agent run in the eval history'),
  }
  row.why = why
  return row
}

const show = (v) => (v === null || v === undefined ? 'n/a' : v)

/** One line per video: the glitches that reached the owner come first. */
export function formatCards(rows) {
  if (!rows.length) return 'no scorecard rows yet'
  return rows.map((r) => [
    r.video,
    `glitches ${show(r.glitches?.n)}`,
    `gate rounds ${show(r.gateRounds)}`,
    `critic ${r.criticRounds ? `${r.criticRounds.n} rounds ${show(r.criticRounds.first)} to ${show(r.criticRounds.last)}` : 'n/a'}`,
    `tokens ${show(r.tokens)}`,
    `hours ${show(r.hours)}`,
    `48h views ${show(r.views48h)}`,
  ].join('  ')).join('\n')
}
