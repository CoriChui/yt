# Hold the script together after the picks

Lines picked one at a time can each be good and still not make one talk. After the picks, one or two passes over all the lines fix that. A pass only proposes. The owner answers every changed line, and nothing is written before that. Lines mode only.

The steps come after the picks (`draft-the-voice.md`) and before the booth.

## 1. Read it as one talk

```
yt voice talk
```

It writes every line in order to `<output>/audio/voice-talk.md`, and warns about scripted words, other names for a thing, and the same opener (but, so, also) in lines close to each other.

## 2. The talk pass

Send `yt:script-writer` with "a talk pass" in the brief. It writes `voice-pass.json` (`schema/voice-pass.schema.json`, `"kind": "talk"`). Lines join by what happens: what one line ends on is what the next starts from. They don't join by a link word, by announcing the next step or by a wrap-up at the end. What sounds scripted to one owner is fine for another, so the list is the channel's: `speech.scripted` in its `config.json`, regular expressions. With no list, nothing is marked.

## 3. The consistency pass

This pass is not yet proven on a recording.

It runs after the picks, on all lines in order, as `"kind": "consistency"`. It fixes what picking one line at a time broke: a thing that has two names, a line that points at something another line no longer says, the same fact said twice, an opener repeated. It makes the smallest word change that works. The owner's own words and lines marked as theirs come last. What only the owner or the picture can settle goes in `open`, as a question, and not into a line.

## 4. The owner answers

```
yt voice pass check                  # what does not fit the lines as they are now
yt voice pass                        # a page on this Mac: each changed line before and after
yt voice pass yes --words "..."      # or a yes to all the open ones, in the owner's words
yt voice pass apply                  # what would be written
yt voice pass apply --write          # voice-draft.json and cut.json
```

On the page the owner takes the new line, edits it or keeps the old one. A line with no answer stays. Never answer there for the owner. A pass written against lines that changed since is refused, line by line. Each applied pass is added to `voice-passes.jsonl`. When an approved list exists, `apply` prints the entries `voice-changes.json` needs (`approve-voice-lines.md`).

## 5. One name per thing

`voice.terms` in `video.json`:

```json
"voice": { "terms": [ { "say": "the special attack", "not": ["the ult"], "thing": true } ] }
```

Use the plain name a viewer would use. Lint, the talk and the pick page warn on a name under `not`. With `thing: true`, a line that says the name needs it in its picture: in the beat's label, scene, note, `held`, `about`, `verify` or `namesShown`. It reads those words and not the pixels, so a warning means "look".

To change a word everywhere:

```
yt voice swap "the ult" "the special attack"
```

It makes a pass with every line that has the word, before and after, and changes nothing. The owner says yes, then `apply --write` as above. Whole words only.

## 6. Read it aloud

The owner reads the whole talk aloud before the lines count as final. Record their words:

```
yt voice talk --aloud "<what they said>"
```

Change a line afterwards and the record no longer matches. The booth then prints a warning and starts anyway. Run `--aloud` only when the owner said they read it.

## Limits

No check hears whether a line sounds like the owner. The scripted list only knows its own expressions, and an expression can hit a good line.
