# Creator-rule hypotheses

Each hypothesis is a claim from the creator rules (`skills/story-principles/creator-rules.md`) that we have not tested on our own channel, or a number a check uses that is still a first guess. Nothing here is a rule yet.

The promotion rule is the one in AGENTS.md: one video's dip is a note, two is a rule. A hypothesis moves from Testing to its stage section, and may become a check, only when two of our videos agree and the owner says yes. A drop is written down with the numbers that dropped it.

The data comes from three places: `yt measure ledger` rows (`packaging-ledger.jsonl`, one row per published video), the readings in `measure/<label>.json`, and the first-pass title test on outlier rows (`workspace/features/creator-rules/title-test.md`). The title test covers other channels and winners only, so it cannot promote anything.

## H1: End-screen pointers lift the whole channel

Cluster: R44 (grade B)
Measure: End-screen click rate and the share of returning viewers on each video.
Data: `measure/<label>.json` and the Studio end-screen report, read by hand into the log.
Promote if: Two of our videos show a click rate above the channel median and the next video's views rise with it, and the owner says yes.
Drop if: Three videos in a row show no link between the end-screen click rate and the next video's views.

## H2: A short tail after the last payoff keeps retention

Cluster: R46 (grade B)
Measure: Retention in the last minute, and the length of the tail between the last payoff and the last frame.
Data: `measure/<label>.json` (retention curve) and the cut's story stats (the last story beat to the last frame).
Promote if: Two videos with a tail under 45 s hold more of their last-minute retention than the one with a longer tail, and the owner says yes. Then a warning on the tail comes in.
Drop if: A longer tail holds retention as well as a short one in two videos.

## H3: Zero thumbnail words do as well as 3 to 5

Cluster: R49 (grade C)
Measure: Click rate of a thumbnail with 0 words against 3 or 4 words, read from Test and Compare when it has data.
Data: `yt measure ledger` rows (thumbnail words and click rate) and Test and Compare results.
Promote if: Two videos agree that 0 words beat 3 to 5 on click rate, and the owner says yes. Then `thumbnailWordsMax` and the packaging text change.
Drop if: Zero words lose on click rate in two videos, so 3 to 5 stays.

## H4: Bright, saturated, high contrast thumbnails win

Cluster: R54 (grade C)
Measure: Contrast of our thumbnail against its neighbours in a search grid (R88), and its click rate.
Data: The thumbnail strip next to the scout thumbnails, and `yt measure ledger` rows.
Promote if: Two videos with a thumbnail that stands out from its neighbours also beat our median click rate, and the owner says yes.
Drop if: Click rate does not follow contrast in two videos.

## H5: Do not write titles for search

Cluster: R69 (grade B)
Measure: The share of views from search in the traffic-source report, after 10 videos.
Data: `measure/<label>.json` traffic sources and `yt measure ledger` rows.
Promote if: After 10 videos search is under a tenth of views in two of ours, and the owner says yes. Then titles stay written for people only.
Drop if: Search brings a third or more of views for two videos, so the plain nouns in a title stay a rule.

## H6: Let a strong video run long

Cluster: R70 (grade B)
Measure: Length against average view duration on our videos.
Data: `yt measure ledger` rows (length and average view percentage).
Promote if: Two videos longer than our median hold the same average view percentage, and the owner says yes. Length then follows the story with no target.
Drop if: Average view percentage falls with length in two videos, so a length warning is worth a look.

## H7: Language-light stories can be dubbed for more reach

Cluster: R72 (grade A)
Measure: Views and watch time by audio language after the first video with real traffic.
Data: `measure/<label>.json` and the Studio language report.
Promote if: Two videos show a country or language that watches in large numbers and the owner says yes to a dub. A dubbed AI voice may need the synthetic-content box.
Drop if: No second language shows real traffic in two videos.

## H8: Keep Shorts at a similar length and find the best one

Cluster: R111 (grade B)
Measure: Our own length curve after 10 Shorts: views and average view percentage by length.
Data: Short readings from `yt measure`, once there are 10 Shorts.
Promote if: Two length bands beat the rest by views and the owner says yes. The Shorts length range in config then moves.
Drop if: Length shows no link with views across 10 Shorts.

## H9: Looping the end of a Short into its start lifts engaged views

Cluster: R121 (grade B)
Measure: Engaged views with a loop ending against Shorts without one.
Data: Short readings from `yt measure`, one loop and one no-loop Short of the same kind.
Promote if: Two pairs of Shorts agree that the loop wins, and the owner says yes.
Drop if: The loop does no better in two pairs.

## H10: Posting when the audience is online helps

Cluster: R135 (grade C)
Measure: The 'when your viewers are on YouTube' card after 10 videos, against views at the same age.
Data: `measure/<label>.json` and the Studio audience card, read by hand.
Promote if: Two videos posted in the busy hours beat our median at 48 h, and the owner says yes. The steady slot then moves to that hour.
Drop if: Views at 48 h do not follow the posting hour in two videos.

## H11: Likes and comments per 1,000 views predict later views

Cluster: R145 (grade C)
Measure: Likes and comments per 1,000 views at 48 h against views at 7 d, on our first 10 videos.
Data: `measure/<label>.json` (likes, comments, views).
Promote if: The 48 h rate ranks the first 10 videos in the same order as their 7 d views for two or more of them, and the owner says yes.
Drop if: The 48 h rate does not rank them the same way.

