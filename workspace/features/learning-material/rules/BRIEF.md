# Brief: extract rules from how-to-YouTube transcripts

Goal: pull every concrete, usable rule about making YouTube videos out of a set of transcripts, with who said it and where, so a later step can find which rules repeat across creators.

Inputs: transcripts in `transcripts/<video id>.md` (this folder). Each starts with title, channel, date and link. Timestamps in brackets. Auto captions get names and numbers wrong; fix obvious mishearings, never invent a number.

Work one transcript at a time. After each one, append its rules to your notes file right away, so nothing is lost if your context runs long. Read each transcript fully (in parts if needed); don't skim only the start.

What counts as a rule: a specific, actionable claim about ideas, titles, thumbnails, hooks, scripts, story, pacing, editing, retention, Shorts, series, analytics, upload habits, the algorithm, or running a channel. Skip pep talk, sponsor reads, course pitches and vague advice ("be authentic") unless it comes with a concrete how.

Format, one block per rule:

```
- RULE: <one plain sentence, imperative>
  TOPIC: idea | title | thumbnail | hook | script-story | pacing-editing | retention | shorts | series | analytics-testing | algorithm | channel-strategy | other
  WHO: <speaker, channel>, <video id> [m:ss]
  QUOTE: "<their words, 25 words max>"
  BACKING: data-shown | named-example | own-experience | opinion
  FORMAT: long | shorts | both
  FITS-US: yes | partly | no, <a few words why>
```

"Us" is a new, small, English, faceless channel: screen-recorded devlogs of AI coding agents building games and tools, motion-designed graphics, voice-over by a non-native English speaker, long videos plus Shorts. No face on camera ever.

Also note at the end of your file: rules where creators in your set disagree, and any claim about the algorithm that YouTube staff (Creator Insider, Todd Beaupré, Rene Ritchie) contradict or confirm.

Writing: plain short sentences, no em-dashes. Never write the name of the AI vendor or its model in your file (titles and quotes included; write "an AI tool" instead).

Report back in under 10 lines: transcripts done, number of rules, the 5 strongest rules (with WHO), anything you could not read.
