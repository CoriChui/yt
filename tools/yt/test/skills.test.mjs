import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'

const skillsDir = join(FOUNDATION_ROOT, 'skills')
const skills = readdirSync(skillsDir, { withFileTypes: true })
  .filter(d => d.isDirectory())
  .map(d => ({ dir: d.name, text: readFileSync(join(skillsDir, d.name, 'SKILL.md'), 'utf8') }))

function frontmatter(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---\n/)
  if (!m) return null
  return Object.fromEntries(m[1].split('\n').map(l => l.match(/^([\w-]+):\s*(.*)$/)).filter(Boolean).map(x => [x[1], x[2]]))
}

const recipes = execFileSync(join(FOUNDATION_ROOT, 'scout', 'bin', 'scout'), ['--summary'], { encoding: 'utf8' }).trim().split(/\s+/)

// Recipes that send messages or run unattended. No skill may call them.
const NEVER = ['dev', 'once', 'digest', 'weekly']

test('the scout skills exist', () => {
  const names = skills.map(s => s.dir)
  for (const n of ['scout', 'outliers', 'check-idea', 'verdict', 'suggest', 'made', 'shipped']) assert.ok(names.includes(n), `missing skills/${n}`)
})

for (const { dir, text } of skills) {
  test(`skills/${dir} has name, description and is typed only`, () => {
    const fm = frontmatter(text)
    assert.ok(fm, 'no frontmatter')
    assert.equal(fm.name, dir)
    assert.ok(fm.description && fm.description.length > 10, 'description missing')
    assert.equal(fm['disable-model-invocation'], 'true')
  })

  test(`skills/${dir} only names scout recipes that exist`, () => {
    for (const [, recipe] of text.matchAll(/yt scout ([a-z][\w-]*)/g)) {
      assert.ok(recipes.includes(recipe), `yt scout ${recipe} is not a scout recipe`)
      assert.ok(!NEVER.includes(recipe), `yt scout ${recipe} must not be called from a skill`)
    }
  })
}
