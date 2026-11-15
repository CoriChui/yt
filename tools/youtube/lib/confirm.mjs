// The owner's yes for one change on the live channel: a y/N typed on a terminal. There is no flag or env var that
// answers for them, and with no terminal (a pipe, an agent's shell) the change is refused.
import readline from 'node:readline'

export const NO_TTY = 'this changes the live channel, so it asks for a typed yes on a terminal; run it yourself in a terminal, not through a pipe or an agent'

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
