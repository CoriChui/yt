# YouTube learning material

A log of what to learn from (papers, platforms, tools, the recommender, people, books, courses), kept here for later building. Nothing in it is a rule yet. A finding becomes a rule only through the story-principles skill or the config, with the owner's yes.

- `sources.md`: single items the owner or a session logs, newest first.
- `how-to-youtube.md`: 51 videos from top YouTube educators on how to make YouTube, grouped by topic, with dates and views. Raw picks in `data/how-to-youtube.tsv`.
- `transcripts/<video id>.md`: one transcript per video, from YouTube captions, with timestamps. Local only and gitignored, because they are other creators' words. Rebuild them with yt-dlp (`--write-subs --write-auto-subs --sub-langs en-orig,en`, slowly, YouTube answers 429 if rushed).
- `rules/rules.md`: the rules pulled from the 51 transcripts, merged into 150 clusters and ranked by how many creators say each one, each marked against our own rules (new, already ours, or conflicts). The per-group notes with quotes and timestamps are `rules/notes-1.md` to `notes-4.md`, made from the brief in `rules/BRIEF.md`.
- `map.md`: the deep research map (2026-11-17), copied from the research run. The working notes stay in the owner's reports folder.

## Status

- 2026-11-17: deep research done in four parts (algorithm and papers, people, books and courses, platforms and tools). Map in map.md. Its tools section lists candidates for the scout and packaging, none approved.
- 2026-11-17: 51 how-to-YouTube videos collected, all 51 transcribed (about 371,000 words). Not yet read or summarised.
- 2026-11-17: rules extracted from all 51 transcripts (970 rules, 150 clusters: 93 new, 47 already ours, 10 conflicts). Nothing changed in our rules yet; the conflicts are the owner's calls.
