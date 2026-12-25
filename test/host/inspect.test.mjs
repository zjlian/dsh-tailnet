import test from 'node:test'
import assert from 'node:assert/strict'

import { inspectTailnet } from '../../lib/host/inspect.js'
import {
  CLI_MAX_BUFFER,
  CLI_TIMEOUT_MS,
  findInPath,
  resolveTailscaleCli,
  runCli,
  standardCandidates,
} from '../../lib/host/cli.js'
import { sanitizeDetail } from '../../lib/host/util.js'

const WIN_CLI = 'C:\\PF\\Tailscale\\tailscale.exe'
const SELF_UID = '1234567890123456789'

const STATUS_RUNNING = `{
  "BackendState": "Running",
  "Self": { "ID": "nSelf", "HostName": "my-pc", "DNSName": "my-pc.tailnet-xxxx.ts.net.", "OS": "windows", "UserID": 1234567890123456789, "TailscaleIPs": ["100.64.0.1"], "Online": true },
  "Peer": {
    "mac": { "ID": "nMac", "HostName": "mac-mini", "DNSName": "mac-mini.tailnet-xxxx.ts.net.", "OS": "macOS", "UserID": 1234567890123456789, "TailscaleIPs": ["100.64.0.2"], "Online": true, "LastSeen": "2026-12-25T08:00:00Z" },
    "old": { "ID": "nOld", "HostName": "old-pc", "DNSName": "old-pc.tailnet-xxxx.ts.net.", "OS": "linux", "UserID": 1234567890123456789, "Online": false, "LastSeen": "2025-01-01T00:00:00Z" },
    "foreign": { "ID": "nForeign", "HostName": "foreign", "DNSName": "foreign.tailnet-xxxx.ts.net.", "UserID": 1234567890123456790, "Online": true }
  },
  "User": { "1234567890123456789": { "ID": 1234567890123456789, "LoginName": "alice@example.com", "DisplayName": "Alice" } },
  "CurrentTailnet": { "MagicDNSSuffix": "tailnet-xxxx.ts.net" }
}`

const SERVE_RUNNING = JSON.stringify({
  TCP: { 8443: { HTTPS: true } },
  Web: {
    'my-pc.tailnet-xxxx.ts.net:8443': { Handlers: { '/': { Proxy: 'http://127.0.0.1:3080' } } },
  },
  AllowFunnel: { 'my-pc.tailnet-xxxx.ts.net:8443': false },
})

const baseConfig = (overrides = {}) => ({
  autoDiscover: true,
  confirmBeforeOpen: true,
  showOffline: true,
  servePort: 8443,
  refreshSeconds: 20,
  manualHosts: [],
  tailscalePath: '',
  ...overrides,
})

const winOptions = (exec, overrides = {}) => ({
  config: baseConfig(),
  platform: 'win32',
  env: { ProgramFiles: 'C:\\PF', Path: '' },
  hostname: 'local-pc',
  exists: (candidate) => candidate === WIN_CLI,
  exec,
  ...overrides,
})

const expectCalls = (calls) => {
  assert.equal(calls.length, 2)
  const status = calls.find((call) => call.args[0] === 'status')
  const serve = calls.find((call) => call.args[0] === 'serve')
  assert.deepEqual(status.args, ['status', '--json'])
  assert.deepEqual(serve.args, ['serve', 'status', '--json'])
  assert.equal(status.file, WIN_CLI)
  assert.equal(serve.file, WIN_CLI)
  for (const call of calls) {
    assert.equal(call.options.shell, false)
    assert.equal(call.options.windowsHide, true)
    assert.equal(call.options.timeout, CLI_TIMEOUT_MS)
    assert.equal(call.options.maxBuffer, CLI_MAX_BUFFER)
  }
}

