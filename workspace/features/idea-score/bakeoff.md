# Bakeoff: how /yt:idea should find and score ideas (2026-11-10)

Goal: find an idea and score it so it succeeds: views and subscribers, for a new small channel.

## Recommendation
Build the combined design (S, 77), with five fixes from the attacks below. It is the only design that gives
one overall score from visible parts plus a growth range, checks whether the owner can make it in a week,
values subscribers, and records every forecast so later videos can prove it right or wrong.

## Scores (two judges, reconciled; a gap over 8 takes the lower score)
| Design | Overall | Best at | Worst at |
|---|---|---|---|
| S combined (B spine + C duel and feasibility + D return parts) | 77 | feasibility 90, zero data 84, subscribers 84 | cost 54, honesty 66 |
| B forecast + ledger | 67 | trust 82, honesty 80 | feasibility 30 |
| C packaging-first | 66 | validity 72, feasibility 70 | subscribers 44, no growth range |
| D subscriber-first | 63 | subscribers 85 | feasibility 39 |
| A owner sketch | 51 | cheap | no score, no range, nothing checkable |

Head to head, B vs C: C wins narrowly (about 60 vs 59 after the attack).

## What the attacks found (they apply to S too)
1. B's range was built on winners only: the finder keeps 20k+ views (scout/src/session/finder.ts:24) and
   made returns the top 5 (scout/src/yt/recent.ts:18-21). The range would read too high from day 1.
2. C's click score was the agent grading its own titles, which the channel forbids
   (skills/story-principles/SKILL.md:13).
3. S: about 45 of 100 points are agent judgement; the range reads safer than it is for a brand-new
   channel; influence is hidden inside trend; 8 to 9 days to build; no rule for what happens when a fetch fails.

## Fixes to S
1. Fair sample: run the finder with no view floor (it scrapes, no quota) so the range covers the flops,
   and print "a new channel usually lands below this" until own videos say otherwise.
2. Code-computed parts carry at least 60 of 100; agent parts come from a separate scorer that did not write
   the pitch and must cite a ref for each.
3. Influence is its own visible part.
4. Ties within 5 points are shown as ties; key facts first on the page; a failed fetch is said on the page,
   never filled in.
5. Build in two steps: step 1 (about 5 days) score parts, range, ledger, report, the one command;
   step 2 (3 to 4 days) the thumbnail duel grid, backtest and refit.

## The check of the owner's ask (verify-ask.md)
No score can promise a hit before upload. Rank by evidence, name the main risk, check feasibility, use a
separate scorer, record every score and compare after upload, value subscribers and series.
