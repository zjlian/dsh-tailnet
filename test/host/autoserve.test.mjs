import test from 'node:test'
import assert from 'node:assert/strict'

import {
  LEGACY_MIRRORED_PROFILE,
  commandLineProfile,
  disposeAutoServe,
  ensureZeroTierWeb,
  isLegacyAutoServedProfile,
} from '../../lib/host/autoserve.js'

const interfaces = {
  'ZeroTier One [aaaaaaaaaaaaaaaa]': [{ family: 'IPv4', address: '10.70.1.5', netmask: '255.255.255.0' }],
}
const UPSTREAM = 'http://127.0.0.1:49243'

function fakeStarter() {
  const starts = []
  const handles = []
  let failure = null
  function start(options) {
    starts.push(options)
    if (failure !== null) return Promise.reject(failure)
    const handle = {
      server: null,
      host: options.host,
      port: options.port,
      upstreamOrigin: new URL(options.upstreamOrigin).origin,
      closed: 0,
      async close() { handle.closed += 1 },
    }
    handles.push(handle)
    return Promise.resolve(handle)
  }
  return {
    start,
    starts,
    handles,
    fail(code) { failure = Object.assign(new Error(code), { code }) },
    succeed() { failure = null },
  }
}

function baseOptions(extra = {}) {
  return {
    platform: 'win32',
    env: { DSH_HOME: 'C:/Users/test/.dsh' },
    interfaces,
    upstreamOrigin: UPSTREAM,
    getLoginToken: () => '',
    prompt: async () => {},
    ...extra,
  }
}

test('autoserve: platform, ZeroTier, disabled and missing-origin paths are no-ops', async () => {
  const starter = fakeStarter()
  assert.deepEqual(await ensureZeroTierWeb({ platform: 'linux', startProxy: starter.start }), { started: false, reason: 'unsupported-platform' })
  assert.deepEqual(await ensureZeroTierWeb(baseOptions({
    interfaces: { Ethernet: [] }, startProxy: starter.start,
  })), { started: false, reason: 'zerotier-not-running' })
  assert.deepEqual(await ensureZeroTierWeb(baseOptions({
    env: { DSH_TAILNET_AUTOSERVE: '0' }, startProxy: starter.start,
  })), { started: false, reason: 'autoserve-disabled' })
  assert.deepEqual(await ensureZeroTierWeb(baseOptions({ upstreamOrigin: '', startProxy: starter.start })), { started: false, reason: 'no-upstream-origin' })
  assert.deepEqual(await ensureZeroTierWeb(baseOptions({ upstreamOrigin: 'ftp://127.0.0.1:49243', startProxy: starter.start })), { started: false, reason: 'no-upstream-origin' })
  const aborted = new AbortController()
  aborted.abort()
  assert.deepEqual(await ensureZeroTierWeb(baseOptions({ signal: aborted.signal, startProxy: starter.start })), { started: false, reason: 'cancelled' })
  assert.equal(starter.starts.length, 0)
})

test('autoserve: proxies to the Desktop WebServer on the ZeroTier address, prompts once when allowed, and reuses the proxy', async () => {
  const starter = fakeStarter()
  const prompts = []
  const options = baseOptions({ startProxy: starter.start, prompt: async (input) => { prompts.push(input) } })
  const first = await ensureZeroTierWeb(options)
  assert.deepEqual(first, { started: true, ready: true, ip: '10.70.1.5' })
  assert.equal(starter.starts.length, 1)
  assert.equal(starter.starts[0].host, '10.70.1.5')
  assert.equal(starter.starts[0].port, 3080)
  assert.equal(starter.starts[0].upstreamOrigin, UPSTREAM)
  assert.equal(starter.starts[0].rewriteAuthority, '127.0.0.1:3080')
  assert.equal(typeof starter.starts[0].log, 'function')
  assert.equal(prompts.length, 1)
  assert.deepEqual(prompts[0], { env: options.env, platform: 'win32' })

  options.env.DSH_TAILNET_FIREWALL_PROMPT = '0'
  const second = await ensureZeroTierWeb(options)
  assert.deepEqual(second, { started: false, alreadyServing: true, ip: '10.70.1.5' })
  assert.equal(starter.starts.length, 1)
  assert.equal(prompts.length, 1)
  assert.equal(starter.handles[0].closed, 0)

  disposeAutoServe()
  assert.equal(starter.handles[0].closed, 1)
  disposeAutoServe()
  assert.equal(starter.handles[0].closed, 1)
})

test('autoserve: prompts can be disabled by env and never block the proxy start', async () => {
  const starter = fakeStarter()
  let prompts = 0
  const result = await ensureZeroTierWeb(baseOptions({
    env: { DSH_HOME: 'C:/Users/test/.dsh', DSH_TAILNET_FIREWALL_PROMPT: '0' },
    startProxy: starter.start,
    prompt: async () => { prompts += 1 },
  }))
  assert.equal(result.started, true)
  assert.equal(prompts, 0)
  disposeAutoServe()
  assert.equal(starter.handles[0].closed, 1)
})

test('autoserve: replaces a legacy auto-served DSH Web listener occupying 3080', async () => {
  const starter = fakeStarter()
  starter.fail('EADDRINUSE')
  const stopped = []
  const start = (options) => {
    if (stopped.length > 0) starter.succeed()
    return starter.start(options)
  }
  const result = await ensureZeroTierWeb(baseOptions({
    startProxy: start,
    findListener: () => 4242,
    readCommandLine: () => 'DeepSeek Harness.exe --profile dsh-tailnet-web --no-open --host 10.70.1.5 --port 3080',
    stopListener: (pid) => { stopped.push(pid); return true },
    replaceDelayMs: 0,
  }))
  assert.deepEqual(result, { started: true, ready: true, ip: '10.70.1.5' })
  assert.deepEqual(stopped, [4242])
  assert.equal(starter.starts.length, 2)
  disposeAutoServe()
  assert.equal(starter.handles[0].closed, 1)
})

