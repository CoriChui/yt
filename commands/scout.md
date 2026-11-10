---
name: scout
description: Run the idea scout, write pitches from its evidence pack, save them and talk them through with the owner for verdicts.
disable-model-invocation: true
---

# Scout for the next video

The scout lives in the foundation's `scout/` folder (`yt root` prints the foundation path). Every scout command runs as `yt scout <recipe>` from any folder.

1. Run `yt scout scout`. It collects (about 60 to 100 YouTube units, more when discovery searches are due) and prints the evidence pack, also saved to `$(yt root)/scout/data/pack.md`.
2. Read the pack, `$(yt root)/scout/config/channel.md` (the channel profile and its standing rules) and `$(yt root)/scout/docs/how-to/scout-in-a-session.md` (the pitch file format and the packaging gate). Read the Recent pitches section as the owner's taste: more like what they liked or took, less like what they skipped.
3. Write 3 to 8 pitches to a scratch JSON file outside the repo, in the format from that how-to. Each pitch cites refs from the pack, names the angle in `whyNow`, names a Short to cut and where to post the build (`promote`), and has full packaging.
4. For the strongest pitches, check demand with `yt scout suggest "<topic>"` and existing videos with `yt scout made "<topic>"` (about 101 units each, so at most 3 calls). Lines `suggest` prints can be cited as `q:` refs.
5. Run `yt scout find-outliers "<search>" ...` once with every pitch's `packaging.query` (1 to 3 minutes a search, no quota). Each pitch must cite at least one `o:` video found by its own search. Drop an idea that can't be packaged.
6. Save with `yt scout add-pitches <file>`. It prints each pitch's short id and rank, or why it was rejected. Fix a rejected pitch only with real evidence, never by inventing refs.
7. Present the saved pitches to the owner, best rank first: the short id, the clickable title, what gets built, why now, and the risk. Ask for a verdict on each. Record each one with `/yt:verdict` in the owner's words.

Never run the `digest`, `weekly`, `dev` or `once` recipes: they send messages or run unattended.

$ARGUMENTS