test('CLI resolution: custom path first, then platform locations, then PATH', () => {
  const env = { ProgramFiles: 'C:\\PF', Path: 'C:\\Users\\me\\bin' }

  // 1. custom path wins when it exists
  assert.equal(resolveTailscaleCli(
    { tailscalePath: 'D:\\Tools\\tailscale.exe' },
    { platform: 'win32', env, exists: (p) => p === 'D:\\Tools\\tailscale.exe' || p === WIN_CLI },
  ), 'D:\\Tools\\tailscale.exe')

  // 2. missing custom path falls through to the standard install location
  assert.equal(resolveTailscaleCli(
    { tailscalePath: 'D:\\Missing\\tailscale.exe' },
    { platform: 'win32', env, exists: (p) => p === WIN_CLI },
  ), WIN_CLI)

  // 3. no standard install -> PATH lookup
  assert.equal(resolveTailscaleCli(
    { tailscalePath: '' },
    { platform: 'win32', env, exists: (p) => p === 'C:\\Users\\me\\bin\\tailscale.exe' },
  ), 'C:\\Users\\me\\bin\\tailscale.exe')

  // 4. custom bare command name is looked up on PATH
  assert.equal(resolveTailscaleCli(
    { tailscalePath: 'my-tailscale' },
    { platform: 'win32', env, exists: (p) => p === 'C:\\Users\\me\\bin\\my-tailscale.exe' },
  ), 'C:\\Users\\me\\bin\\my-tailscale.exe')

  // 5. nothing anywhere -> null
  assert.equal(resolveTailscaleCli({ tailscalePath: '' }, { platform: 'win32', env, exists: () => false }), null)
  assert.equal(resolveTailscaleCli({ tailscalePath: 'nope' }, { platform: 'win32', env, exists: () => false }), null)
})

test('CLI resolution: macOS app/homebrew and Linux standard locations; standard wins over PATH', () => {
  assert.equal(resolveTailscaleCli(
    { tailscalePath: '' },
    { platform: 'darwin', env: {}, exists: (p) => p === '/opt/homebrew/bin/tailscale' || p === '/Applications/Tailscale.app/Contents/MacOS/Tailscale' },
  ), '/Applications/Tailscale.app/Contents/MacOS/Tailscale')

  assert.equal(resolveTailscaleCli(
    { tailscalePath: '' },
    { platform: 'linux', env: { PATH: '/home/me/bin:/usr/bin' }, exists: (p) => p === '/home/me/bin/tailscale' || p === '/usr/bin/tailscale' },
  ), '/usr/bin/tailscale')

  assert.equal(resolveTailscaleCli(
    { tailscalePath: '' },
    { platform: 'linux', env: { PATH: '/home/me/bin' }, exists: (p) => p === '/home/me/bin/tailscale' },
  ), '/home/me/bin/tailscale')

  assert.equal(resolveTailscaleCli({ tailscalePath: '' }, { platform: 'linux', env: { PATH: '' }, exists: () => false }), null)
  assert.ok(standardCandidates('win32', { ProgramFiles: 'C:\\PF' }).includes(WIN_CLI))
  assert.ok(standardCandidates('darwin', {}).includes('/Applications/Tailscale.app/Contents/MacOS/Tailscale'))
  assert.ok(standardCandidates('linux', {}).includes('/usr/bin/tailscale'))
})

test('CLI resolution: PATH parsing tolerates quoted dirs and POSIX colon delimiter', () => {
  const found = findInPath('tailscale', {
    platform: 'linux',
    env: { PATH: '"/opt/my tools/bin":/usr/bin' },
    exists: (p) => p === '/opt/my tools/bin/tailscale',
  })
  assert.equal(found, '/opt/my tools/bin/tailscale')
  assert.equal(findInPath('/usr/bin/tailscale', { platform: 'linux', env: { PATH: '/usr/bin' }, exists: () => true }), null)
})

test('inspect: Running normal -> backend/account/self/serve/hosts and exact CLI invocation', async () => {
  const calls = []
  const exec = async (file, args, options) => {
    calls.push({ file, args, options })
    if (args[0] === 'status') return { stdout: STATUS_RUNNING, stderr: '' }
    if (args[0] === 'serve') return { stdout: SERVE_RUNNING, stderr: '' }
    throw new Error('unexpected args')
  }
  const result = await inspectTailnet(winOptions(exec, {
    config: baseConfig({ manualHosts: [{ name: 'Lab', url: 'https://lab.example.com/' }] }),
  }))

  expectCalls(calls)
  assert.deepEqual(result.backend, { installed: true, state: 'Running', running: true, cliPath: WIN_CLI, error: null })
  assert.deepEqual(result.account, { loginName: 'alice@example.com', displayName: 'Alice', tailnet: 'tailnet-xxxx.ts.net' })
  assert.equal(result.self.hostName, 'my-pc')
  assert.equal(result.self.source, 'tailscale')
  assert.equal(result.self.dnsName, 'my-pc.tailnet-xxxx.ts.net')
  assert.deepEqual(result.serve, {
    state: 'running',
    url: 'https://my-pc.tailnet-xxxx.ts.net:8443/',
    port: 8443,
    funnel: false,
    error: null,
  })
  assert.deepEqual(result.hosts.map((host) => host.name), ['本机', 'Lab', 'mac-mini', 'old-pc'])
  assert.equal(result.hosts.some((host) => host.hostName === 'foreign'), false)
  assert.deepEqual(result.notices, [])
  assert.equal(result.hosts[1].remoteUrl, 'https://lab.example.com/?dshHostView=1')
  assert.equal(result.hosts[2].remoteUrl, 'https://mac-mini.tailnet-xxxx.ts.net:8443/?dshHostView=1')
  assert.equal(result.hosts[3].online, false)
})

