import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import {
  disposeAutoServe,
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
  // A reused listener was not started by this plugin, so disposal must not
  // touch it.
  disposeAutoServe()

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
  const killed = []
  const result = await ensureZeroTierWeb({
    platform: 'win32',
    env: { DSH_HOME: 'C:/Users/test/.dsh' },
    interfaces,
    resourcesPath: 'C:/app/resources',
    exists: (candidate) => candidate.replace(/\\/g, '/').endsWith('runtime/cli/bin/dsh.cmd'),
    probe: async () => { probes += 1; return probes >= 2 },
    prompt: async (input) => { prompts.push(input) },
    findListener: () => 5000,
    attempts: 3,
    intervalMs: 0,
    stopListener: (pid) => { killed.push(pid); return true },
    spawn: (command, options) => {
      spawned = { command, options }
      const child = new EventEmitter()
      child.pid = 4242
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

  // Plugin disposal (DSH Desktop quit / update handoff) stops the exact child
  // tree this activation started, and only once.
  disposeAutoServe()
  assert.deepEqual(killed, [4242])
  disposeAutoServe()
  assert.deepEqual(killed, [4242])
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
  let listenerPid = 123
  const spawn = (command, options) => {
    spawned.push({ command, options })
    const child = new EventEmitter()
    child.pid = 1000 + spawned.length
    listenerPid = 2000 + spawned.length
    child.unref = () => {}
    return child
  }
  const stopListener = (pid) => { stopped.push(pid); return true }
  const findListener = () => listenerPid
  const readCommandLine = (pid) => pid === 123
    ? 'node dsh --profile web --no-open --host 10.70.1.5 --port 3080'
    : 'node dsh --profile dsh-tailnet-web --no-open --host 10.70.1.5 --port 3080'
  const first = await ensureZeroTierWeb({
    ...baseOptions,
    findListener,
    readCommandLine,
    stopListener,
    spawn,
  })
  assert.equal(first.started, true)
  assert.equal(first.ready, true)
  assert.deepEqual(stopped, [123])
  assert.equal(spawned.length, 1)
  assert.equal(spawned[0].command.includes('--profile dsh-tailnet-web --no-open --host 10.70.1.5 --port 3080'), true)
  const mirrored = JSON.parse(fs.readFileSync(path.join(home, 'profiles', 'dsh-tailnet-web', 'package.json'), 'utf8'))
  assert.deepEqual(mirrored.dsh.profile.bundles, ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'])

  // Same owned listener (the Electron grandchild of our cmd.exe wrapper), same
  // profile and plugin stack: reuse without a restart.
  const second = await ensureZeroTierWeb({
    ...baseOptions,
    findListener,
    readCommandLine,
    stopListener,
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
    findListener,
    readCommandLine,
    stopListener,
    spawn,
  })
  assert.equal(third.started, true)
  assert.deepEqual(stopped, [123, 1001])
  assert.equal(spawned.length, 2)

  // Disposal stops the child this activation started.
  disposeAutoServe()
  assert.deepEqual(stopped, [123, 1001, 1002])

  // A mirror listener left over from a previous Desktop process (not owned by
  // this activation) is restarted and adopted, so the new child is tracked.
  const fourth = await ensureZeroTierWeb({
    ...baseOptions,
    findListener,
    readCommandLine,
    stopListener,
    spawn,
  })
  assert.equal(fourth.started, true)
  assert.equal(fourth.ready, true)
  assert.deepEqual(stopped, [123, 1001, 1002, 2002])
  assert.equal(spawned.length, 3)

  disposeAutoServe()
  assert.deepEqual(stopped, [123, 1001, 1002, 2002, 1003])
})

test('autoserve: disposal leaves a manually started listener alone', async (t) => {
  const { home } = desktopProfileFixture(t)
  const stopped = []
  const result = await ensureZeroTierWeb({
    platform: 'win32',
    env: { DSH_HOME: home, DSH_TAILNET_FIREWALL_PROMPT: '0' },
    interfaces,
    resourcesPath: 'C:/app/resources',
    exists: (candidate) => candidate.replace(/\\/g, '/').endsWith('runtime/cli/bin/dsh.cmd'),
    probe: async () => true,
    findListener: () => 777,
    readCommandLine: () => 'node dsh --profile some-other-profile --no-open --host 10.70.1.5 --port 3080',
    stopListener: (pid) => { stopped.push(pid); return true },
    spawn: () => { throw new Error('must not spawn while a listener is serving') },
  })
  assert.equal(result.started, false)
  assert.equal(result.alreadyServing, true)
  disposeAutoServe()
  assert.deepEqual(stopped, [])
})

test('autoserve: abort cancels a pending start before spawning', async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-tailnet-autoserve-abort-'))
  t.after(() => fs.rmSync(home, { recursive: true, force: true }))
  const controller = new AbortController()
  let spawned = 0
  let prompts = 0
  const result = await ensureZeroTierWeb({
    platform: 'win32',
    env: { DSH_HOME: home, DSH_TAILNET_FIREWALL_PROMPT: '1' },
    interfaces,
    resourcesPath: 'C:/app/resources',
    exists: (candidate) => candidate.replace(/\\/g, '/').endsWith('runtime/cli/bin/dsh.cmd'),
    probe: async () => { controller.abort(); return false },
    prompt: async () => { prompts += 1 },
    spawn: () => { spawned += 1 },
    signal: controller.signal,
  })
  assert.deepEqual(result, { started: false, reason: 'cancelled' })
  assert.equal(spawned, 0)
  assert.equal(prompts, 0)
})

test('autoserve: abort after spawn skips onboarding and disposal still stops the child', async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-tailnet-autoserve-abort2-'))
  t.after(() => fs.rmSync(home, { recursive: true, force: true }))
  const controller = new AbortController()
  let spawned = false
  const prompts = []
  const killed = []
  const result = await ensureZeroTierWeb({
    platform: 'win32',
    env: { DSH_HOME: home, DSH_TAILNET_FIREWALL_PROMPT: '1' },
    interfaces,
    resourcesPath: 'C:/app/resources',
    exists: (candidate) => candidate.replace(/\\/g, '/').endsWith('runtime/cli/bin/dsh.cmd'),
    probe: async () => {
      if (spawned) { controller.abort(); return false }
      return false
    },
    prompt: async (input) => { prompts.push(input) },
    spawn: () => {
      spawned = true
      const child = new EventEmitter()
      child.pid = 9001
      child.unref = () => {}
      return child
    },
    stopListener: (pid) => { killed.push(pid); return true },
    signal: controller.signal,
    attempts: 3,
    intervalMs: 0,
  })
  assert.equal(spawned, true)
  assert.equal(result.started, true)
  assert.equal(result.ready, false)
  assert.equal(prompts.length, 0)
  disposeAutoServe()
  assert.deepEqual(killed, [9001])
})

test('autoserve: a stale owned child is stopped before starting a replacement', async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-tailnet-autoserve-stale-'))
  t.after(() => fs.rmSync(home, { recursive: true, force: true }))
  const baseOptions = {
    platform: 'win32',
    env: { DSH_HOME: home, DSH_TAILNET_FIREWALL_PROMPT: '0' },
    interfaces,
    resourcesPath: 'C:/app/resources',
    exists: (candidate) => candidate.replace(/\\/g, '/').endsWith('runtime/cli/bin/dsh.cmd'),
    attempts: 1,
    intervalMs: 0,
    findListener: () => 0,
  }
  const killed = []
  let spawnCount = 0
  const spawn = () => {
    spawnCount += 1
    const child = new EventEmitter()
    child.pid = 9100 + spawnCount
    child.unref = () => {}
    return child
  }
  const first = await ensureZeroTierWeb({
    ...baseOptions,
    probe: async () => false,
    spawn,
    stopListener: (pid) => { killed.push(pid); return true },
  })
  assert.equal(first.started, true)
  assert.equal(first.ready, false)

  let probes = 0
  const second = await ensureZeroTierWeb({
    ...baseOptions,
    probe: async () => { probes += 1; return probes >= 2 },
    spawn,
    stopListener: (pid) => { killed.push(pid); return true },
  })
  assert.equal(second.started, true)
  assert.equal(second.ready, true)
  assert.deepEqual(killed, [9101])
  assert.equal(spawnCount, 2)
  disposeAutoServe()
  assert.deepEqual(killed, [9101, 9102])
})

