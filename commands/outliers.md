---
name: outliers
description: Run the outlier finder on one or more searches, import the results and show the top videos by outlier score.
argument-hint: "<search>" ["<search>" ...]
disable-model-invocation: true
---

# Find outliers for a search

Searches: $ARGUMENTS

1. If no search was given, ask for one. Quote each search as its own argument.
2. Run `yt scout find-outliers "<search>" "<search>" ...` with all of them in one call. It takes 1 to 3 minutes a search (results are cached for 7 days) and uses no YouTube quota.
3. Show the top 10 per search by score. Read the database without writing to it (the scout's database is in WAL mode, so a plain `-readonly` open can fail):

   ```sh
   sqlite3 -cmd 'PRAGMA query_only=ON' -header -column "$(yt root)/scout/data/scout.db" \
     "select id, title, channel, views, round(score, 1) as score, upload_date
      from packaging_outliers
      where exists (select 1 from json_each(queries) where lower(trim(value)) = lower(trim('<search>')))
      order by score desc limit 10"
   ```

   Double any single quote inside the search.
4. Report per search: the rows as a short list (title, channel, score as "N.Nx its channel's usual", views), then one line on what the top titles and thumbnails have in common. A pitch cites these as `o:<id>`.
