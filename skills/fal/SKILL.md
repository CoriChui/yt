---
name: fal
description: How to call fal.ai from a yt video folder with `yt fal`: the key, uploading an image, the queue, the models and their endpoint ids, cost, where the files go and the log. Use in a yt video folder when you want an AI still or an AI video clip (a motion reference to trace from, a hero moment), before you write any fal call by hand.
---

# fal.ai from a video folder

Use `yt fal`. Do not write a new HTTP script for each job.

## When to use it, and when not

On the animated story channel the owner's rule (what-if-boss-ai, 2026-12-06) is: backgrounds are motion design with HyperFrames and GSAP. AI video is for exceptional cases only. Ask yourself first if a HyperFrames scene does the job. If it does, build that.

Good uses:
- A motion reference. Make a short clip with Wan 3.0 (start and end frame for a walk), then trace the poses from its frames into the rig. Never guess a walk or a pose in code. The Mug walk was made this way (`~/Movies/yt/what-if-boss-ai/i2v-test/walk-wan/`, traced into `v2/art/mug-walk/wan-ref/`).
- A hero moment the owner has approved, with Seedance 2.5 Flash.
- A still (Seedream) when the owner asks for one.

Not for: backgrounds, plates, filler, or anything you could build in a scene. Draft at 480p, one clip at a time.

## The key

macOS Keychain, generic password, service `fal-api-key`. The tool reads it at call time. Never print it, never write it to a file, a log, a report or a message. If it is missing, tell the owner. Do not set `FAL_KEY`.

## Commands

```
yt fal models                                   endpoint ids and live unit prices
yt fal run wan3 --prompt "..." --image start.png --end-image end.png --seed 1
yt fal run image --prompt "..."                 text to image, no input file
yt fal run edit --image a.png --image b.png --prompt "..." --name x   edit a.png, b.png is a reference
yt fal run <model> ... --dry                    show payload and cost, call nothing
yt fal spend                                    total of the logged estimates
```

`--set key=value` changes any model field (for example `--set resolution=720p --set duration=4`). `--name` sets the file name. `--out <dir>` overrides the folder. Run `yt fal --help` for the rest.

What it does: uploads each local image to fal's file store (falls back to a data URI), submits to `queue.fal.run/<endpoint>`, polls `status_url` every 5 s, reads `response_url`, downloads the file. A job estimated over $0.50 needs `--yes`. The pricing endpoint rate-limits, so the tool waits and retries.

Run two jobs at most at the same time (a new account gets 2 concurrent requests, a third gets 429). Video jobs take 1 to 5 minutes, so start them in the background and read the result when it lands.

## Models

Endpoint ids and field names are from fal's own schemas (2026-12-07). Prices from `yt fal models`.

- `image`: `bytedance/seedream/v5/pro/text-to-image`. About $0.07 a picture, about 1 minute. Text only. No seed.
- `edit`: `bytedance/seedream/v5/pro/edit`. About $0.07 a picture plus $0.0045 for each extra input image. Changes one thing in a picture and keeps the rest. Pass `--image` up to 10 times, the first is the one that gets edited. No seed. No `--end-image`.
- `wan3`: `alibaba/wan-3.0/image-to-video`. $0.05 a second at 480p, so a 5 s draft is about $0.25. Fields `start_image_url`, `end_image_url`, `resolution`, `duration` (seconds), `audio`, `seed`. Start and end frame make it the pick for walks and pose-to-pose references. Keep `enable_prompt_expansion` false so the prompt is not rewritten. Default resolution on fal is 1080p, the tool drafts at 480p.
- `seedance-flash`: `bytedance/seedance-2.5/flash/image-to-video`. $0.014 per 1000 tokens, so cost grows with resolution and length. Field `image_url`, `end_image_url`, `duration` as a string, `generate_audio`. No seed. For hero moments.
- `seedance-mini`: `bytedance/seedance-2.0/mini/image-to-video`. $0.007 per 1000 tokens. Cheapest Seedance, good for tests.
- `kling`: `fal-ai/kling-video/v3/turbo/standard/image-to-video`. $0.112 a second. Dearer, compared once, not needed.
- `hailuo`: `fal-ai/minimax/hailuo-02/standard/image-to-video`. $0.045 a second.
- `wan22`: `fal-ai/wan/v2.2-a14b/image-to-video/turbo`. About $0.10 a clip.

The earlier comparison clips (wind in the office, same start frame) are in `~/Movies/yt/what-if-boss-ai/i2v-test/fal/`. Look at them before you pick a model.

## Prompts for flat cartoon video

The ones that worked: say the camera is locked off and never moves, name what must not change (the background, the flat colours, the ink lines, no new characters, no text changes), then describe the one move. Use a start and an end frame when you know where the move ends.

## Output, log, seeds

- Files go to `~/Movies/yt/<slug>/fal/` (slug from `video.json`). Never into the repo.
- Every call adds a line to `fal-log.jsonl` in that folder: model, endpoint, payload with local image paths (no image bytes, no key), seed, estimated cost, seconds, file. Token-billed models log no cost.
- Report the cost after each job and the running total (`yt fal spend`). A look with no clear end gets a checkpoint, like any other look ask in `AGENTS.md`.
- Seeds: pass `--seed` on Wan so a re-run can be repeated, and note the seed next to the pick. Seedream and Seedance 2.5 Flash have no seed field. Keep the file you pick, do not count on getting it again.
- Local files in a result URL are temporary. Download is done by the tool, so keep that copy.