test('inspect: custom timeoutMs is passed to both CLI calls', async () => {
  const calls = []
  const exec = async (file, args, options) => {
    calls.push({ file, args, options })
    if (args[0] === 'status') return { stdout: STATUS_RUNNING, stderr: '' }
    return { stdout: SERVE_RUNNING, stderr: '' }
  }
  await inspectTailnet(winOptions(exec, { timeoutMs: 1234 }))
  assert.equal(calls.length, 2)
  for (const call of calls) assert.equal(call.options.timeout, 1234)
})

test('inspect: no CLI -> Unavailable, serve unknown/cli-unavailable, local self + manual only, exec never called', async () => {
  let called = 0
  const exec = async () => { called += 1; throw new Error('should not run') }
  const result = await inspectTailnet({
    config: baseConfig({ manualHosts: [{ name: 'Lab', url: 'https://lab.example.com/' }] }),
    platform: 'win32',
    env: { ProgramFiles: 'C:\\PF', Path: '' },
    hostname: 'local-pc',
    exists: () => false,
    exec,
  })
  assert.equal(called, 0)
  assert.deepEqual(result.backend, { installed: false, state: 'Unavailable', running: false, cliPath: '', error: 'cli-not-found' })
  assert.deepEqual(result.serve, { state: 'unknown', url: null, port: 8443, funnel: false, error: 'cli-unavailable' })
  assert.equal(result.account, null)
  assert.deepEqual(result.self, {
    id: 'self', name: '本机', hostName: 'local-pc', dnsName: null, ip: null, os: 'win32',
    online: true, self: true, lastSeen: null, source: 'local', remoteUrl: null,
  })
  assert.deepEqual(result.hosts.map((host) => host.name), ['本机', 'Lab'])
  assert.equal(result.notices.length, 1)
  assert.equal(result.notices[0].level, 'warn')
  assert.match(result.notices[0].message, /Tailscale CLI was not found/)
})

test('inspect: NeedsLogin with non-zero exit but valid JSON stdout is NOT a CLIError', async () => {
  const needsLogin = JSON.stringify({
    BackendState: 'NeedsLogin',
    Self: { ID: 'nSelf', HostName: 'my-pc', DNSName: 'my-pc.tailnet-xxxx.ts.net.', OS: 'windows', UserID: SELF_UID, Online: true },
    Peer: { mac: { ID: 'nMac', HostName: 'mac-mini', DNSName: 'mac-mini.tailnet-xxxx.ts.net.', UserID: SELF_UID, Online: true } },
  })
  const calls = []
  const exec = async (file, args, options) => {
    calls.push({ file, args, options })
    if (args[0] === 'status') {
      throw Object.assign(new Error('Command failed'), { code: 1, stdout: needsLogin, stderr: '' })
    }
    return { stdout: '{}', stderr: '' }
  }
  const result = await inspectTailnet(winOptions(exec))
  assert.equal(calls.length, 2)
  assert.deepEqual(result.backend, { installed: true, state: 'NeedsLogin', running: false, cliPath: WIN_CLI, error: null })
  assert.equal(result.account, null)
  assert.equal(result.self.source, 'local')
  assert.equal(result.self.dnsName, null)
  assert.deepEqual(result.hosts.map((host) => host.name), ['本机'])
  assert.equal(result.serve.state, 'inactive')
  assert.equal(result.serve.error, null)
  assert.ok(result.notices.some((notice) => /not logged in/.test(notice.message)))
})

