import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { actsAs, agentFile, startNote, STAGE_OF, stopCheck } from '../lib/agent-files.mjs'
import { readState, writeState } from '../lib/state.mjs'
import { folder } from './lib/folder.mjs'

const guard = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'hooks', 'guard.mjs')
const ACTING = 'You are the script writer. Your full instructions are the file /x/video-editing/agents/script-writer.md. Read it first and follow it exactly.'
const PAD = '# Scratchpad\n\n## Log\n\n| time | offset | what | fix | note |\n|---|---|---|---|---|\n| 10:00 | | a | | |\n\n## Decisions\n'

function video(t, { flow = {} } = {}) {
  const f = folder(t)
  f.put('video.json', { slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, capture: 'final', paths: { output: f.output }, ...(flow ? { flow } : {}) })
  f.put('scratchpad.md', PAD)
  // the script writer's verdict file is there, so only the flow's own line is about the agent
  f.put('rules/script.json', [])
  f.env = { ...process.env, YT_PROJECT: '', HOME: f.base, YT_SESSIONS: join(f.base, 'ties') }
  f.run = (event, input = {}) => spawnSync(process.execPath, [guard, event], { input: JSON.stringify({ cwd: f.root, session_id: 's1', ...input }), encoding: 'utf8', env: f.env })
  f.log = (name, { prompt = ACTING, meta = null, effort = null, model = 'x-opus-5' } = {}) => {
    const lines = [{ type: 'user', message: { content: prompt } }, { type: 'assistant', message: { model, content: [] }, ...(effort ? { effort } : {}) }, { type: 'assistant', message: { model: '<synthetic>', content: [] } }]
    f.put(`../agents/${name}.jsonl`, lines.map((l) => JSON.stringify(l)).join('\n') + '\n')
    if (meta) f.put(`../agents/${name}.meta.json`, meta)
    return join(f.root, '..', 'agents', `${name}.jsonl`)
  }
  return f
}

test('every agent file has a model and an effort, and every stage agent has a file', () => {
  for (const name of Object.keys(STAGE_OF)) assert.ok(agentFile(name)?.model && agentFile(name)?.effort, name)
  assert.deepEqual(agentFile('script-writer'), { name: 'script-writer', model: 'opus', effort: 'high', effortMax: null })
  assert.equal(agentFile('nobody'), null)
  assert.equal(agentFile('../AGENTS'), null)
})

test('a prompt that tells its reader to be one of our agents, and one that only names the file', () => {
  assert.equal(actsAs(ACTING), 'script-writer')
  assert.equal(actsAs('Read the brief. Follow agents/sound-designer.md and docs/how-to/pick-music.md.'), 'sound-designer')
  assert.equal(actsAs('Read agents/critic.md and follow it.'), 'critic')
  assert.equal(actsAs('Act as yt:moments-miner for this folder'), 'moments-miner')
  assert.equal(actsAs('Add two lines to agents/editor.md and agents/critic.md'), null)
  assert.equal(actsAs('Review commands/paper-edit.md, agents/editor.md and docs'), null)
  assert.equal(actsAs('You may read the files the brief and agents/critic.md name'), null)
  assert.equal(actsAs(''), null)
})

test('a general agent in one of our roles gets the note; our own type and other prompts get none', () => {
  const line = startNote({ subagent_type: 'general-purpose', prompt: ACTING })
  assert.match(line, /yt:script-writer \(opus, effort high\)/)
  assert.ok(startNote({ prompt: ACTING }))
  assert.equal(startNote({ subagent_type: 'yt:script-writer', prompt: ACTING }), null)
  assert.equal(startNote({ subagent_type: 'general-purpose', prompt: 'find the bug' }), null)
  assert.equal(startNote(undefined), null)
})

test('the start hook adds the note and no decision; off and unrelated it says nothing', (t) => {
  const f = video(t)
  const out = JSON.parse(f.run('pre-agent', { tool_name: 'Agent', tool_input: { subagent_type: 'general-purpose', prompt: ACTING } }).stdout).hookSpecificOutput
  assert.equal(out.hookEventName, 'PreToolUse')
  assert.equal(out.permissionDecision, undefined)
  assert.match(out.additionalContext, /yt:script-writer/)
  assert.equal(f.run('pre-agent', { tool_input: { prompt: 'x' } }).stdout, '')
  assert.equal(video(t, { flow: null }).run('pre-agent', { tool_input: { prompt: ACTING } }).stdout, '')
})

