import test from 'node:test'
import assert from 'node:assert/strict'

import { inferFunnel, interpretServe } from '../../lib/host/serve.js'

const SELF_DNS = 'my-pc.tailnet-xxxx.ts.net'

const serveJson = (overrides = {}) => JSON.stringify({
  TCP: { 8443: { HTTPS: true } },
  Web: {
    [`${SELF_DNS}:8443`]: { Handlers: { '/': { Proxy: 'http://127.0.0.1:3080' } } },
  },
  AllowFunnel: { [`${SELF_DNS}:8443`]: false },
  ...overrides,
})

const ok = (stdout) => ({ ok: true, stdout, stderr: '', code: null, detail: '' })
const failed = (stdout, detail = 'boom') => ({ ok: false, stdout, stderr: '', code: 'exit-1', detail })

const run = (overrides = {}) => ({
  run: ok(serveJson()),
  backendRunning: true,
  selfDnsName: SELF_DNS,
  servePort: 8443,
  ...overrides,
})

test('running: matching Web handler on the configured port yields running + URL, funnel false by default', () => {
  const serve = interpretServe(run())
  assert.deepEqual(serve, {
    state: 'running',
    url: `https://${SELF_DNS}:8443/`,
    port: 8443,
    funnel: false,
    error: null,
  })
})

test('funnel: AllowFunnel truthy entry sets funnel=true; explicit false keeps it false', () => {
  assert.equal(interpretServe(run({ run: ok(serveJson({ AllowFunnel: { [`${SELF_DNS}:8443`]: true } })) })).funnel, true)
  assert.equal(interpretServe(run({ run: ok(serveJson({ AllowFunnel: { [`${SELF_DNS}:8443`]: true } })) })).state, 'running')
  assert.equal(interpretServe(run({ run: ok(serveJson({ AllowFunnel: { [`${SELF_DNS}:8443`]: false } })) })).funnel, false)
  // Any verified truthy entry means Funnel is on somewhere in this tailnet: warn.
  assert.equal(interpretServe(run({ run: ok(serveJson({ AllowFunnel: { 'other-host.tailnet-xxxx.ts.net:443': true } })) })).funnel, true)
  assert.equal(inferFunnel({ AllowFunnel: {} }), false)
  assert.equal(inferFunnel({ AllowFunnel: { a: false, b: false } }), false)
  assert.equal(inferFunnel({ Web: { [`:8443`]: { Funnel: true, Handlers: { '/': {} } } } }), true)
  assert.equal(inferFunnel({ AllowFunnel: true }), true)
})

test('inactive: empty JSON/null/no Web entries/empty handlers mean inactive, never running', () => {
  for (const stdout of ['{}', 'null', '{"TCP":{},"Web":{},"AllowFunnel":{}}', '{"Web":{"h.example.com:8443":{"Handlers":{}}}}', '{"Web":{"h.example.com:8443":{}}}']) {
    const serve = interpretServe(run({ run: ok(stdout) }))
    assert.equal(serve.state, 'inactive', stdout)
    assert.equal(serve.url, null)
    assert.equal(serve.error, null)
    assert.equal(serve.funnel, false)
    assert.equal(serve.port, 8443)
  }
  assert.equal(interpretServe(run({ run: ok('') })).state, 'inactive')
  assert.equal(interpretServe(run({ run: ok('No serve config') })).state, 'inactive')
  assert.equal(interpretServe(run({ run: failed('No serve config', 'exit-1') })).state, 'inactive')
})

test('degradation: invalid JSON on a successful run is unknown/invalid-json; failure detail surfaces', () => {
  const badOk = interpretServe(run({ run: ok('<html>oops</html>') }))
  assert.equal(badOk.state, 'unknown')
  assert.equal(badOk.url, null)
  assert.equal(badOk.error, 'invalid-json')
  assert.equal(badOk.funnel, false)

  const badExit = interpretServe(run({ run: failed('', 'serve is not enabled') }))
  assert.equal(badExit.state, 'unknown')
  assert.equal(badExit.error, 'serve is not enabled')

  const failedStdout = interpretServe(run({ run: failed('some text', 'exit-1') }))
  assert.equal(failedStdout.state, 'unknown')
  assert.equal(failedStdout.error, 'exit-1')

  const emptyFail = interpretServe(run({ run: failed('', 'exit code 2') }))
  assert.equal(emptyFail.state, 'unknown')
  assert.equal(emptyFail.error, 'exit code 2')

  const nonObject = interpretServe(run({ run: ok('[]') }))
  assert.equal(nonObject.state, 'unknown')
  assert.equal(nonObject.error, 'invalid-json')
})