test('inspect: CLI failure -> CLIError with sanitized detail, no throw, hosts still returned', async () => {
  const exec = async (file, args) => {
    if (args[0] === 'status') {
      throw Object.assign(new Error('Command failed'), {
        code: 1,
        stdout: '',
        stderr: 'tailscale: failed to connect; token=abc123secret tskey-auth-abcdef123456 Bearer xyzzy https://alice:{{PASSWORD_ab12cd34}}@host/',
      })
    }
    throw Object.assign(new Error('Command failed'), { code: 1, stdout: '', stderr: 'serve failed: token=serveSecret99' })
  }
  const result = await inspectTailnet(winOptions(exec, {
    config: baseConfig({ manualHosts: [{ name: 'Lab', url: 'https://lab.example.com/' }] }),
  }))
  assert.equal(result.backend.installed, true)
  assert.equal(result.backend.state, 'CLIError')
  assert.equal(result.backend.running, false)
  assert.equal(result.backend.cliPath, WIN_CLI)
  assert.equal(typeof result.backend.error, 'string')
  assert.ok(result.backend.error.length <= 200)
  for (const secret of ['abc123secret', 'tskey-auth-abcdef123456', 'xyzzy', '{{PASSWORD_ab12cd34}}', 'alice:']) {
    assert.equal(result.backend.error.includes(secret), false, `backend.error leaked ${secret}: ${result.backend.error}`)
  }
  assert.match(result.backend.error, /\[redacted\]/)
  assert.equal(result.serve.state, 'unknown')
  assert.equal(result.serve.error.includes('serveSecret99'), false, result.serve.error)
  assert.match(result.serve.error, /\[redacted\]/)
  assert.deepEqual(result.hosts.map((host) => host.name), ['本机', 'Lab'])
  assert.equal(result.account, null)
  assert.ok(result.notices.some((notice) => /could not be read/.test(notice.message)))
})

test('inspect: timeout, ENOENT and empty/invalid status degrade distinctly', async () => {
  const timeout = async () => {
    throw Object.assign(new Error('killed'), { killed: true, signal: 'SIGTERM', code: null })
  }
  const timedOut = await inspectTailnet(winOptions(timeout))
  assert.equal(timedOut.backend.state, 'CLIError')
  assert.equal(timedOut.backend.error, 'timed out')
  assert.equal(timedOut.serve.state, 'unknown')
  assert.equal(timedOut.serve.error, 'timed out')

  const enoent = async () => {
    throw Object.assign(new Error('spawn ENOENT'), { code: 'ENOENT' })
  }
  const missing = await inspectTailnet(winOptions(enoent))
  assert.equal(missing.backend.state, 'CLIError')
  assert.equal(missing.backend.error, 'not found')

  const emptyOk = async (file, args) => (args[0] === 'status' ? { stdout: '', stderr: '' } : { stdout: '', stderr: '' })
  const empty = await inspectTailnet(winOptions(emptyOk))
  assert.equal(empty.backend.state, 'CLIError')
  assert.equal(empty.backend.error, 'empty-status')
  assert.equal(empty.serve.state, 'inactive')

  const badJson = async (file, args) => (args[0] === 'status' ? { stdout: '<html>not json</html>', stderr: '' } : { stdout: '{}', stderr: '' })
  const invalid = await inspectTailnet(winOptions(badJson))
  assert.equal(invalid.backend.state, 'CLIError')
  assert.equal(invalid.backend.error, 'invalid-status-json')

  const noBackendState = async (file, args) => (args[0] === 'status' ? { stdout: '{"hello":"world"}', stderr: '' } : { stdout: '{}', stderr: '' })
  const incomplete = await inspectTailnet(winOptions(noBackendState))
  assert.equal(incomplete.backend.state, 'CLIError')
  assert.equal(incomplete.backend.error, 'invalid-status-json')
})

test('inspect: serve failure is non-fatal while status is Running', async () => {
  const exec = async (file, args) => {
    if (args[0] === 'status') return { stdout: STATUS_RUNNING, stderr: '' }
    throw Object.assign(new Error('Command failed'), { code: 1, stdout: '', stderr: 'serve is not enabled' })
  }
  const result = await inspectTailnet(winOptions(exec))
  assert.equal(result.backend.state, 'Running')
  assert.equal(result.backend.running, true)
  assert.equal(result.serve.state, 'unknown')
  assert.equal(result.serve.url, null)
  assert.equal(result.serve.error, 'serve is not enabled')
  assert.equal(result.serve.port, 8443)
  assert.equal(result.hosts.some((host) => host.hostName === 'mac-mini'), true)
  assert.deepEqual(result.notices, [])
})

