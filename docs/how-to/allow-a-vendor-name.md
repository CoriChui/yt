# Allow the vendor name in one video

The rule that keeps the agent runtime's and its maker's product name out of committed files is for the owner's software repos. A video that names an entry after that product can turn it off for itself. Only the owner writes this, from their own words, in the video's own `video.json`:

```
"privacy": { "allowVendorName": { "why": "<the owner's words>", "date": "YYYY-MM-DD" } }
```

With it, `yt doctor` (outward text), the commit hook and the QA leak scan let the name through in that video's tracked files and renders, and each prints one line saying the exception is on, with the why. The instructions file name, secrets and privacy words stay blocked. It does nothing in the foundation repo, and it is read from the video's own `video.json` only. The packaging rule for the title, description and thumbnail is separate (`packaging.allowModelName`, see use-the-youtube-api.md).
