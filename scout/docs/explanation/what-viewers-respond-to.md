# What viewers respond to

Episode 1 leans hard on exactness: agents rebuild an NES game's behavior frame for frame. We never
measured whether exactness is what viewers actually respond to, or whether it's one angle among several
that do more of the work. This page lists the angles we check for and how each is measured, so pitches
and packaging can be judged on more than "it matches".

The numbers aren't in yet. Three research runs are collecting them (see Results below).

## Three signals

Each signal answers a different question, and they can disagree. An angle that wins all three is safe to
lead with. One that only wins clicks is a title, not a video.

### 1. Clicks: what gets picked

Measured with the outlier finder (`../nes-rebuild/tools/bin/outliers search`, see that repo's
`docs/how-to/find-outlier-videos.md`) over about 25 searches across AI builds a game, retro, reverse
engineering and devlogs, plus the 286-channel dataset from 2026-11-05.

Every title and thumbnail is tagged with its angle:

- exactness (it matches the original)
- can AI do it
- AI against humans
- struggle
- challenge
- personal journey
- mystery
- nostalgia
- showing the result
- warning

Per angle: the median outlier score, and how much more often it shows up in the top 10% than in the
whole set.

### 2. Talk: what commenters react to

About 300 top comments from each of 15 big comparable videos, each tagged with what it reacts to:

- exactness
- awe at AI
- skepticism ("it just copied")
- the creator's personality
- the game itself
- struggle
- nostalgia
- asking for more
- quoted moments

Reported as plain shares and shares weighted by likes. A sample of the tags is checked by hand.

### 3. Attention: what holds people

YouTube's "most replayed" heatmap on 20 to 25 comparable videos. For each peak, the captions and frames
show what's on screen:

- a reveal
- a failure
- a comparison
- proof of exactness
- an explanation
- a joke
- a twist

Reported: what peaks, what dips, and whether a side-by-side "it matches" moment ever peaks.

## Using it in the scout loop

The steps are in [scout-in-a-session.md](../how-to/scout-in-a-session.md).

- **Writing pitches.** Say which angle carries the pitch, and a second one if it has one. The pitch file
  has no angle field yet, so put it in `whyNow`. Prefer angles that win more than one signal.
- **Packaging the one you take.** When reading the outlier results, tag the top titles and thumbnails by
  angle before drafting. The 3 title and thumbnail options should cover at least two angles, not three
  ways of saying "exact".
- **Script and edit.** Plan the moments that should peak from the attention list (a reveal, a failure,
  a twist). Until the heatmap check says otherwise, don't count on a side-by-side match to hold attention
  on its own.

## Results

Pending. When the three runs report back, add per signal: the top angles with their numbers, the angles
that do worse than expected, and where the three signals disagree. Then update the angle note in
the channel's `profile.md` to match.
