import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { cutStamp, writeStamp, PREVIEW_CLOCK } from '../../roughcut/lib/stamp.mjs'

for (const mode of ['codex', 'fallback', 'fallback-read']) test(`full QA run: ${mode}`, () => {
  const dir = mkdtempSync(join(tmpdir(), 'qa-e2e-'))
  try {
    const output = join(dir, 'output'), preview = join(output, 'preview', 'cut.mp4')
    mkdirSync(join(output, 'preview'), { recursive: true })
    const raw = { fps: 30, width: 1920, height: 1080, beats: [{ label: 'One', placeholder: 3 }] }
    writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'qa-test', title: 'Test', pitch: { id: 'test' }, paths: { output } }))
    writeFileSync(join(dir, 'cut.json'), JSON.stringify(raw))
    writeFileSync(preview, '')
    writeStamp(preview, cutStamp(raw, { fps: 30 }), { clock: PREVIEW_CLOCK })
    const stub = (name, body) => { const file = join(dir, name); writeFileSync(file, `#!/usr/bin/env node\n${body}\n`, { mode: 0o755 }); return file }
    const yt = stub('yt', `process.exit(0)`)
    const ffmpeg = stub('ffmpeg', `require('fs').writeFileSync(process.argv.at(-1), 'frame')`)
    const policy = stub('policy', `const r=require('child_process').spawnSync(process.argv[4],process.argv.slice(5),{stdio:'inherit'});process.exit(r.status??1)`)
    const codex = stub('codex', `if(process.env.QA_MODE!=='codex') process.exit(1); let s='';process.stdin.on('data',c=>s+=c);process.stdin.on('end',()=>{const p=JSON.parse(s.slice(s.lastIndexOf('\\n{')+1));const v=p.rules.map(r=>({id:r.id,verdict:'pass',frame:p.frames[0].name,reason:'clear'}));console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:JSON.stringify({verdicts:v})}}));console.log(JSON.stringify({type:'turn.completed'}))})`)
    const fallback = stub('default', `if(process.argv.includes('--help')) { if(process.env.QA_MODE==='fallback-read') console.log('--add-dir --allowed-tools'); process.exit(0) } let s='';process.stdin.on('data',c=>s+=c);process.stdin.on('end',()=>{const p=JSON.parse(s);const v=p.rules.map((r,i)=>({id:r.id,verdict:'pass',frame:process.env.QA_MODE==='fallback-read'?p.frames[0].name:null,needsFrame:i!==0,reason:'clear'}));console.log(JSON.stringify({result:JSON.stringify({verdicts:v})}))})`)
    const env = { ...process.env, YT_QA_YT: yt, YT_QA_FFMPEG: ffmpeg, YT_QA_TASKPOLICY: policy, YT_CODEX_BIN: codex, YT_MODEL_BIN: fallback, YT_MODELS_STATE: join(dir, 'state.json'), CODEX_HOME: join(dir, 'codex-home'), QA_MODE: mode }
    const result = spawnSync(process.execPath, [resolve('tools/qa/qa.mjs'), 'run', '--video', dir, '--from', '1', '--to', '2'], { env, encoding: 'utf8' })
    assert.ok([0, 1].includes(result.status), result.stderr)
    assert.ok(existsSync(join(dir, 'qa')), result.stderr)
    const files = readdirSync(join(dir, 'qa'))
    assert.equal(files.length, 1, result.stderr)
    const report = JSON.parse(readFileSync(join(dir, 'qa', files[0])))
    assert.deepEqual(report.frames.map(f => f.time), [1, 1.25, 1.5, 1.75, 1.967])
    assert.equal(report.backend, mode === 'codex' ? 'codex' : 'default', result.stderr)
    assert.equal(report.verdicts[0].verdict, 'pass')
    if (mode === 'fallback') assert.equal(report.verdicts[1].reason, 'not judged: no frame access')
    else assert.ok(report.verdicts.every(v => v.verdict === 'pass'))
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