test('script writer at medium: the line, a scratchpad row and the stage marked; at high the mark goes', (t) => {
  const f = video(t)
  const bad = f.log('a1', { meta: { agentType: 'writer', spawnedAgentType: 'general-purpose' } })
  const r = f.run('agent-stop', { agent_type: 'writer', agent_transcript_path: bad, effort: { level: 'medium' } })
  assert.match(JSON.parse(r.stdout).systemMessage, /script-writer ran as a general agent at effort medium; its file says opus, effort high/)
  assert.match(readState(f.root).mismatch.draft.line, /effort medium/)
  assert.match(readFileSync(join(f.root, 'scratchpad.md'), 'utf8'), /agent: script-writer ran/)
  const good = f.log('a2', { meta: { agentType: 'yt:script-writer', effort: 'high' }, prompt: 'write' })
  assert.equal(f.run('agent-stop', { agent_type: 'yt:script-writer', agent_transcript_path: good }).stdout, '')
  assert.deepEqual(readState(f.root).mismatch, {})
})

test('the effort comes from the hook, then the meta, then the log; the model from the log', (t) => {
  const f = video(t)
  const check = (o, input = {}) => stopCheck({ agent_transcript_path: f.log('b', o), ...input })
  const own = { agentType: 'yt:script-writer' }
  assert.equal(check({ meta: { ...own, effort: 'medium' }, effort: 'medium' }, { effort: { level: 'high' } }).ok, true)
  assert.equal(check({ meta: { ...own, effort: 'high' }, effort: 'medium' }).ok, true)
  assert.equal(check({ meta: own, effort: 'medium' }).ok, false)
  const model = check({ meta: own, effort: 'high', model: 'x-sonnet-5' })
  assert.equal(model.ok, false)
  assert.match(model.line, /another model/)
})

test('no effort anywhere: only the type is checked, nothing is marked or cleared', (t) => {
  const f = video(t)
  writeState(f.root, (s) => { s.mismatch.draft = { line: 'older' } })
  assert.equal(f.run('agent-stop', { agent_transcript_path: f.log('c', { meta: { agentType: 'yt:script-writer' } }) }).stdout, '')
  const r = f.run('agent-stop', { agent_transcript_path: f.log('d', { meta: { agentType: 'general-purpose' } }) })
  assert.match(JSON.parse(r.stdout).systemMessage, /nobody could read/)
  assert.equal(readState(f.root).mismatch.draft.line, 'older')
})

test('an agent with no stage is said and marks nothing; one that is none of ours is nothing', (t) => {
  const f = video(t)
  const r = f.run('agent-stop', { agent_transcript_path: f.log('e', { prompt: 'x', meta: { agentType: 'yt:editor' }, model: 'x-sonnet-5', effort: 'xhigh' }) })
  assert.match(JSON.parse(r.stdout).systemMessage, /editor ran at effort xhigh/)
  assert.deepEqual(readState(f.root).mismatch, {})
  assert.equal(f.run('agent-stop', { agent_transcript_path: f.log('g', { prompt: 'find x', meta: { agentType: 'Explore' }, effort: 'low' }) }).stdout, '')
  assert.equal(f.run('agent-stop', { agent_transcript_path: '/nowhere.jsonl' }).stdout, '')
})

test('flow off: nothing from the flow at an agent\'s stop', (t) => {
  const f = video(t, { flow: null })
  assert.equal(f.run('agent-stop', { agent_transcript_path: f.log('h'), effort: { level: 'medium' } }).stdout, '')
})

