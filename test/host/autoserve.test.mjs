import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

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
  assert.deepEqual(zeroTierWebArgs('10.70.1.5', 'dsh-tailnet-web').slice(0, 2), ['--profile', 'dsh-tailnet-web'])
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

function desktopProfileFixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-tailnet-autoserve-'))
  t.after(() => fs.rmSync(home, { recursive: true, force: true }))
  const desktop = path.join(home, 'profiles', 'desktop')
  fs.mkdirSync(path.join(desktop, 'node_modules', 'dsh-tailnet'), { recursive: true })
  fs.writeFileSync(path.join(desktop, 'node_modules', 'dsh-tailnet', 'package.json'), JSON.stringify({ name: 'dsh-tailnet', dsh: { bundle: { patch: './cordis.patch.yml' } } }))
  fs.writeFileSync(path.join(desktop, 'package.json'), JSON.stringify({
    name: 'dsh-profile-desktop',
    dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', '@deepseek-ai/dsh-desktop-host', 'dsh-tailnet'] } },
    dependencies: { 'dsh-tailnet': 'link:D:/plugins/dsh-tailnet' },
  }))
  fs.writeFileSync(path.join(desktop, 'cordis.patch.yml'), '- id: agent-default-model\n')
  fs.writeFileSync(path.join(desktop, 'cordis.yml'), 'plugins: {}\n')
  return { home, desktop }
}

test('autoserve: restarts an old bare-web listener with the Desktop-plugin mirror, then reuses it', async (t) => {
  const { home, desktop } = desktopProfileFixture(t)
  const baseOptions = {
    platform: 'win32',
    env: { DSH_HOME: home, DSH_TAILNET_FIREWALL_PROMPT: '0' },
    interfaces,
    resourcesPath: 'C:/app/resources',
    exists: (candidate) => candidate.replace(/\\/g, '/').endsWith('runtime/cli/bin/dsh.cmd'),
    probe: async () => true,
    attempts: 2,
    intervalMs: 0,
  }
  const spawned = []
  const stopped = []
  const spawn = (command, options) => {
    spawned.push({ command, options })
    const child = new EventEmitter()
    child.unref = () => {}
    return child
  }
  const first = await ensureZeroTierWeb({
    ...baseOptions,
    findListener: () => 123,
    readCommandLine: () => 'node dsh --profile web --no-open --host 10.70.1.5 --port 3080',
    stopListener: (pid) => { stopped.push(pid); return true },
    spawn,
  })
  assert.equal(first.started, true)
  assert.equal(first.ready, true)
  assert.deepEqual(stopped, [123])
  assert.equal(spawned.length, 1)
  assert.equal(spawned[0].command.includes('--profile dsh-tailnet-web --no-open --host 10.70.1.5 --port 3080'), true)
  const mirrored = JSON.parse(fs.readFileSync(path.join(home, 'profiles', 'dsh-tailnet-web', 'package.json'), 'utf8'))
  assert.deepEqual(mirrored.dsh.profile.bundles, ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'])

  // Same profile and same desktop plugin stack: reuse without another restart.
  const second = await ensureZeroTierWeb({
    ...baseOptions,
    findListener: () => 456,
    readCommandLine: () => 'node dsh --profile dsh-tailnet-web --no-open --host 10.70.1.5 --port 3080',
    stopListener: (pid) => { stopped.push(pid); return true },
    spawn,
  })
  assert.equal(second.alreadyServing, true)
  assert.equal(spawned.length, 1)
  assert.deepEqual(stopped, [123])

  // Desktop plugin list changed: restart the mirrored listener so it reloads.
  const pkgPath = path.join(desktop, 'package.json')
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'))
  pkg.dsh.profile.bundles.push('loop-plugin')
  fs.writeFileSync(pkgPath, JSON.stringify(pkg))
  const third = await ensureZeroTierWeb({
    ...baseOptions,
    findListener: () => 789,
    readCommandLine: () => 'node dsh --profile dsh-tailnet-web --no-open --host 10.70.1.5 --port 3080',
    stopListener: (pid) => { stopped.push(pid); return true },
    spawn,
  })
  assert.equal(third.started, true)
  assert.deepEqual(stopped, [123, 789])
  assert.equal(spawned.length, 2)
})