test('inspect: serve invalid JSON while status Running -> backend Running, serve unknown/invalid-json', async () => {
  const exec = async (file, args) => {
    if (args[0] === 'status') return { stdout: STATUS_RUNNING, stderr: '' }
    return { stdout: 'not json', stderr: '' }
  }
  const result = await inspectTailnet(winOptions(exec))
  assert.equal(result.backend.state, 'Running')
  assert.equal(result.serve.state, 'unknown')
  assert.equal(result.serve.error, 'invalid-json')
})

test('inspect: tagged or zero-UID backend keeps backend Running but skips auto hosts with notice', async () => {
  const status = (selfExtra) => `{
    "BackendState": "Running",
    "Self": { "ID": "nSelf", "HostName": "my-pc", "DNSName": "my-pc.tailnet-xxxx.ts.net.", "OS": "windows", ${selfExtra} },
    "Peer": { "a": { "ID": "nA", "HostName": "peer-a", "DNSName": "peer-a.tailnet-xxxx.ts.net.", "UserID": 1234567890123456789, "Online": true } }
  }`
  for (const extra of ['"UserID": 1234567890123456789, "Tags": ["tag:server"]', '"UserID": 0']) {
    const exec = async (file, args) => (args[0] === 'status' ? { stdout: status(extra), stderr: '' } : { stdout: SERVE_RUNNING, stderr: '' })
    const result = await inspectTailnet(winOptions(exec))
    assert.equal(result.backend.state, 'Running')
    assert.deepEqual(result.hosts.map((host) => host.name), ['本机'])
    assert.ok(result.notices.length >= 1)
  }
})

test('sanitizeDetail: redacts token shapes and credential URLs, truncates to 200 chars', () => {
  const raw = '  token=abc123secret\nBearer xyzzy tskey-auth-abcdef123456 tskey-abc\nhttps://alice:{{PASSWORD_ab12cd34}}@host/  '
  const clean = sanitizeDetail(raw)
  assert.equal(clean.includes('abc123secret'), false)
  assert.equal(clean.includes('xyzzy'), false)
  assert.equal(clean.includes('tskey-auth-abcdef123456'), false)
  assert.equal(clean.includes('alice:'), false)
  assert.equal(clean.includes('\n'), false)
  assert.match(clean, /\[redacted\]/)
  assert.equal(sanitizeDetail('a'.repeat(500), 200).length, 200)
  assert.equal(sanitizeDetail(null), '')
  assert.equal(sanitizeDetail('\u0000\u0001  spaced\ttext  '), 'spaced text')
})

test('runCli: resolves {ok:true}; maps failures to sanitized {ok:false,code,detail}', async () => {
  const okExec = async (file, args, options) => {
    assert.equal(file, '/usr/bin/tailscale')
    assert.deepEqual(args, ['status', '--json'])
    assert.equal(options.shell, false)
    assert.equal(options.timeout, 8000)
    return { stdout: '{"BackendState":"Running"}', stderr: '' }
  }
  const okRun = await runCli(okExec, '/usr/bin/tailscale', ['status', '--json'])
  assert.deepEqual(okRun, { ok: true, stdout: '{"BackendState":"Running"}', stderr: '', code: null, detail: '' })

  const eacces = async () => { throw Object.assign(new Error('spawn EACCES'), { code: 'EACCES' }) }
  assert.equal((await runCli(eacces, '/x', [], {})).detail, 'permission denied')
  assert.equal((await runCli(eacces, '/x', [], {})).code, 'permission-denied')

  const maxBuffer = async () => { throw Object.assign(new Error('max buffer'), { code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' }) }
  assert.equal((await runCli(maxBuffer, '/x', [], {})).detail, 'output too large')

  const exitWithStderr = async () => {
    throw Object.assign(new Error('failed'), { code: 2, stdout: '', stderr: '  access denied for token=topsecret  ' })
  }
  const failed = await runCli(exitWithStderr, '/x', [], {})
  assert.equal(failed.ok, false)
  assert.equal(failed.code, 'exit-2')
  assert.equal(failed.detail, 'access denied for token=[redacted]')

  const weird = async () => { throw Object.assign(new Error('boom'), { code: 'EUNKNOWN' }) }
  assert.equal((await runCli(weird, '/x', [], {})).detail, 'boom')
})
