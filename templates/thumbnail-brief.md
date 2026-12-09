<!--
The master prompt for the image tool (yt packaging thumbgen). Copy it into the round's folder, fill every {{slot}} from the
record (the scratchpad, the logs, the owner's words), delete what does not apply, and delete this comment. How to use it:
docs/how-to/make-the-thumbnail.md. It was built from the briefs and fix rounds of 2026-12-09; the fix-round sections at the
end are the notes that round needed, kept so a new video can start from them.
-->
# Thumbnail brief: {{video slug}}, round {{n}}

Make THREE YouTube thumbnails, each 1280x720 PNG, saved in this folder as `{{name}}-a.png`, `{{name}}-b.png` and `{{name}}-c.png`. First read `{{guide file}}` in full: it is the guide the owner wants followed, every part of it (time, psychology, design with contents, composition and contrast, the three tests, and three truly different variations). Write your notes for each part, for each version, to `notes.md`.

## The video

Title (the owner's pick or lean): "{{title}}". The thumbnail must not repeat the title's words.

{{Two or three sentences of what really happened, from the record: who did what, the result, the one odd thing. Only facts on the record.}}

The moment (real, reference 1): {{when, from the log: round, game time, file and second}}. {{What is in that frame, plainly: the hero, what threatens it, what is about to happen.}}

## The owner's concept (build this, three ways)

- Main character: {{the hero}}. {{What it is doing.}} Make the strange act obvious at phone size: {{how to exaggerate it so it reads at 168x94}}. Keep it in {{the look of the source, for a game "the game's own art look"}}, NOT photo-real.
- {{The supporting characters, one line each, and what each adds.}}
- {{Any effects that are really in the moment, such as fire or muzzle flash.}}
- Leave a clear empty area {{where}} for the real {{logo}}: it is composited there afterwards, about {{w}} px wide and {{h}} px tall on the 1280x720 canvas. Do not draw any title lettering yourself.
- Leave a clean flat area {{on the hero}} and {{on the other side}}, at the same height and mirrored, for the round mark badges ({{model A}} and {{model B}}). They are composited afterwards. Do NOT draw any icons, marks, faces or badges yourself.
- Hierarchy: {{the hero}} is the hero (brightest, sharpest, most saturated, {{centre or a third}}). Nothing outranks it.
- Every element has a purpose. Leave out anything that does not serve the gap ({{the gap's question}}).

## Colours and contrast (the guide's three kinds plus the feed)

- Luminosity: {{the grade: darker towards the edges with a soft vignette}}. The hero is the one brightest area, lit by {{the light source}}.
- Saturation: keep the real colours of the place ({{for a game, its real terrain colours and texture, from reference 1}}). Do NOT grey them out: make the hero the strongest by light, and keep the ground only a little less saturated than the hero.
- Hue: {{model A}} is {{colour A}}, {{model B}} is {{colour B}}. These colours mean the two sides across the whole video, so use them for nothing else.
- Depth: the hero is the element closest to the camera, or the sharpest. A big foreground object is pushed back: darker, slightly out of focus, partly cut off by the frame edge.
- Against the feed: references {{k to m}} are thumbnails from the same search. {{What they look like: bright, busy, which colours.}} Go {{simpler, darker, the other colour}}, with one lit object, so ours stands out.

## The three versions

Make them really different (the guide: not a T-shirt colour change). Vary the curiosity gap, the scroll stopper and the composition: {{for example the camera angle, how far the act has gone, centred against rule of thirds}}. Write for each which curiosity gap and which one or two scroll stoppers it uses.

## Truth limits

- The event is real; only the drawing is exaggerated. Do not add {{what must not appear: extra units, other buildings, a winner or a score}}.
- Any number or word you were asked to show must be true at that moment.
- No human face, no photo-real people.

## Tests (do them on each version and fix before you finish)

1. Clarity: make a 168x94 copy with sips. Can you tell, without straining, {{what must read: the act, the empty logo area, the badge areas}}? If not, fix it.
2. Contrast: put all three next to references {{k to m}} at 320x180 in one strip (`checks/feed.png`). Does each stand out? If not, fix it.
3. Glance: write what a stranger would say after 2 seconds for each. If it is not "{{the one sentence the viewer should get}}", fix it.

## References (attached in this order)

1. The real frame, {{when}}: {{what it shows}}.
{{2. to n.}} Thumbnails from the same search.

<!--
Fix-round notes, from 2026-12-09. Paste the ones the owner's notes call for into a fix-round brief (fix-round.md), say
"Apply these to all three versions, keep everything else in brief.md, save over the same file names, add what you changed
to notes.md", and run yt packaging thumbgen fix-round.md --ref <each current version> --ref <the real frame>.

- Depth hierarchy: the big foreground object is closer than the hero, so push it back: darker, slightly out of focus,
  partly cut off by the frame edge. The hero stays the sharpest, brightest, most saturated thing.
- Blur: focus blur as a tool. The hero sharp, the foreground object and the far background soft.
- Reaction: a moment thumbnail is the moment right before a powerful reaction. With no faces in the source, give the
  reaction to the marks (one calm, one surprised), simple and readable at 168x94, in one version; none in another.
- Every element has a purpose: remove {{what does not serve the gap}}.
- The hero must stay recognisably {{the real object}} from reference 1: {{its parts}}. Right now it reads as a generic one.
- The look of the place: bring back the real {{terrain}} from reference 1 in its real colours and texture. Do NOT grey it
  out. Keep the hero the hero with light: darken the ground a little, add a soft vignette, keep the ground slightly less
  saturated than the hero, but still clearly {{its colours}}.

Mark rounds (only when the image tool drew the marks; better: leave the areas empty and composite the real marks with
yt packaging compose):
- Each mark on its own high-contrast badge: the mark on a round disc with a thick dark outline, a faint glow in the
  side's colour, about 1.3 to 1.6 times its current size, flat-on, crisp edges. The two badges are the clearest shapes
  after the hero. Change only the badges; keep everything else and the logo area clear.
-->
