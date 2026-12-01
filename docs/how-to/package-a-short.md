# Package a Short

A Short has its own packaging file, `shorts/<name>/packaging.json`, next to its `cut.json`. The long video's `packaging/upload.json` is never read for a Short, and a Short has no thumbnail, chapters or pinned question. The schema is `schema/short-packaging.schema.json`. Code: `tools/packaging/lib/short.mjs`.

```json
{
  "title": "I Gave Orion One Prompt: Build a Harbour Town",
  "intro": ["Orion built a whole harbour town from one sentence."],
  "credits": ["Footage: Pexels creators"],
  "link": "https://youtu.be/abc123",
  "hashtags": ["#AI", "#Orion", "#Shorts"],
  "synthetic": { "answer": "no", "why": "All real footage." },
  "reels": { "coverAt": 1.5, "handle": "agent_devlog" },
  "tiktok": { "handle": "agent_devlog" }
}
```

`credits`, `reels` and `tiktok` are optional. The description the platform shows is the intro lines, the credits, the link, then the hashtags, each group after a blank line. `yt packaging check` prints it.

## Why this shape

The owner checked 38 similar Shorts (2026-11-30). The top ones open with one or two plain lines naming the model and what it built, then a link and 3 to 6 hashtags. A dates line is not part of it ("why do we need this"). The counts are config `packaging.short` (`introLinesMax` 2, `hashtagsMin` 3, `hashtagsMax` 6, `titleMax` 60).

## Check it

```
yt packaging check shorts/<name>/cut.json
```

With no argument it also works from inside `shorts/<name>/`. It holds the Short to the same text rules as the long video's packaging: no private word (`packaging.privacyWordsFile`), no em-dash, no stock phrase, in the title, every intro and credit line and every hashtag. Model and vendor names are fine. On top of that:

- the title is not empty and within `packaging.short.titleMax`; a shouting word or an exclamation mark is a warning
- one or two intro lines, none empty, none a dates line
- the link is an https address
- 3 to 6 hashtags, each `#` then letters, digits or underscores, no repeats (ignoring case)
- an answer to the synthetic question (`yes` or `no`, with `why`). A beat of the Short's cut marked `synthetic` prints the warning to tick "Altered or synthetic content" at upload, and the answer `no` against such a beat fails
- a key the schema does not know, or a wrong type, is named

It needs no thumbnail, no chapters and no export record, and it writes nothing. The owner uploads, or an agent does as Private on the owner's yes (`yt youtube upload-private shorts/<name>/cut.json`, which does need a passing export check). The Reel for Instagram and the TikTok post are made from the same file: [post-a-reel.md](post-a-reel.md).
