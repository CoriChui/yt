# Packaging and measure loop: parked proposals

Parked 2026-11-17. Owner: "we are not building yet but collecting data." Nothing here is approved. Pick it up when there is own data (A/B results, retention, a few published videos) to judge it against.

Sent by the outrun-the-world session after one judge scored 10 titles 77/76/75 at the top, a tie. Its research: prompted language models pick the higher-CTR headline at most 65% of the time (LOLA, 17,681 Upworthy A/B tests, arxiv 2406.02611); models fine-tuned on real tests reached 82-84%. YouTube Test & Compare tests titles, thumbnails or both (up to 3), picks on watch time share, runs up to 2 weeks (support.google.com/youtube/answer/16391400).

1. A/B at upload. Upload with the top 3 in Test & Compare and record the result (winner, margin, or "performed same") in packaging/candidates.json or a measure file. Probably owner-entered; the API route is not checked.
2. Judge calibration. Store the judge's ranking of the variants, then log after each A/B result whether it picked the winner. After 5-10 videos we know if it beats a coin flip. Until then, 2-3 judges and gaps under about 8 points count as a tie.
3. Angle table survivorship. The hook.families lifts come from about 300 outlier winners rated by one person, with no non-winners. idea-gather already pulls every search result, so lift per family can be worked out against all results. Possible weak outside prior: the vidIQ 2026 title study of 4M uploads (vidiq.com/research/youtube-title-formulas-study), correlational vendor data.
4. Measure what YouTube optimises. Add watch time per impression, and likes and comments per 1k views against our own earlier videos.
5. Optional real-people test for big calls: a paid PickFu ranked poll (about $50, 30 people), or 2-3 hook Shorts from existing footage first. The owner pays and signs up; agents never do.
6. One-off judge backtest: hide the scores on 20 real titles from one topic's outlier list (hits and flops) and check whether the judge ranks the hits above the flops.

Side note from the sender: the hook.aiHeadline pattern matches the owner's title pick "AI Builds an Infinite World. Can I Outrun It?". A deliberate trade-off for the search phrase.

What to collect meanwhile: every title and thumbnail candidate with its judge score, the owner's pick, and after publish the CTR, average viewed and any Test & Compare result. That is the data items 1, 2 and 4 need.

First log: outrun-the-world keeps it in packaging/judge-scores.json (candidates.json's schema allows no extra fields). Indexes match candidates.json. If this becomes a foundation feature, that file is the shape to start from.