test('an agent that ends a rules step without its verdict file gets one line, with the flow or without it', (t) => {
  for (const flow of [{}, null]) {
    const f = video(t, { flow })
    const critic = f.log('k', { meta: { agentType: 'yt:critic' }, prompt: 'read the cut', model: 'x-sonnet-5', effort: 'medium' })
    assert.match(JSON.parse(f.run('agent-stop', { agent_transcript_path: critic }).stdout).systemMessage, /the critic ended without writing rules\/build\.json; send it back/)
    f.put('rules/build.json', [])
    assert.equal(f.run('agent-stop', { agent_transcript_path: critic }).stdout, '')
    const judge = f.log('j', { meta: { agentType: 'yt:judge' }, prompt: 'step packaging', effort: 'medium' })
    assert.match(JSON.parse(f.run('agent-stop', { agent_transcript_path: judge }).stdout).systemMessage, /the judge ended without writing judge\/<step>\.json/)
    f.put('judge/packaging.json', {})
    assert.match(JSON.parse(f.run('agent-stop', { agent_transcript_path: judge }).stdout).systemMessage, /without writing rules\/packaging\.json/)
    f.put('rules/packaging.json', [])
    assert.equal(f.run('agent-stop', { agent_transcript_path: judge }).stdout, '')
  }
})

test('the sound designer needs one of its two verdict files; an agent that started after the file was written needs a new one', (t) => {
  const f = video(t, { flow: null })
  const sd = f.log('m', { meta: { agentType: 'yt:sound-designer' }, prompt: 'music', model: 'x-sonnet-5' })
  assert.match(JSON.parse(f.run('agent-stop', { agent_transcript_path: sd }).stdout).systemMessage, /rules\/music\.json or rules\/sfx\.json/)
  f.put('rules/music.json', [])
  assert.equal(f.run('agent-stop', { agent_transcript_path: sd }).stdout, '')
  const later = join(f.root, '..', 'agents', 'later.jsonl')
  f.put('../agents/later.jsonl', JSON.stringify({ type: 'user', timestamp: new Date(Date.now() + 60e3).toISOString(), message: { content: 'x' } }) + '\n')
  f.put('../agents/later.meta.json', { agentType: 'yt:critic' })
  f.put('rules/build.json', [])
  assert.match(JSON.parse(f.run('agent-stop', { agent_transcript_path: later }).stdout).systemMessage, /rules\/build\.json/)
})

test('the new events fail open: a broken config, a broken state, broken input', (t) => {
  const f = video(t)
  f.put('flow/state.json', '{')
  const log = f.log('i')
  for (const event of ['pre-agent', 'agent-stop', 'stop']) {
    const r = f.run(event, { agent_transcript_path: log, effort: { level: 'medium' }, tool_input: { prompt: 'x' } })
    assert.deepEqual([r.status, r.stdout], [0, ''], event)
  }
  f.put('video.json', '{ broken')
  for (const event of ['pre-agent', 'agent-stop', 'stop']) {
    const r = f.run(event, { agent_transcript_path: log, tool_input: { prompt: ACTING } })
    assert.deepEqual([r.status, r.stdout], [0, ''], event)
    assert.deepEqual([spawnSync(process.execPath, [guard, event], { input: '{', encoding: 'utf8', cwd: f.root, env: f.env })].map((x) => [x.status, x.stdout]), [[0, '']])
  }
})

test('a launcher may raise an agent up to its effortMax, never past it', (t) => {
  assert.deepEqual(agentFile('scenario-writer'), { name: 'scenario-writer', model: 'opus', effort: 'high', effortMax: 'xhigh' })
  const f = video(t)
  const up = f.log('s1', { meta: { agentType: 'yt:scenario-writer', effort: 'xhigh' }, prompt: 'draft comedy' })
  assert.equal(f.run('agent-stop', { agent_type: 'yt:scenario-writer', agent_transcript_path: up }).stdout, '')
  const past = f.log('s2', { meta: { agentType: 'yt:scenario-writer', effort: 'max' }, prompt: 'draft comedy' })
  assert.match(JSON.parse(f.run('agent-stop', { agent_type: 'yt:scenario-writer', agent_transcript_path: past }).stdout).systemMessage, /scenario-writer ran at effort max/)
  const checker = f.log('s3', { meta: { agentType: 'yt:scenario-checker', effort: 'xhigh' }, prompt: 'check' })
  assert.match(JSON.parse(f.run('agent-stop', { agent_type: 'yt:scenario-checker', agent_transcript_path: checker }).stdout).systemMessage, /scenario-checker ran at effort xhigh/)
})
