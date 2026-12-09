---
name: packaging
description: Draft the title, thumbnail words, description, chapters and pinned question for this video, record the owner's answer to the synthetic content question, and run the packaging check. Never publishes. Run it in a video folder once the cut is final.
argument-hint: "[notes from the owner]"
disable-model-invocation: true
---

# Packaging

Notes: $ARGUMENTS

Run this in a video folder. The answers live in `packaging/upload.json`, with `description.md` and `thumbnail.png` next to it. Each one is the owner's call; draft, then wait for a yes. Read the Packaging section of `$(yt root)/skills/story-principles/creator-rules.md` first.

Run `yt rules checklist packaging` in the video folder. It prints every rule, in batches when the list is long: read each batch (`--batch 2` and on, or `--all`) and check the video's own files against every line; read a line's detail with `yt rules show <id>` only when you need it. Write `rules/packaging.json` (one entry per id: pass, fail, na or waived, the reason, a timeline time where it applies). End the report with `yt rules summary packaging`: what failed, in three groups. A failed YouTuber rule gets fixed, or the owner waives it in their words (verdict waived). A failed YouTuber note or our-data rule is a note.

1. **Title.** It is one of the candidates in `packaging/candidates.json` (the owner's pick, or another from the list). A new title goes into the list first and must pass `yt packaging candidates`; the final check fails on a title that is not on it. Under 60 characters. Name the build and the constraint, use a searchable noun, no overclaims ("perfectly", "first try", "fully automated"). A model name is fine when that model does the work on screen. For a close call, run a bakeoff and give one pick with one reason.
2. **Thumbnail.** The picked thumbnail idea in `candidates.json`; its `words` become `thumbnailText` (the check warns when the text is none of the candidates' words). 1280x720, only pixels from the real work, 3 to 5 words, dark base, one bright subject. Put the words in `thumbnailText` (an empty string when there are none). The check reads the text off the image too, and fails on any word there that `thumbnailText` does not list.
3. **Description.** Plain words, in `description.md`. No AI-use disclosure sentence. A recording gap goes here once if the voice does not say it.
4. **Chapters.** `yt packaging chapters` prints a chapter per scene by timeline time. With the owner's yes, `yt packaging chapters --write` puts them in `upload.json`. Paste the same lines into `description.md`: the platform reads chapters from the description, and the check fails when they are not there. A scene under 10 s is named; merge it or give it time.
5. **Pinned question.** One question about the artifact that "nice video" can't answer.
6. **Synthetic content.** Ask the owner how they answer the platform's synthetic or altered content question, and write their answer (`yes` or `no`) and their reason in their words into `synthetic`. Never pick it for them. It is "yes" only for realistic AI-made media a viewer could take for real (a line in the cloned voice, a photo-real generated clip or picture); the check warns about every beat marked `synthetic` in the cut list, and fails on "no" while any beat is marked. Stylized pictures and the things the agents built are "no".
7. **Check.** Export into `<output>/export/` and run `yt export check` first (docs/how-to/check-the-final-mix.md); packaging fails without a fresh passing one. Then `yt packaging check`. Fix every problem it names and run it again. Show the phone-size thumbnail it writes, next to the top thumbnails from `hook/outliers/outliers.json` at the same size, and judge it there (R12, R88). `yt packaging glance` builds that strip for the candidates (`docs/how-to/write-packaging-candidates.md`). This only reads.

Drafts the owner will paste go in a plain fenced block. Agents never publish or post. When the check passes, the owner uploads, or on the owner's yes for this video you upload it as Private: show `yt youtube upload-private --preview`, then run it with `--yes`.
