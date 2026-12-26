import test from 'node:test'
import assert from 'node:assert/strict'

import { createFallbackState, createTailnetService } from '../../lib/host/service.js'
import { normalizeConfig } from '../../lib/host/config.js'
import { buildLocalSelf } from '../../lib/host/discovery.js'

const baseConfig = (overrides = {}) => normalizeConfig({
  manualHosts: [{ name: 'Lab', url: 'https://lab.example.com/' }],
  ...overrides,
})

const self = {
  id: 'self', name: '本机', hostName: 'my-pc', dnsName: 'my-pc.tailnet-xxxx.ts.net', ip: '100.64.0.1', os: 'windows',
  online: true, self: true, lastSeen: null, source: 'tailscale', remoteUrl: null,
}
const peer = {
  id: 'n1', name: 'mac-mini', hostName: 'mac-mini', dnsName: 'mac-mini.tailnet-xxxx.ts.net', ip: '100.64.0.2', os: 'macOS',
  online: true, self: false, lastSeen: null, source: 'tailscale', remoteUrl: 'https://mac-mini.tailnet-xxxx.ts.net:8443/?dshHostView=1',
}

const parts = (overrides = {}) => ({
  backend: { installed: true, state: 'Running', running: true, cliPath: '/usr/bin/tailscale', error: null },
  account: { loginName: 'alice@example.com', displayName: 'Alice', tailnet: 'tailnet-xxxx.ts.net' },
  self,
  serve: { state: 'running', url: 'https://my-pc.tailnet-xxxx.ts.net:8443/', port: 8443, funnel: false, error: null },
  hosts: [self, peer],
  notices: [],
  ...overrides,
})

test('service: wraps inspection with product/generatedAt/config, includes normalized config', async () => {
  let calls = 0
  const service = createTailnetService({
    config: { manualHosts: [{ name: ' Lab ', url: ' https://lab.example.com/ ' }], refreshSeconds: 30 },
    inspect: async () => { calls += 1; return parts() },
    now: () => 1700000000000,
    hostname: 'my-pc',
    platform: 'win32',
  })
  const state = await service.getState()
  assert.equal(calls, 1)
  assert.equal(state.product, 'dsh-tailnet')
  assert.equal(state.generatedAt, new Date(1700000000000).toISOString())
  assert.equal(state.config.refreshSeconds, 30)
  assert.equal(state.config.autoDiscover, true)
  assert.deepEqual(state.config.manualHosts, [{ name: 'Lab', url: 'https://lab.example.com/' }])
  assert.deepEqual(state.backend, parts().backend)
  assert.deepEqual(state.account, parts().account)
  assert.equal(state.self, self)
  assert.deepEqual(state.serve, parts().serve)
  assert.equal(state.hosts.length, 2)
  assert.deepEqual(state.notices, [])
  assert.equal(service.getConfig().refreshSeconds, 30)
})

test('service: 2s cache reuses the inspection; boundary re-inspects; no background timers', async () => {
  let time = 1000
  let calls = 0
  const service = createTailnetService({
    config: baseConfig(),
    inspect: async () => { calls += 1; return parts() },
    now: () => time,
  })

  const first = await service.getState()
  assert.equal(calls, 1)
  time = 2999
  assert.equal(await service.getState(), first)
  assert.equal(calls, 1)

  time = 3000 // exactly 2000 ms after the cached inspection
  const second = await service.getState()
  assert.equal(calls, 2)
  assert.notEqual(second, first)
  assert.equal(second.generatedAt, new Date(3000).toISOString())

  time = 4999
  await service.getState()
  assert.equal(calls, 2)
  time = 5000
  await service.getState()
  assert.equal(calls, 3)
})

test('service: invalidate() forces a fresh inspection; cacheTtlMs=0 disables caching', async () => {
  let calls = 0
  let time = 0
  const service = createTailnetService({
    config: baseConfig(),
    inspect: async () => { calls += 1; return parts() },
    now: () => time,
  })
  await service.getState()
  service.invalidate()
  // Even with the same clock value, the cache is gone.
  await service.getState()
  assert.equal(calls, 2)

  let uncachedCalls = 0
  const uncached = createTailnetService({
    config: baseConfig(),
    inspect: async () => { uncachedCalls += 1; return parts() },
    now: () => 1000,
    cacheTtlMs: 0,
  })
  await uncached.getState()
  await uncached.getState()
  assert.equal(uncachedCalls, 2)
})

test('service: concurrent getState calls share one in-flight inspection', async () => {
  let calls = 0
  let release
  const gate = new Promise((resolve) => { release = resolve })
  const service = createTailnetService({
    config: baseConfig(),
    inspect: async () => { calls += 1; await gate; return parts() },
    now: () => 1000,
  })
  const pending = [service.getState(), service.getState(), service.getState()]
  release()
  const results = await Promise.all(pending)
  assert.equal(calls, 1)
  assert.equal(results[0], results[1])
  assert.equal(results[1], results[2])
})

