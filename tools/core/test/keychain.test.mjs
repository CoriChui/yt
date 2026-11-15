import { test } from 'node:test'
import assert from 'node:assert/strict'
import { keychainSecret } from '../lib/keychain.mjs'

test('keychainSecret passes service and account as args, no shell', () => {
  const calls = []
  const exec = (cmd, args, opts) => { calls.push({ cmd, args, opts }); return 'pw\n' }
  assert.equal(keychainSecret({ service: 'obs-websocket', account: 'my video' }, exec), 'pw')
  assert.equal(calls[0].cmd, 'security')
  assert.deepEqual(calls[0].args, ['find-generic-password', '-s', 'obs-websocket', '-a', 'my video', '-w'])
  assert.notEqual(calls[0].opts?.shell, true)
})

test('keychainSecret error names service and account, not a value', () => {
  const exec = () => { const e = new Error('security: SecKeychainSearchCopyNext: The specified item could not be found'); e.status = 44; throw e }
  assert.throws(() => keychainSecret({ service: 'obs-websocket', account: 'acct' }, exec),
    { message: 'no secret in the Keychain for service obs-websocket, account acct' })
})

test('keychainSecret leaves out -a when the account is null (an item saved with a service only)', () => {
  const calls = []
  const exec = (cmd, args) => { calls.push(args); return 'pw\n' }
  assert.equal(keychainSecret({ service: 'elevenlabs-api-key', account: null }, exec), 'pw')
  assert.deepEqual(calls[0], ['find-generic-password', '-s', 'elevenlabs-api-key', '-w'])
  assert.throws(() => keychainSecret({ service: 'svc', account: null }, () => { throw new Error('x') }),
    { message: 'no secret in the Keychain for service svc' })
})

test('keychainStore sends the value on stdin to security -i, never on the command line', async () => {
  const { keychainStore } = await import('../lib/keychain.mjs')
  const calls = []
  const exec = (cmd, args, opts) => { calls.push({ cmd, args, opts }); return '' }
  keychainStore({ service: 'youtube-oauth-token', account: 'agentdevlog' }, '1//abc-DEF_ghi.jkl', exec)
  assert.equal(calls[0].cmd, 'security')
  assert.deepEqual(calls[0].args, ['-i'])
  assert.equal(calls[0].opts.input, 'add-generic-password -U -s "youtube-oauth-token" -a "agentdevlog" -w "1//abc-DEF_ghi.jkl"\n')
})

test('keychainStore refuses a value or name that could break out of the quotes, and errors carry no value', async () => {
  const { keychainStore } = await import('../lib/keychain.mjs')
  const exec = () => ''
  for (const bad of ['zz"q', 'zz\\q', 'zz q', 'zz\nq', '']) {
    assert.throws(() => keychainStore({ service: 's', account: 'a' }, bad, exec), (e) => !e.message.includes('zz'))
  }
  assert.throws(() => keychainStore({ service: 's"', account: 'a' }, 'v', exec), /service/)
  assert.throws(() => keychainStore({ service: 's', account: 'a' }, 'secret1', () => { throw new Error('boom secret1') }),
    { message: 'could not store the secret in the Keychain (service s, account a)' })
})
