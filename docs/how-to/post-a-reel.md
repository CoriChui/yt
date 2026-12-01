# Post a Short as an Instagram Reel and on TikTok

The owner posts both by hand from the phone. `yt reels prep` gets everything ready for that. It makes no API call, opens no browser and posts nothing. Code: `tools/reels/`.

```
yt reels prep shorts/<name>/cut.json [--from render.mp4] [--at seconds]
```

It needs the Short's `packaging.json` ([package-a-short.md](package-a-short.md)) and a render of the Short. The render is the newest `.mp4` or `.mov` in the Short's export folder (`<output>/shorts/<name>/export/`), or the file named with `--from`. It must be 9:16.

It first runs the same checks as `yt packaging check` on the Short. With any problem it prints them and writes nothing, so the caption never comes from a file that would fail.

## What it writes

Into `<output>/shorts/<name>/reels/`:

- `caption.txt`: the intro lines, the credits, then the hashtags. The link is left out, because Instagram does not make caption links clickable.
- `cover.png`: one frame of the render at 1080x1920. The time is `--at`, else `reels.coverAt` in `packaging.json`, else `packaging.short.coverAt` (1 s). A time past the end of the render is refused. The profile grid crops covers to 3:4, so look at the cover cropped.
- `checklist.md`: send the three files to the phone (Quick Share or cable), set the cover, paste the caption, then:
  - the AI label step, when the cut marks a beat `synthetic` (named by timeline time) or the packaging answer is `yes`; otherwise a line saying none is needed
  - the music step, when the cut has music: safelist the Instagram account in Epidemic Sound before posting (`reels.handle` names it), with the track names; otherwise a line saying there is nothing to safelist

For TikTok it also writes, with the same cover:

- `tiktok-caption.txt`: the same caption without `#Shorts` or `#YouTubeShorts` (any case). The link is left out here too. If no hashtag is left, the caption ends without that line.
- `tiktok-checklist.md`: the same steps in TikTok's words (its help pages only describe picking a frame of the video as the cover, so the step names the second of the cover frame), no location, and the AI label step and the music step under the same conditions. `tiktok.handle` in `packaging.json` names the account.

The frame is cut with ffmpeg at utility priority (`taskpolicy -c utility`, `-threads 8`). The parked `feature/instagram` branch holds API code; this command does not use it.
