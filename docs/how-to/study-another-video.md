# Study another channel's video

`yt study` reads how someone else's video is cut, so it can be set beside ours. It reports the cut count, the median and spread of shot lengths, the share of shots under 2 s, the holds over 20 s, and makes a contact sheet.

```
yt study https://www.youtube.com/watch?v=<id>
yt study ~/Movies/ref/some-video.mp4 --json
```

A URL is downloaded with yt-dlp at 480p or less (the binary in `$YT_DLP`, else `yt-dlp`). A file is read where it is. The work goes under `<output base>/_study/<video id>/` (`~/Movies/yt/_study/` by default), never into a git repo: `--out <dir>` picks another folder, and one inside a repo is refused. Frames of other people's videos are for reading, not for committing.

Sample output:

```
abc123  0:08
cuts 4  shots 5
median shot 1.53 s  (middle half 1.01 to 2.01 s, shortest 0.53, longest 3.0, mean 1.6)
under 2 s: 60% of shots
holds over 20 s: none
contact sheet: ~/Movies/yt/_study/abc123/contact.jpg
```

The folder also holds `study.json` (the numbers and every shot's start and length) and `contact.jpg` (24 frames, evenly spaced). `--json` prints the numbers instead of the text.

Options: `--scene 0.3` (the scene-change score that counts as a cut; 0.3 is what was used by hand before), `--under 2` and `--hold 20` (the two limits in seconds). Cuts closer than 0.1 s to the one before count once, so a flash or a fade is one change.

The names match what `yt cut story` reads off our own cut: cuts, median shot, share of shots under 2 s. Compare like with like: both are shot lengths between hard changes in the picture. Scene detection also fires on fast motion and flashes, so on a very busy video the count runs a little high; treat one video as a note, three as a pattern.

It is heavy. It refuses while OBS records, and ffmpeg runs at utility priority capped at 8 threads. The code is `tools/study/`; the test is `tools/study/test/study.test.mjs` and uses a made-up video and a stand-in yt-dlp, no network.
