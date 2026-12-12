# Run QA on a cut

Run `yt qa run` in the video folder after building its preview. Use `--video <folder>`, `--part <name>`, or `--from <seconds> --to <seconds>` to select the work. It runs cut lint and the final QA gate, samples the preview, and asks a judge to check the rules. The report is saved in the video's `qa` folder. A failed check, a failed rule, or a rule that could not be judged gives a nonzero exit. The default backend reads frames when its CLI supports folder access. Otherwise it judges text-only rules and marks visual rules not judged. Review the report and the cut in Resolve before showing it to the owner.

Sampling includes the start, middle, and end of marks and camera pushes, plus frames every 0.25 seconds. The report records the 120-frame cap and how many samples it omitted.