test('cli-unavailable: null run always yields unknown with port from config and error cli-unavailable', () => {
  const serve = interpretServe({ run: null, backendRunning: false, selfDnsName: null, servePort: 9443 })
  assert.deepEqual(serve, { state: 'unknown', url: null, port: 9443, funnel: false, error: 'cli-unavailable' })
  const defaultPort = interpretServe({ run: null })
  assert.equal(defaultPort.port, 8443)
  assert.equal(defaultPort.error, 'cli-unavailable')
  assert.equal(interpretServe().error, 'cli-unavailable')
})

test('never over-claim: backend not Running -> inactive even when serve config matches', () => {
  const withFunnel = run({
    backendRunning: false,
    run: ok(serveJson({ AllowFunnel: { [`${SELF_DNS}:8443`]: true } })),
  })
  const serve = interpretServe(withFunnel)
  assert.equal(serve.state, 'inactive')
  assert.equal(serve.url, null)
  // Funnel is still reported as inferred from the serve config so the UI can warn.
  assert.equal(serve.funnel, true)
})

test('ports: serve on another port is inactive for servePort; url always uses servePort', () => {
  const otherPort = JSON.stringify({
    TCP: { 443: { HTTPS: true } },
    Web: { [`${SELF_DNS}:443`]: { Handlers: { '/': { Proxy: 'http://127.0.0.1:3080' } } } },
  })
  const serve = interpretServe(run({ run: ok(otherPort), servePort: 8443 }))
  assert.equal(serve.state, 'inactive')
  assert.equal(serve.url, null)
  assert.equal(serve.port, 8443)

  const custom = JSON.stringify({
    TCP: { 9443: { HTTPS: true } },
    Web: { [`${SELF_DNS}:9443`]: { Handlers: { '/': { Proxy: 'http://127.0.0.1:3080' } } } },
  })
  const running = interpretServe(run({ run: ok(custom), servePort: 9443 }))
  assert.equal(running.state, 'running')
  assert.equal(running.url, `https://${SELF_DNS}:9443/`)
  assert.equal(running.port, 9443)
})

test('hostname matching: a Web entry for another hostname is inactive when self DNS is known', () => {
  const otherHost = JSON.stringify({
    Web: { 'someone-else.tailnet-xxxx.ts.net:8443': { Handlers: { '/': { Proxy: 'http://127.0.0.1:3080' } } } },
  })
  const serve = interpretServe(run({ run: ok(otherHost) }))
  assert.equal(serve.state, 'inactive')
  assert.equal(serve.url, null)

  // Without a known self DNS (e.g. only serve data), the single port match is used.
  const noSelf = interpretServe(run({ run: ok(otherHost), selfDnsName: null }))
  assert.equal(noSelf.state, 'running')
  assert.equal(noSelf.url, 'https://someone-else.tailnet-xxxx.ts.net:8443/')
})

test('invalid hostname in Web entry is never turned into a URL', () => {
  const badHost = JSON.stringify({
    Web: { 'not a host!:8443': { Handlers: { '/': { Proxy: 'http://127.0.0.1:3080' } } } },
  })
  const serve = interpretServe(run({ run: ok(badHost), selfDnsName: null }))
  assert.equal(serve.state, 'unknown')
  assert.equal(serve.url, null)
  assert.equal(serve.error, 'invalid-hostname')
})

test('trailing dot / case: Web host is matched case-insensitively and URL host is lowercased', () => {
  const upper = JSON.stringify({
    Web: { 'MY-PC.tailnet-XXXX.ts.net.:8443': { Handlers: { '/': { Proxy: 'http://127.0.0.1:3080' } } } },
  })
  const serve = interpretServe(run({ run: ok(upper), selfDnsName: 'My-PC.Tailnet-XXXX.ts.net.' }))
  assert.equal(serve.state, 'running')
  assert.equal(serve.url, `https://${SELF_DNS}:8443/`)
})

test('serve failure does not throw and keeps funnel false when output is unparseable', () => {
  for (const runValue of [
    failed('', 'timed out'),
    failed('garbage', 'exit-1'),
    ok('{bad json'),
    ok('"a string"'),
    ok('42'),
  ]) {
    const serve = interpretServe(run({ run: runValue }))
    assert.equal(serve.state, 'unknown')
    assert.equal(serve.url, null)
    assert.equal(serve.funnel, false)
    assert.equal(typeof serve.error, 'string')
    assert.notEqual(serve.error, '')
  }
})
