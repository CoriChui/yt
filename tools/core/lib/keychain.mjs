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

const SAFE = /^[^\s"\\]+$/

/**
 * Stores a secret in the Keychain (add or update). The value goes on stdin to `security -i`, so it never shows in the
 * process list. A value or name with whitespace, a quote or a backslash is refused; no error carries the value.
 */
export function keychainStore({ service, account }, value, exec = execFileSync) {
  if (!SAFE.test(service ?? '') || !SAFE.test(account ?? '')) throw new Error('the Keychain service and account must be plain words')
  if (typeof value !== 'string' || !SAFE.test(value)) throw new Error('refused to store the secret: it is empty or has a space, a quote or a backslash')
  try {
    exec('security', ['-i'], { input: `add-generic-password -U -s "${service}" -a "${account}" -w "${value}"\n`, stdio: ['pipe', 'ignore', 'ignore'] })
  } catch {
    throw new Error(`could not store the secret in the Keychain (service ${service}, account ${account})`)
  }
}

/**
 * True when the Keychain holds the item. It asks for the item without `-w`, so the secret itself is never read or returned.
 * A null account looks the item up by service only.
 */
export function keychainHas({ service, account }, exec = execFileSync) {
  const byAccount = account != null && account !== ''
  try {
    exec('security', ['find-generic-password', '-s', service, ...(byAccount ? ['-a', account] : [])], { stdio: ['ignore', 'ignore', 'ignore'] })
    return true
  } catch {
    return false
  }
}
