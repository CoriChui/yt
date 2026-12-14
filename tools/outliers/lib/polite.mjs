// Keeping yt-dlp polite: a pause between requests, a cap on calls side by side, a stop after a run of refusals, and an
// optional browser login for the bot check. Settings come from config "ytdlp" (defaults in config/defaults.json).
// cookiesFromBrowser is a browser name (chrome, firefox, "chrome:Profile 2"), never a cookie value. Use a throwaway
// Google account in that browser, never the channel's own: a flagged account is lost.

/** The yt-dlp settings with safe values: sleep >= 0, cap >= 1, cookies a plain browser spec or null. */
export function politeSettings(raw) {
  const r = raw && typeof raw === 'object' ? raw : {}
  const sleep = Number(r.sleepRequests)
  const cap = Math.floor(Number(r.maxParallel))
  const cookies = typeof r.cookiesFromBrowser === 'string' ? r.cookiesFromBrowser.trim() : ''
  if (cookies.startsWith('-')) throw new Error(`ytdlp.cookiesFromBrowser "${cookies}" must be a browser name such as chrome or firefox`)
  return { sleepRequests: Number.isFinite(sleep) && sleep >= 0 ? sleep : 1, maxParallel: cap >= 1 ? cap : 3, cookiesFromBrowser: cookies || null }
}

/** Extra yt-dlp options. perVideo calls (one page a video) also get the pause between requests. */
export function politeArgs(p, { perVideo = false } = {}) {
  const out = []
  if (p.cookiesFromBrowser) out.push('--cookies-from-browser', p.cookiesFromBrowser)
  if (perVideo && p.sleepRequests > 0) out.push('--sleep-requests', String(p.sleepRequests))
  return out
}

/**
 * Runs fn over items, at most `cap` at a time, in order. stop() is asked before each item starts: once it says true
 * the rest are not started (their results stay undefined). Returns the results by index.
 */
export async function mapLimit(items, cap, fn, { stop = () => false } = {}) {
  const results = new Array(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length && !stop()) {
      const i = next++
      results[i] = await fn(items[i], i)
    }
  }
  await Promise.all(Array.from({ length: Math.min(Math.max(1, cap), items.length) }, worker))
  return results
}