test('autoserve: disposal still stops the recorded listener after the cmd wrapper exits', async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-tailnet-autoserve-wrapper-exit-'))
  t.after(() => fs.rmSync(home, { recursive: true, force: true }))
  let probes = 0
  let child = null
  const killed = []
  const result = await ensureZeroTierWeb({
    platform: 'win32',
    env: { DSH_HOME: home, DSH_TAILNET_FIREWALL_PROMPT: '0' },
    interfaces,
    resourcesPath: 'C:/app/resources',
    exists: (candidate) => candidate.replace(/\\/g, '/').endsWith('runtime/cli/bin/dsh.cmd'),
    probe: async () => { probes += 1; return probes >= 2 },
    findListener: () => 9401,
    readCommandLine: () => 'node dsh --profile web --no-open --host 10.70.1.5 --port 3080',
    spawn: () => {
      child = new EventEmitter()
      child.pid = 9301
      child.unref = () => {}
      return child
    },
    stopListener: (pid) => { killed.push(pid); return true },
    attempts: 2,
    intervalMs: 0,
  })
  assert.equal(result.ready, true)
  assert.ok(child)
  child.emit('exit', 0, null)
  // The wrapper is gone but the recorded Electron listener is still alive.
  disposeAutoServe()
  assert.deepEqual(killed, [9301, 9401])
})