## H12: Connectives at 15 per 1,000 words is the right floor (connectivesPer1000)

Cluster: the pacing evidence in the story-principles skill (our own outlier data, not a creator cluster)
Measure: Connectives per 1,000 spoken words in each cut against the video's average view percentage.
Data: `yt cut story` stats for each cut and `yt measure ledger` rows.
Promote if: Two videos below 25 per 1,000 hold average view percentage as well as videos at 25 to 35, so the floor stays at 15, or the floor moves up if they lose, and the owner says yes.
Drop if: Two videos under 15 hold fine, so the warning is dropped.

## H13: The first 10 seconds show the promised picture (promiseFirstBy)

Cluster: R6 (grade B)
Measure: The replay and retention curve at 10 s for a cut that shows the artifact by 10 s against one that shows it between 10 and 20 s.
Data: `measure/<label>.json` (retention) and the cut's `promise-first` finding.
Promote if: Two videos with the artifact later than 10 s lose more audience by 10 s than videos with it earlier, and the owner says yes. The warning then stays on.
Drop if: Retention at 10 s is the same either way in two videos, so `promiseFirstBy` goes up or the check goes.

## H14: Sentences over 25 spoken words lose the viewer (sentenceWordsMax)

Cluster: R21 (grade B)
Measure: Dips in the retention curve at the timeline time of each `long-sentence` warning.
Data: `measure/<label>.json` (dips) and the `yt cut story` findings of the same cut.
Promote if: Two videos show a dip within 3 s of a long sentence and the owner says yes.
Drop if: Long sentences show no dips in two videos.

## H15: A reading score over 45 loses the viewer (lixMax)

Cluster: R21 (grade B)
Measure: The `reading-level` score of each cut against its average view percentage.
Data: `yt cut story` stats and `yt measure ledger` rows.
Promote if: Two videos with a score over 45 hold worse than videos at 45 or less, and the owner says yes.
Drop if: The score and the average view percentage do not move together in two videos.

## H16: A thumbnail that repeats the title costs clicks (thumbnailRepeatShare)

Cluster: R10 (grade B)
Measure: The share of thumbnail words found in the title, against click rate.
Data: `yt measure ledger` rows (thumbnail words, title, click rate).
Promote if: Two videos with half or more repeated words click below our median, and the owner says yes.
Drop if: Repeating videos click as well as the rest in two videos, so the warning goes.

## H17: 3x our own median is worth a note (outlierX)

Cluster: R100 (grade C)
Measure: Views at 7 d against our own median at the same age.
Data: `yt measure rank` and `yt measure ledger` rows.
Promote if: Once we have 10 videos, 3x holds the top 10 to 20 percent of our videos, and the owner says yes. Until then it is a note.
Drop if: 3x flags most videos or none, so the number moves.

## H18: Throat-clearing phrases in the first 20 seconds cost retention (hookPhrases)

Cluster: R15 (grade B)
Measure: Retention at the timeline time of each `hook-phrase` warning.
Data: `measure/<label>.json` (retention) and the `hook-phrase` findings.
Promote if: Two videos with a flagged phrase lose more audience in the first 20 s than clean ones, and the owner says yes.
Drop if: Flagged videos hold as well as clean ones in two videos.

## H19: Shorts: the hook is visual and under 3 s (Shorts)

Cluster: R28 (grade B) and the faceless measurement of 2026-11-17
Measure: The time of the first picture that carries the idea, against the Short's retention at 3 s.
Data: Short readings from `yt measure`, and the one measurement on other channels from 2026-11-17 (provisional).
Promote if: Two of our Shorts agree that a visual hook under 3 s holds better, and the owner says yes. The Shorts check then stays on.
Drop if: Two Shorts with a slower hook hold as well.

## H20: Shorts: the title line is on frame 0 (Shorts)

Cluster: R28 (grade B) and the faceless measurement of 2026-11-17
Measure: Whether the title line is on the first frame, against the Short's retention at 3 s.
Data: Short readings from `yt measure`, and the 2026-11-17 measurement (provisional).
Promote if: Two Shorts agree that a title line on frame 0 holds better, and the owner says yes.
Drop if: The first frame makes no difference in two Shorts.

## H21: Shorts: motion starts by 0.2 s (Shorts)

Cluster: R28 (grade B) and the faceless measurement of 2026-11-17
Measure: The time of the first change on screen, against the Short's retention at 3 s.
Data: Short readings from `yt measure`, and the 2026-11-17 measurement (provisional).
Promote if: Two Shorts agree that motion by 0.2 s holds better, and the owner says yes.
Drop if: Later motion holds as well in two Shorts.

## H22: Shorts: the voice starts by 0.25 s (Shorts)

Cluster: R28 (grade B) and the faceless measurement of 2026-11-17
Measure: The time of the first spoken word, against the Short's retention at 3 s.
Data: Short readings from `yt measure`, and the 2026-11-17 measurement (provisional).
Promote if: Two Shorts agree that a voice by 0.25 s holds better, and the owner says yes.
Drop if: A later voice holds as well in two Shorts.
