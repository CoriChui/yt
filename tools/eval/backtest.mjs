#!/usr/bin/env node
// Critic backtest: node tools/eval/backtest.mjs <answer.json> <output.json> [<answer.json> <output.json> ...]
// One pair per video. Score a second read of the same video in its own call, or its dips count twice.
import { readFileSync } from 'node:fs'

import { scoreBacktest, totalBacktest } from './lib/backtest.mjs'

const args = process.argv.slice(2)
if (!args.length || args.length % 2) {
  console.error('usage: backtest.mjs <answer.json> <output.json> [...]')
  process.exit(2)
}
const read = (f) => JSON.parse(readFileSync(f, 'utf8'))
const results = []
for (let i = 0; i < args.length; i += 2) {
  const r = scoreBacktest(read(args[i]), read(args[i + 1]))
  if (!r) {
    console.error(`${args[i + 1]}: no usable beat scores`)
    process.exit(1)
  }
  results.push(r)
  console.log(`${r.video}: ${r.weakest.hits} of ${r.dips} dips in the ${r.weakest.n} weakest beats (a random pick: ${r.weakest.chance}); ${r.leaves.hits} in the ${r.leaves.n} leave beats (random: ${r.leaves.chance}); mean place ${r.rank} (0 weakest, 0.5 random)${r.unscored ? `; ${r.unscored} beats not scored` : ''}`)
  for (const d of r.rows) console.log(`  ${d.at} beats ${d.beats.join(', ') || 'none'}: weakest ${d.hit.toFixed(2)}, leave ${d.left}`)
}
const t = totalBacktest(results)
console.log(`all: ${t.weakest.hits} of ${t.dips} (random ${t.weakest.chance}); leaves ${t.leaves.hits} (random ${t.leaves.chance})`)
console.log(t.enough ? 'enough data to read' : `too little data to conclude anything: ${t.why.join('; ')}`)
