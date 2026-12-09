# Check search demand for a keyword

`yt demand "<keyword>" ["<keyword>" ...]` says how much people search a keyword on YouTube. No free source gives search counts, so it reads two relative signals and gives a plain label. Code: `tools/demand/`.

```
yt demand "ai agents" "cursor editor" "vibe coding"
yt demand "cursor editor" --json
```

Options: `--json` for the full result, `--geo US` to limit Trends to one country (default worldwide), `--no-trends` for autocomplete only, `--refresh` to skip the cache.

## The two signals

Autocomplete (`tools/demand/lib/autocomplete.mjs`) is the same endpoint the scout uses for `just suggest`. The tool asks for prefixes of the keyword (3, 5, 8, 12, 16 and 24 characters, where shorter than the keyword) and then for the whole keyword. It reports the shortest prefix whose list holds the keyword and its rank there. The sooner YouTube offers it, the more people type it. The list for the whole keyword is the long tail: searches that start with it, good for title and idea angles.

Trends (`tools/demand/lib/trends.mjs`) is Google Trends for YouTube search over the last 12 months, weekly, 0 to 100. It reports the last 8 weeks against the 8 before: rising (up 25% or more), falling (down 20% or more) or flat. Up to 5 keywords go in one request and share one scale, so a keyword at 5 next to one at 80 really is small. A single keyword is scaled to its own peak, so only its direction means anything. With more than 5 keywords the tool sends groups of 5, and each group has its own scale.

Trends has no official API. The tool opens the Trends explore page to get the session cookie (Google answers that page with a 429 but still sets the cookie), then calls the explore and data endpoints. It worked on 2026-12-09. If Google changes the flow or blocks the request, the run goes on with autocomplete only and prints a `note: Trends not used` line with the reason.

## The label

Fixed rules, in `tools/demand/lib/label.mjs`:

- The label starts from autocomplete. Strong (the keyword shows from 4 characters or less, or from a prefix at most 35% of its length) is high. Medium (up to 70%) is medium. Weak (only from a longer prefix, or only as the start of longer searches) is low. Nothing is none.
- With several keywords, one under 10% of the strongest keyword's Trends mean steps down a level (high to medium, medium to low).
- No autocomplete but a Trends mean of 2 or more is low.
- Trends direction is shown next to the label and never changes it.

These are relative signals, not search counts. Read the label as "how this keyword ranks against others you check", and compare keywords in the same run.

## Pacing, cache, limits

Calls are spaced about 1 second apart. Answers are cached for a day in `~/.local/share/yt/demand` (`YT_DEMAND_CACHE` changes the folder), so a repeat run makes no calls. On a 429 the tool stops with a message saying to wait a few minutes (exit code 3 when autocomplete is limited; a Trends 429 only drops Trends). Cached answers stay, so a later run picks up where it stopped.

To judge whether a keyword is worth a video, use this together with the outlier data in [find-an-idea.md](find-an-idea.md) and [find-outlier-videos.md](find-outlier-videos.md).