test('autoserve: never stops an unrelated listener on 3080 and reports port-in-use', async () => {
  const starter = fakeStarter()
  starter.fail('EADDRINUSE')
  const stopped = []
  const prompts = []
  const result = await ensureZeroTierWeb(baseOptions({
    startProxy: starter.start,
    findListener: () => 5151,
    readCommandLine: () => 'C:\\Program Files\\nodejs\\node.exe server.js',
    stopListener: (pid) => { stopped.push(pid); return true },
    prompt: async (input) => { prompts.push(input) },
  }))
  assert.deepEqual(result, { started: false, reason: 'port-in-use' })
  assert.deepEqual(stopped, [])
  assert.equal(prompts.length, 0)
  assert.equal(starter.starts.length, 1)
  disposeAutoServe()
})

test('autoserve: a failed legacy takeover returns port-in-use or bind-failed cleanly', async () => {
  const starter = fakeStarter()
  starter.fail('EADDRINUSE')
  const refused = await ensureZeroTierWeb(baseOptions({
    startProxy: starter.start,
    findListener: () => 6161,
    readCommandLine: () => 'DeepSeek Harness.exe --profile web',
    stopListener: () => false,
    replaceDelayMs: 0,
  }))
  assert.deepEqual(refused, { started: false, reason: 'port-in-use' })

  const starter2 = fakeStarter()
  starter2.fail('EACCES')
  const bindFailed = await ensureZeroTierWeb(baseOptions({ startProxy: starter2.start }))
  assert.deepEqual(bindFailed, { started: false, reason: 'bind-failed' })
  disposeAutoServe()
})

test('autoserve: abort after binding closes the proxy and never prompts', async () => {
  const controller = new AbortController()
  const starter = fakeStarter()
  let prompts = 0
  const result = await ensureZeroTierWeb(baseOptions({
    signal: controller.signal,
    startProxy: async (options) => { const handle = await starter.start(options); controller.abort(); return handle },
    prompt: async () => { prompts += 1 },
  }))
  assert.deepEqual(result, { started: false, reason: 'cancelled' })
  assert.equal(prompts, 0)
  assert.equal(starter.handles[0].closed, 1)
  disposeAutoServe()
  assert.equal(starter.handles[0].closed, 1)
})

test('autoserve: abort during firewall onboarding leaves disposal to close the started proxy', async () => {
  const controller = new AbortController()
  const starter = fakeStarter()
  const result = await ensureZeroTierWeb(baseOptions({
    signal: controller.signal,
    startProxy: starter.start,
    prompt: async () => { controller.abort() },
  }))
  assert.deepEqual(result, { started: true, ready: true, ip: '10.70.1.5' })
  assert.equal(starter.handles[0].closed, 0)
  disposeAutoServe()
  assert.equal(starter.handles[0].closed, 1)
})

test('autoserve: Desktop already listening on the same ZeroTier origin is reused without starting a proxy', async () => {
  const starter = fakeStarter()
  const prompts = []
  const result = await ensureZeroTierWeb(baseOptions({
    upstreamOrigin: 'http://10.70.1.5:3080/',
    startProxy: starter.start,
    prompt: async (input) => { prompts.push(input) },
  }))
  assert.deepEqual(result, { started: false, alreadyServing: true, ip: '10.70.1.5' })
  assert.equal(starter.starts.length, 0)
  assert.equal(prompts.length, 1)
  disposeAutoServe()
})

test('autoserve: upstream origin change closes the stale proxy before starting its replacement', async () => {
  const starter = fakeStarter()
  const first = await ensureZeroTierWeb(baseOptions({
    env: { DSH_HOME: 'C:/Users/test/.dsh', DSH_TAILNET_FIREWALL_PROMPT: '0' },
    startProxy: starter.start,
  }))
  assert.equal(first.started, true)
  const second = await ensureZeroTierWeb(baseOptions({
    env: { DSH_HOME: 'C:/Users/test/.dsh', DSH_TAILNET_FIREWALL_PROMPT: '0' },
    upstreamOrigin: 'http://127.0.0.1:49244',
    startProxy: starter.start,
  }))
  assert.equal(second.started, true)
  assert.equal(starter.handles.length, 2)
  assert.equal(starter.handles[0].closed, 1)
  assert.equal(starter.handles[1].closed, 0)
  assert.equal(starter.starts[1].upstreamOrigin, 'http://127.0.0.1:49244')
  disposeAutoServe()
  assert.equal(starter.handles[1].closed, 1)
})

test('autoserve: command-line profile extraction recognizes legacy profiles only', () => {
  assert.equal(commandLineProfile('DeepSeek Harness.exe --profile dsh-tailnet-web --no-open'), 'dsh-tailnet-web')
  assert.equal(commandLineProfile('dsh --profile=web --no-open'), 'web')
  assert.equal(commandLineProfile('dsh --profile "dsh-tailnet-web"'), 'dsh-tailnet-web')
  assert.equal(commandLineProfile('node server.js'), '')
  assert.equal(LEGACY_MIRRORED_PROFILE, 'dsh-tailnet-web')
  assert.equal(isLegacyAutoServedProfile('web'), true)
  assert.equal(isLegacyAutoServedProfile(LEGACY_MIRRORED_PROFILE), true)
  assert.equal(isLegacyAutoServedProfile('desktop'), false)
  assert.equal(isLegacyAutoServedProfile(''), false)
})
