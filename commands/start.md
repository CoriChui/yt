---
name: start
description: Scaffold a new video folder from a scout pitch. Run it in an empty folder the owner made for one video.
disable-model-invocation: true
---

# Start a video folder

The owner has made an empty folder for one video and opened a session in it. Set it up from a scout pitch.

1. Ask for the pitch id (a prefix of 6 or more characters is enough). If the owner gives a path to a pitch JSON file instead, use it as a fixture.
2. Run `yt pitch <id>` (or `yt pitch <id> --fixture <file>`) and show the pitch title and what gets built. Ask the owner to confirm it is the right one.
3. Propose a short slug (2 to 5 words, lowercase, dashes) from the title and use it unless the owner changes it.
4. Run `yt init --pitch <id> --slug <slug>` (add `--fixture <file>` when one was given). If it lists existing files, stop and show the list. It never overwrites anything, so do not delete files to make it pass.
5. Run `yt doctor` and read every line. If `yt init` printed an `idea report:` line, keep that path for the report.
6. Report in under 10 lines: the folder, the slug, the pitch, the idea report path when there is one, where outputs go, and each doctor line that is not ok with its fix. Then say the next step is `/yt:hook`.

Do not start the hook stage or any other stage on your own.
