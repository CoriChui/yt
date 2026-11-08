---
name: check-idea
description: Check one video idea for demand, crowding, the channel rules and packaging, ending in one draft pitch that would pass the scout's gate. Nothing is saved.
argument-hint: <idea>
disable-model-invocation: true
---

# Check one idea

Idea: $ARGUMENTS

If no idea was given, ask for it in one sentence. Read `$(yt root)/scout/config/channel.md` first.

1. **Demand.** Pick 3 or 4 searches a viewer would type for this idea. Run `yt scout find-outliers "<s1>" "<s2>" ...` once with all of them (1 to 3 minutes a search, no quota). Read the top results per search as `/yt:outliers` does.
2. **Search terms.** Run `yt scout suggest "<topic>"` on the 1 or 2 main topics (no quota). Note which suggestions match the idea.
3. **Crowding.** Run `yt scout made "<topic>"` at most 3 times (about 101 units each, about 300 in all). Say who already made this and how it did.
4. **Channel rules.** Check the idea against the standing rules in channel.md. Any one broken kills it:
   - No copying: a trending game or product can be the hook, but the build is original (no copied code, levels, art, music, characters or name).
   - No money, country or employer.
   - Something the owner builds and films, not a review, commentary or news.
5. **Overlap.** Run `yt scout pack` and read its Recent pitches section. Name any pitch this repeats or overlaps, with its short id and the owner's verdict.
6. **Draft.** End with one draft pitch as JSON in the format from `$(yt root)/scout/docs/how-to/scout-in-a-session.md`, written so `add-pitches` would accept it:
   - `packaging.query` is exactly the search that found at least one of its `o:` outliers.
   - `packaging.outliers` has 2 or 3 different refs, and none of them already backs 2 pitches saved in the last 7 days (check Recent pitches).
   - Every ref is real, from the runs above or the pack. Never invent one.

Do not save the draft. Show it with a verdict line (go, change, or drop, with the one reason) and let the owner decide. If they want it saved, they say so and it goes through `yt scout add-pitches`.
