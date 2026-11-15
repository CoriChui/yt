// Reads a secret from the macOS Keychain at call time. Secrets never go into
// files, flags or logs, and errors never include the value.
// A null account looks the item up by its service only (an item saved without -a).
import { execFileSync } from 'node:child_process'

export function keychainSecret({ service, account }, exec = execFileSync) {
  const byAccount = account != null && account !== ''
  try {
    const out = exec('security', ['find-generic-password', '-s', service, ...(byAccount ? ['-a', account] : []), '-w'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    return String(out).replace(/\n$/, '')
  } catch {
    throw new Error(`no secret in the Keychain for service ${service}${byAccount ? `, account ${account}` : ''}`)
  }
}
