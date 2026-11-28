// The yes for one change on the live channel: a y/N typed on a terminal, or --yes, which answers for the owner (owner
// 2026-11-29: "i want auto yes and full programmatic managing"). With neither (a pipe, an agent's shell) it is refused.
import readline from 'node:readline'

export const NO_TTY = 'this changes the live channel, so it asks for a typed yes on a terminal, and there is none here: add --yes to make the change without asking, or --preview to see it without sending it'

export function confirm({ stdin = process.stdin, stdout = process.stdout, question = 'Make this change on YouTube? [y/N] ' } = {}) {
  if (!stdin.isTTY) return Promise.reject(new Error(NO_TTY))
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: stdin, output: stdout, terminal: false })
    let answered = false
    rl.question(question, (a) => {
      answered = true
      rl.close()
      resolve(/^(y|yes)$/i.test(String(a).trim()))
    })
    rl.on('close', () => {
      if (!answered) resolve(false)
    })
  })
}

/**
 * One change: prints its lines, then with preview stops there (no terminal, no prompt, nothing sent); with yes it applies
 * at once; otherwise it needs a terminal and the owner's typed yes before apply(). Returns 'preview', 'no' or 'done'.
 */
export async function runChange(plan, { preview, yes = false, isTTY = process.stdin.isTTY, ask = confirm, log = console.log }) {
  plan.lines.forEach((l) => log(l))
  if (preview) {
    log('preview only: nothing was sent')
    return 'preview'
  }
  if (!yes && !isTTY) throw new Error(`${NO_TTY}. Nothing was changed.`)
  if (!yes && !(await ask())) {
    log('not changed')
    return 'no'
  }
  await plan.apply()
  log('done')
  return 'done'
}
