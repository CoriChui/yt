# The morning report

Part of the night skill ([SKILL.md](SKILL.md)).

`N/report.html` and at most 15 lines in chat, in this order:

1. The video (path, length), final or draft, and the Resolve timeline if there is one. A draft says what kept it from a final (guide voice, a stand-in, a failed check, the QA gate)
1b. Final renders: made for the current cut or not (`night todo N`, `final-renders.exit`, `final-renders.log`), and how long the owner still has to wait if they are not
2. Beats that passed both checks, of how many
3. Not real: every stand-in and placeholder by timeline time
4. Failed or not checked, with the frame
5. Night picks, all in one place, by timeline time, each with its score and how to swap it:
   - voice lines: `yt voice picks --night` (each `night: true`), the line in full; swap on `yt voice pick`, any answer there replaces the night's
   - music, per spot: the track and the runners-up from the judge; swap in `yt audio sfx studio`, which saves music picks too, then `yt audio music apply --write`
   - effects, per moment: the sound; swap in `yt audio sfx studio`, then `yt audio sfx apply --write`
   - the storyboard: the night approval (`yt storyboard status`); the owner's own `yt storyboard approve` replaces it
   A swap means a new build; the report gives the command.
6. Other picks made alone, most visible first, each with its undo (`picks.md`)
7. Left for you (`left-for-owner.md`). The upload is always on it: the video is not uploaded, and goes up only on the owner's yes
8. What was edited in the artifact, by which flag; where the backup is
9. Time, tokens, voice-service credits used, stalls and restarts

A draft is called a draft. A check that didn't run is reported as not run. Cloned lines are marked synthetic, and the upload needs the "Altered or synthetic content" box ticked.
