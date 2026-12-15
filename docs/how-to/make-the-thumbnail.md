# Make the thumbnail

The thumbnail is the second step of a video, right after the idea and before the title (owner, 2026-12-09: "I also want thumbnail to be second important in the order after idea, then title"). Why it comes that early is in [follow-the-flow.md](follow-the-flow.md#why-the-thumbnail-comes-second). This page goes from a real frame to three judged versions. It is how the Red Alert 2 video (the two AIs, model A and model B, each commanding an army) got its thumbnail on 2026-12-09. Its folder keeps every round under `packaging/codex/`.

The ideas, the moment refs and the owner's pick live in `packaging/candidates.json` ([write-packaging-candidates.md](write-packaging-candidates.md)). The guide the owner wants followed is summed up in [thumbnail-guide.md](../explanation/thumbnail-guide.md). The rules the judge holds the pictures to are in `rules/bank/thumbnails.json` (`yt rules checklist packaging`).

## 1. Find the real moment first

Before any picture, find the moment in the record. Read the match or session logs for the odd act (in the Red Alert 2 video: one side sold its own last building while the enemy tanks stood next to it). Note the time in the log, then find it in the footage: the file and the second. Write it in the scratchpad's "Thumbnail frames" section with the moment id (TH68: plan thumbnail frames before recording, mark the real ones as they happen).

Before recording, the moment is `planned:<what will be filmed>`. The thumbnail tells the recording which moment to catch.

## 2. Pull stills across the action

Extract full-size stills of the moment, frame by frame across the action, not one guessed frame. For a 4K follow camera:

```
for t in 214.4 214.8 215.2 215.6; do
  taskpolicy -c utility ffmpeg -v error -threads 8 -ss $t -i "round1 follow.mp4" -frames:v 1 "stills/sell-$t.png"
done
```

Look at a contact sheet of them, not each 4K still (a helper agent may not read a picture bigger than 1280x720).

## 3. Pick a frame with nothing covering the hero

Pick the still where the hero is whole and in front. A frame where other things stand between the camera and the hero is dropped, however good the moment (owner, on a construction yard behind two buildings: "there are 2 buildings covering the view"). Save it as the reference frame.

## 4. Brief the image tool

Copy [templates/thumbnail-brief.md](../../templates/thumbnail-brief.md) into a round folder (`packaging/codex/v2/`, say) and fill every slot from the record: the video's facts, the moment, the owner's concept, the colours and contrast, the truth limits, the three versions and the three tests. Put a copy of the guide's transcript in the same folder and name it in the brief: the tool reads it in full.

What the first round taught:

- Give the tool the real frame as a reference and the concept to draw. Do not ask it to retouch a screenshot: the first round, an edited screenshot with labels, came out as an ordinary picture (TH91).
- The strange act must be in the picture, not only in the title. "Tanks near a building" is ordinary; the building being taken apart is the gap (TH12).
- Exaggerate the act until it reads at phone size: roof panels lifting off, the frame open (TH10).
- Ask for empty areas where the real logo and the real marks go, and nothing drawn there. The tool draws neither (TH92).

Then run it:

```
yt packaging thumbgen packaging/codex/v2/brief.md --ref stills/sell-215.6.png --ref hook/outliers/thumbs/abc.jpg
```

It shrinks every reference to 1280 px on the long side into `refs/`, sends the prompt on stdin, and writes the tool's output to `run.log` in the folder. The images the brief asks for land in the same folder. `--dry-run` prints the command and the prompt and runs nothing. Each run uses the owner's ChatGPT weekly limit, so batch the notes into one round.

How it calls the tool, and why (`tools/packaging/lib/thumbgen.mjs`):

- `codex exec -m gpt-6.2-sol -c model_reasoning_effort=high --sandbox workspace-write --skip-git-repo-check -C <folder> -i <ref>... -`
- The trailing `-` makes codex read the prompt from stdin. With `-i` and no `-`, codex takes the prompt for one more image file and exits "No prompt provided via stdin".
- References are shrunk first. A 4K reference with no reasoning effort set hung with no reply for 5 minutes.

## 5. Fix rounds

The owner looks at the three versions and gives notes. Write them as a short fix-round brief next to the first one (`fix-round.md`): "apply these to all three, keep everything else in brief.md, save over the same names". The template's last section has the notes that round needed. The ones that came up:

- Depth: a big foreground object is closer than the hero. Push it back with darkness, blur and the frame edge, so the hero stays the sharpest and brightest (TH39).
- Keep the place's real colours. Greying the terrain for contrast lost the game's look (owner: "it seems we lost red alert aesthetics from terrain"). Contrast comes from light and a soft vignette instead (TH41).
- Marks must stand out: on a high-contrast badge with a dark ring, and real marks over drawn ones (owner: "the model icons blend in", then "real models icons") (TH92).
- Every element has a purpose: soldiers and other detail that do not serve the gap go (TH30).

Run the round on the current images:

```
yt packaging thumbgen packaging/codex/v2/fix-round.md --ref packaging/codex/v2/v2-a.png --ref packaging/codex/v2/v2-b.png --ref packaging/codex/v2/v2-c.png --ref stills/sell-215.6.png
```

Before it runs, the images already in the folder, `notes.md` and `run.log` are copied into `rounds/round-<n>/`, so every round stays on disk.

## 6. Composite the real logo and the real marks

The tool never draws the logo or the brand marks. Put the real ones on with a script, from a spec next to the image:

```json
{
  "base": "v3.png",
  "out": "final/v3-final.png",
  "badge": 170,
  "marks": [
    { "file": "marks/model-b.png", "colour": "#ffffff", "disc": "#0c0c0c", "ring": "#22d3ee", "at": [260, 420] },
    { "file": "marks/model-a.png", "disc": "#f5f0e6", "ring": "#ffc928", "mirror": 0 }
  ],
  "logo": { "file": "logo/game-logo.jpg", "crop": [0, 120, 1080, 452], "width": 800, "at": "top" }
}
```

```
yt packaging compose packaging/codex/v3/compose.json
```

- `logo`: cut out of its white background (`cutoff`, `feather`; an image with its own alpha is left as it is), cropped first when `crop` is given (to drop a line such as a series name), trimmed, scaled to `width` (and `maxHeight`), placed `top`, `bottom`, `center` or at `[x, y]`, with a soft shadow (`shadow: false` to leave it out).
- `marks`: each mark on an app-icon disc (`disc`) inside a ring in its side's colour (`ring`) and a black edge (`edge`), with a glow in the side's colour and a drop shadow. `colour` repaints a one-colour mark (a black mark made white for a dark disc). `mirror: 0` puts a mark at the mirror image of mark 1. `ring: false` gives a plain disc. `badge` is the diameter in px, or `diameter` per mark.
- Marks go on first and the logo last, so nothing covers the logo. Paths are relative to the spec. The script is `tools/packaging/py/thumb_compose.py` (Python with Pillow, like `yt trace`).

## 7. Check it: phone glance, feed scroll, judge

1. Add each version's file to its thumbnail in `candidates.json` (`sketch`), then `yt packaging glance`: every version at 320x180 and 168x94 among real thumbnails from the same search.
2. The feed scroll test:

   ```
   yt packaging feed --queries "red alert 2, ai vs ai game" --versions packaging/codex/v3/final/v3-final.png,packaging/codex/v2/final/v2-b-logo.png
   ```

   It downloads the current top results of each search (`yt-dlp --flat-playlist`, thumbnails from i.ytimg.com) into `packaging/feed/` and writes `feed.html`, with everything inline so it opens from the file. It is one responsive page: at 700px wide or less it is the phone home feed (one full-width card after another), wider it is the desktop browse grid, with one of ours at a random spot. There are no layout buttons. The owner opens the one file, on a phone or in a narrowed window for mobile. The 168x94 size is covered by the glance, not the feed. When the owner is shown the feed, a helper agent makes it and the lead gives the owner the single link to `feed.html` inline in the chat. Scroll at normal speed and tap the first video that stops you; it times the stop and reveals ours. `--from packaging/feed/feed.json` builds the page again from a fetched feed with no network. With no `--versions` it takes every thumbnail candidate's sketch or frame.
3. The `yt:judge` agent for the packaging step scores the three, with the first-glance test (TH90) on the strip. The owner sees all three with their scores and picks.

## 8. Three really different versions

YouTube's own thumbnail test needs three versions that differ in the curiosity gap, the scroll stopper and the composition, not only in words or colours (TH73). In the Red Alert 2 video: a calm mark against a surprised one, a centred "versus" layout against a rule-of-thirds one, and how far the building is taken apart. Text on a thumbnail never repeats the title (TH47).

## 9. The swap plan after upload

Upload with the picked version and keep the other two ready. In the first hours, watch views, impressions and click rate (AU24):

- All three above average: keep it.
- Views and impressions high, click rate low: keep it. YouTube is showing it to people outside the core audience.
- All three below average: swap in the next version.

Write the plan into `packaging/upload.json` notes when the owner says yes, as the Red Alert 2 video did (decision D36 in its scratchpad).
