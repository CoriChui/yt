# Capture a real web page and real code

Real footage proves, a designed stand-in only explains. When a beat shows a web page or code in an editor, record the real thing. These are two recipes. Both give a 3840x2160, 60 fps clip without a live recorder, so the frames are exact and nothing stutters.

There is no tool for either yet. The steps are written out so any helper can run them. Nothing here is specific to one video. Do not run it while OBS records: it is a heavy job.

Raw captures go in the video's `raw` folder and are never overwritten. A new take gets a new name.

## What both recipes share

- Chromium runs headless, with a clean profile (a new empty user data folder, no sign-in, no extensions, no history).
- The viewport times the device pixel ratio makes the output size. For 3840x2160: viewport 1280x720 and DPR 3, or 1920x1080 and DPR 2. Pick one and keep it for the whole video.
- Frames are screenshots saved as `frames/0000.png`, `0001.png` and so on, one every 1/60 s of clip time. The page is driven by clip time, never by the wall clock, so a slow screenshot cannot change the speed.
- Encode with ffmpeg:

```
ffmpeg -framerate 60 -i frames/%04d.png -c:v libx264 -crf 12 -preset medium -pix_fmt yuv420p -an out.mp4
```

- Keep the frames until the clip is checked and approved. Then they can go.
- Every clip gets the privacy scan below before it is used.

## Recipe 1: scroll a real web page

Use it for a page the video talks about: docs, a repo page, a post. The page must be public, or a local copy of it.

1. Start headless Chromium with a clean profile and the viewport and DPR above. With Playwright: launch `chromium`, make a context with `viewport` and `deviceScaleFactor`, open one page.
2. Go to the URL and wait for the page to settle (`networkidle`, then fonts ready, then one more second). Do not click away a banner that covers the page: that page is a bad source, or needs a different URL.
3. Plan the scroll first as a list of (clip time, scroll position) pairs: a hold, an eased move, a hold. Write it in the video's notes. The scroll position is the real `window.scrollY`, so the viewer sees what the page does.
4. For each frame `i`, set `t = i / 60`, set the scroll position for `t` (`window.scrollTo(0, y)`), wait two animation frames so lazy content and sticky bars catch up, then take a screenshot of the viewport to `frames/NNNN.png`. Take every frame, also in the holds, so the encoder sees the same picture.
5. Encode with the ffmpeg line above.
6. Run the privacy scan.

Do not use the browser's own video recording (Playwright `recordVideo`). It drops frames and runs at the speed of the machine.

## Recipe 2: real code in an editor

Use it for code in an editor window, with the real syntax colours, gutter and scrolling.

1. Start the editor in the browser, without a desktop window: `code serve-web --without-connection-token --host 127.0.0.1 --port <free port> --user-data-dir <new empty folder> --extensions-dir <new empty folder>`. The new empty user data folder is the clean profile: no recent folders, no account, no settings sync. Put a copy of the files to show in a new folder with a neutral name, and open that folder in the editor, not the real project.
2. Open it with Playwright in headless Chromium, with the viewport and DPR above. Wait until the editor is ready (the file tab is on screen, the syntax colours are on). Close the welcome tab, hide the side panels you do not need, and set the font size and theme in the editor's own settings inside the clean profile, once, before the first frame.
3. Drive it with real keys and clicks (open the file, jump to a line, move the cursor, select a range). Plan the moves as a list of (clip time, action) pairs, like the scroll plan.
4. Take a screenshot per frame as in the page recipe, with the action for each clip time done before the screenshot. An action that animates (smooth scroll) needs a wait of two animation frames, or the clip shows half a move.
5. Encode with the ffmpeg line above.
6. Run the privacy scan.

Show what the code really does. If a demo is staged this way later, the voice says it is a demo of how the tool works, never the original moment.

## Privacy scan after each capture

A capture shows more than you meant to. Run both checks on every clip, before the owner sees it.

1. DOM text scan, while the page is still open. Read the whole page text (`document.body.innerText`, the page title, tab titles and breadcrumbs, and for the editor also the lines that are visible and the ones that are not). Search it for the user name, the home folder, the machine name, absolute paths, the employer, the country, money, the words in the leak-words file (`privacy.leakWordsFile`), the vendor names in `packaging.vendorNames`, and model names. One hit means a new take from a cleaner source, or a solid patch in the surrounding colour for private text in footage. Never a blur.
2. Contact sheet look. Cut one frame every second into a grid and look at it yourself, not only at the scan result:

```
ffmpeg -i out.mp4 -vf "fps=1,scale=480:-1,tile=6x" -frames:v 1 sheet.png
```

   Look at the title bar, tabs, breadcrumbs, the status bar, the file explorer and any path. Text drawn as an image is not in the DOM scan.
3. The final leak scan (`yt build --final`) reads the clip again later. See [final-leak-scan.md](final-leak-scan.md). It does not replace these two checks.

Log a failed scan and the new take in the video's scratchpad, with the time.
