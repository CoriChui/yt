# Procedures as skills

Goal: a fresh video session follows the editing methods without the owner typing a slash command. A slash command only runs when typed, so an agent that was never told misses the method. A skill loads on its own when its description matches the task.

Agreed with the owner on 2026-11-18: sort the commands into three groups and move procedures into skills.

## The sort

Procedure (becomes a skill, same name, so `/yt:<name>` still works when typed):

- build: one editing round, steps an agent follows every time the owner gives notes.
- paper-edit: how the storyboard and paper edit are made and the notes taken. The owner's yes is a step inside it, and the skill stops there.
- moments: mining a recording, mechanical steps after `yt rec stop`.
- record-prep: getting OBS, windows and tests ready. The owner types the on-camera commands.
- voiceover: the voice chain from script to captions. The owner records and says yes to every write.
- music: proposing tracks. It never picks.
- sfx: proposing sound effects. It never picks.
- shorts: drafting a Short with the kit. Its nine owner gates stay in the body.
- start: scaffolding a folder from a pitch. Asks before every choice.
- after-publish: taking the 48 h and 7 d readings. Config changes only on a yes.

Owner gate (stays a slash command, `disable-model-invocation: true`):

- idea: the owner picks the idea.
- hook: the owner picks the hook.
- candidates: the owner picks the title and thumbnail.
- packaging: the owner answers the synthetic content question and approves the packaging.
- memes: `--apply` is the owner's yes for every suggested meme.
- verdict: records the owner's verdict on a pitch.
- shipped: links the upload the owner made.

Check (mechanical): no command is a check. Checks stay in `yt` and the hooks. A skill never replaces one and never waives one.

## Rules

- Skill name equals the old command name. `argument-hint` stays in the frontmatter and `$ARGUMENTS` stays in the body, so typing `/yt:<name> <args>` behaves as before.
- The description says when to use it, in the form of the other skills: "Use in a yt video folder when ...". A skill never has `disable-model-invocation`.
- A skill that reaches an owner gate stops and asks, or tells the owner which gate command to run (`/yt:hook`, `/yt:candidates`, `/yt:memes`, `/yt:shipped`). It never runs past the gate.
- A name is a command or a skill, never both. The command file is deleted in the same commit that adds the skill.
- Every rule and gate in AGENTS.md keeps its meaning. Nothing in the moved text gets weaker.
- Moved text has no em-dashes and names no vendor.
- Every reference moves with it: docs, tests, the error texts that name `commands/shorts.md`, the doc that explains the plugin layout.
