# See which title and thumbnail changes paid off

`yt scout wins` lists the title and thumbnail changes the scout saw on tracked videos, with views per hour before and after each one and a win, loss, flat or too-small verdict. `yt scout pack` carries the wins and losses in its "Packaging changes" section.

Use it when you work on packaging: look at what won, and at what the old title or thumbnail was. How it works, the thresholds and the limits are in `scout/docs/how-to/packaging-wins.md`. Code: `scout/src/yt/packaging.ts` (what is stored) and `scout/src/session/wins.ts` (the report).

It needs the collector to have run for a few weeks first. Until then most rows say "too small to judge". That is the report being honest, not broken.
