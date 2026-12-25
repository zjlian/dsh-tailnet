import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'

import {
  ensureZeroTierWeb,
  resolveDshCli,
  zeroTierWebArgs,
} from '../../lib/host/autoserve.js'

const interfaces = {
  [`ZeroTier One [aaaaaaaaaaaaaaaa]`]: [{ family: 'IPv4', address: '10.70.1.5', netmask: '255.255.255.0' }],
}

test('autoserve: fixed web args and bundled CLI resolution', () => {
  assert.deepEqual(zeroTierWebArgs('10.70.1.5'), [
    '--profile', 'web', '--no-open', '--host', '10.70.1.5',
    '--port', '3080', '--public-url', 'http://10.70.1.5:3080/', '--trusted-host', '10.70.1.5',
  ])
  const exists = (candidate) => {
    const c = candidate.replace(/\\/g, '/')
    return (c.startsWith('C:/app/resources/') && c.endsWith('runtime/cli/bin/dsh.cmd')) || c === 'D:/custom/dsh.cmd'
  }
  assert.equal(resolveDshCli({ platform: 'win32', env: {}, resourcesPath: 'C:/app/resources', exists }).replace(/\\/g, '/'), 'C:/app/resources/runtime/cli/bin/dsh.cmd')
  assert.equal(resolveDshCli({ platform: 'win32', env: {}, execPath: 'C:/app/DeepSeek Harness.exe', exists }).replace(/\\/g, '/'), 'C:/app/resources/runtime/cli/bin/dsh.cmd')
  assert.equal(resolveDshCli({ platform: 'win32', env: { DSH_TAILNET_DSH_CLI: 'D:/custom/dsh.cmd' }, exists }), 'D:/custom/dsh.cmd')
  assert.equal(resolveDshCli({ platform: 'win32', env: {}, resourcesPath: 'C:/none', execPath: 'C:/none/app.exe', exists }), '')
  assert.equal(resolveDshCli({ platform: 'linux', env: {}, exists: () => true }), '')
})

test('autoserve: reuses an existing listener, prompts only when allowed, and never spawns', async () => {
  const prompts = []
  let spawned = 0
  const result = await ensureZeroTierWeb({
    platform: 'win32',
    env: { DSH_TAILNET_FIREWALL_PROMPT: '0' },
    interfaces,
    probe: async () => true,
    prompt: async (input) => { prompts.push(input) },
    spawn: () => { spawned += 1 },
  })
  assert.deepEqual(result, { started: false, alreadyServing: true, ip: '10.70.1.5' })
  assert.equal(spawned, 0)
  assert.equal(prompts.length, 0)

  // Already-serving still runs the firewall onboarding when prompt env permits.
  const prompts2 = []
  const result2 = await ensureZeroTierWeb({
    platform: 'win32',
    env: { DSH_TAILNET_FIREWALL_PROMPT: '1' },
    interfaces,
    probe: async () => true,
    prompt: async () => { prompts2.push(1) },
  })
  assert.equal(result2.alreadyServing, true)
  assert.equal(prompts2.length, 1)

  // Off Windows / ZeroTier down / autoserve disabled are no-ops.
  assert.deepEqual(await ensureZeroTierWeb({ platform: 'linux' }), { started: false, reason: 'unsupported-platform' })
  assert.deepEqual(await ensureZeroTierWeb({
    platform: 'win32', env: {}, interfaces: { Ethernet: [] }, probe: async () => true, prompt: async () => {},
  }), { started: false, reason: 'zerotier-not-running' })
  const disabled = await ensureZeroTierWeb({
    platform: 'win32', env: { DSH_TAILNET_AUTOSERVE: '0' }, interfaces, probe: async () => false, prompt: async () => {},
  })
  assert.deepEqual(disabled, { started: false, reason: 'autoserve-disabled' })
})

test('autoserve: spawns bundled DSH Web on the ZeroTier address and prompts after it answers', async () => {
  let spawned = null
  let probes = 0
  const prompts = []
  const result = await ensureZeroTierWeb({
    platform: 'win32',
    env: { DSH_HOME: 'C:/Users/test/.dsh' },
    interfaces,
    resourcesPath: 'C:/app/resources',
    exists: (candidate) => candidate.replace(/\\/g, '/').endsWith('runtime/cli/bin/dsh.cmd'),
    probe: async () => { probes += 1; return probes >= 2 },
    prompt: async (input) => { prompts.push(input) },
    attempts: 3,
    intervalMs: 0,
    spawn: (command, options) => {
      spawned = { command, options }
      const child = new EventEmitter()
      child.unref = () => {}
      return child
    },
  })
  assert.equal(result.started, true)
  assert.equal(result.ready, true)
  assert.equal(result.ip, '10.70.1.5')
  assert.equal(spawned.command.includes('runtime/cli/bin/dsh.cmd') || spawned.command.includes('runtime\\cli\\bin\\dsh.cmd'), true)
  assert.equal(spawned.command.includes('--profile web --no-open --host 10.70.1.5 --port 3080'), true)
  assert.equal(spawned.options.env.DSH_HOME, 'C:/Users/test/.dsh')
  assert.equal(spawned.options.windowsHide, true)
  assert.equal(prompts.length, 1)
})
