// The owner's yes for one change on the live channel: a y/N typed on a terminal. There is no flag or env var that
// answers for them, and with no terminal (a pipe, an agent's shell) the change is refused.
import readline from 'node:readline'

export const NO_TTY = 'this changes the live channel, so it asks for a typed yes on a terminal: the owner runs it in their own terminal (a `!` line in an agent session has no terminal). --preview shows the change without sending it'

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
 * One change: prints its lines, then with preview stops there (no terminal, no prompt, nothing sent); otherwise it needs a
 * terminal and the owner's typed yes before apply(). Returns 'preview', 'no' or 'done'.
 */
export async function runChange(plan, { preview, isTTY = process.stdin.isTTY, ask = confirm, log = console.log }) {
  plan.lines.forEach((l) => log(l))
  if (preview) {
    log('preview only: nothing was sent')
    return 'preview'
  }
  if (!isTTY) throw new Error(`${NO_TTY}. Nothing was changed.`)
  if (!(await ask())) {
    log('not changed')
    return 'no'
  }
  await plan.apply()
  log('done')
  return 'done'
}