test('service: invalidate() detaches an in-flight inspection so post-save reads are fresh', async () => {
  let calls = 0
  const releases = []
  const gates = [
    new Promise((resolve) => { releases.push(resolve) }),
    new Promise((resolve) => { releases.push(resolve) }),
  ]
  const service = createTailnetService({
    config: baseConfig(),
    inspect: async () => {
      const index = calls
      calls += 1
      await gates[index]
      return parts({ notices: [{ level: 'info', message: 'inspection-' + index }] })
    },
    now: () => 1000,
  })
  const oldPending = service.getState()
  assert.equal(calls, 1)
  service.invalidate()
  const freshPending = service.getState()
  assert.equal(calls, 2, 'a call after invalidate must not join the pre-save inspection')
  releases[0]()
  const oldState = await oldPending
  assert.equal(oldState.notices[0].message, 'inspection-0')
  releases[1]()
  const freshState = await freshPending
  assert.equal(freshState.notices[0].message, 'inspection-1')
  const cached = await service.getState()
  assert.equal(calls, 2)
  assert.equal(cached, freshState, 'a late old result must not overwrite the fresh cache')
})

test('service: a stale inspection resolving after the fresh state does not overwrite the cache', async () => {
  let calls = 0
  const releases = []
  const gates = [
    new Promise((resolve) => { releases.push(resolve) }),
    new Promise((resolve) => { releases.push(resolve) }),
  ]
  const service = createTailnetService({
    config: baseConfig(),
    inspect: async () => {
      const index = calls
      calls += 1
      await gates[index]
      return parts({ notices: [{ level: 'info', message: 'inspection-' + index }] })
    },
    now: () => 1000,
  })
  const oldPending = service.getState()
  service.invalidate()
  const freshPending = service.getState()
  assert.equal(calls, 2)

  // The fresh attempt finishes first and becomes the cached state.
  releases[1]()
  const freshState = await freshPending
  assert.equal(freshState.notices[0].message, 'inspection-1')
  assert.equal(await service.getState(), freshState)
  assert.equal(calls, 2)

  // The old attempt finishes later: callers still get its own result, but the
  // newer cached state must survive.
  releases[0]()
  const oldState = await oldPending
  assert.equal(oldState.notices[0].message, 'inspection-0')
  assert.equal(await service.getState(), freshState, 'late old result must not overwrite newer cache')
})

test('service: inspection exception resolves to a safe fallback state, never rejects', async () => {
  const service = createTailnetService({
    config: baseConfig({ manualHosts: [{ name: 'Lab', url: 'https://lab.example.com/' }] }),
    inspect: async () => { throw new Error('secret /home/alice/token=abc') },
    now: () => 1234,
    hostname: 'my-pc',
    platform: 'win32',
  })
  const state = await service.getState()
  assert.equal(state.product, 'dsh-tailnet')
  assert.equal(state.generatedAt, new Date(1234).toISOString())
  assert.equal(state.backend.state, 'CLIError')
  assert.equal(state.backend.running, false)
  assert.equal(state.backend.error, 'internal-error')
  assert.equal(state.serve.state, 'unknown')
  assert.equal(state.serve.error, 'internal-error')
  assert.equal(state.account, null)
  assert.equal(state.self.source, 'local')
  assert.deepEqual(state.hosts.map((host) => host.name), ['本机', 'Lab'])
  assert.ok(state.notices.some((notice) => notice.level === 'error'))
  // Internal error details (paths, tokens) never reach state.
  const serialized = JSON.stringify(state)
  assert.equal(serialized.includes('secret'), false)
  assert.equal(serialized.includes('/home/alice'), false)
  assert.equal(serialized.includes('token='), false)
})

test('service: malformed inspection (null / missing fields / empty hosts) also falls back safely', async () => {
  for (const bad of [null, {}, { backend: null, self: null, hosts: [] }, { backend: {}, self: {}, hosts: [] }]) {
    const service = createTailnetService({
      config: baseConfig(),
      inspect: async () => bad,
      now: () => 5,
      hostname: 'my-pc',
      platform: 'linux',
    })
    const state = await service.getState()
    assert.equal(state.backend.error, 'internal-error')
    assert.ok(Array.isArray(state.hosts) && state.hosts.length >= 1)
    assert.equal(state.notices.some((notice) => notice.level === 'error'), true)
  }
})

test('service: missing notices/account/serve are normalized to contract shape', async () => {
  const minimal = { backend: parts().backend, self, hosts: [self] }
  const service = createTailnetService({
    config: baseConfig(),
    inspect: async () => minimal,
    now: () => 42,
    hostname: 'my-pc',
    platform: 'linux',
  })
  const state = await service.getState()
  assert.equal(state.account, null)
  assert.deepEqual(state.notices, [])
  assert.deepEqual(state.serve, { state: 'unknown', url: null, port: 8443, funnel: false, error: 'internal-error' })
})

test('createFallbackState: standalone fallback includes local self and manual hosts without throwing', () => {
  const config = normalizeConfig({ manualHosts: [{ name: 'Lab', url: 'https://lab.example.com/' }], servePort: 9443 })
  const state = createFallbackState(config, { now: () => 99, hostname: 'my-pc', platform: 'win32' })
  assert.equal(state.product, 'dsh-tailnet')
  assert.equal(state.config.servePort, 9443)
  assert.equal(state.serve.port, 9443)
  assert.deepEqual(state.hosts.map((host) => host.name), ['本机', 'Lab'])
  assert.deepEqual(state.self, buildLocalSelf('my-pc', 'win32'))
  assert.equal(state.notices.at(-1).level, 'error')
})
