# Allow the vendor name in one video

The rule that keeps the agent runtime's and its maker's product name out of commits (commit messages and committed files) is for the owner's software repos. It applies to commits only: renders, the QA leak scan and `yt doctor`'s outward text let the name through in a video folder with no exception. A video whose committed files name an entry after that product can turn the commit rule off for itself. Only the owner writes this, from their own words, in the video's own `video.json`:

```
"privacy": { "allowVendorName": { "why": "<the owner's words>", "date": "YYYY-MM-DD" } }
```

With it, the commit hook lets the name through in that video's commit messages and committed files, and `yt doctor` skips the tracked file names that carry it, printing one line saying the exception is on, with the why. The instructions file name, secrets and privacy words stay blocked everywhere. It does nothing in the foundation repo, and it is read from the video's own `video.json` only. The packaging rule for the title, description and thumbnail is separate (`packaging.allowModelName`, see use-the-youtube-api.md).
