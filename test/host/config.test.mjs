import test from 'node:test'
import assert from 'node:assert/strict'

import {
  Config,
  DEFAULT_CONFIG,
  LIMITS,
  formatIssues,
  manualUrlIssue,
  normalizeConfig,
  validateConfigPatch,
} from '../../lib/host/config.js'

test('defaults: normalizeConfig({}) returns the full contract defaults', () => {
  const config = normalizeConfig({})
  assert.deepEqual(config, {
    autoDiscover: true,
    confirmBeforeOpen: true,
    showOffline: true,
    servePort: 8443,
    refreshSeconds: 20,
    manualHosts: [],
    tailscalePath: '',
  })
  assert.deepEqual(config, { ...DEFAULT_CONFIG, manualHosts: [] })
  assert.notEqual(normalizeConfig({}).manualHosts, normalizeConfig({}).manualHosts)
})

test('defaults: normalizeConfig tolerates junk and fills invalid fields from defaults', () => {
  const config = normalizeConfig({
    autoDiscover: 'yes',
    confirmBeforeOpen: false,
    showOffline: 0,
    servePort: 70000,
    refreshSeconds: 1,
    tailscalePath: '  C:\\Tools\\tailscale.exe  ',
    manualHosts: [
      { name: '  Lab  ', url: '  https://lab.example.com/  ', extra: 'dropped' },
      'not-an-object',
      { name: 'bad', url: 42 },
    ],
    unknownField: true,
  })
  assert.equal(config.autoDiscover, true)
  assert.equal(config.confirmBeforeOpen, false)
  assert.equal(config.showOffline, true)
  assert.equal(config.servePort, 8443)
  assert.equal(config.refreshSeconds, 20)
  assert.equal(config.tailscalePath, 'C:\\Tools\\tailscale.exe')
  assert.deepEqual(config.manualHosts, [
    { name: 'Lab', url: 'https://lab.example.com/' },
  ])
  assert.equal('unknownField' in config, false)
})

test('Standard Schema: undefined/null yield complete defaults; no async result', () => {
  const schema = Config['~standard']
  assert.equal(schema.version, 1)
  assert.equal(schema.vendor, 'dsh-tailnet')
  assert.equal(typeof schema.validate, 'function')

  for (const input of [undefined, null]) {
    const result = schema.validate(input)
    assert.equal('issues' in result, false)
    assert.equal(typeof result.then, 'undefined')
    assert.deepEqual(result.value, normalizeConfig({}))
  }
})

test('Standard Schema: valid partial config normalizes and keeps provided values', () => {
  const result = Config['~standard'].validate({
    autoDiscover: false,
    servePort: 9443,
    refreshSeconds: 300,
    tailscalePath: ' /opt/tailscale ',
    manualHosts: [{ name: 'Box', url: 'https://box.example.com:8443' }],
  })
  assert.equal('issues' in result, false)
  assert.equal(result.value.autoDiscover, false)
  assert.equal(result.value.confirmBeforeOpen, true)
  assert.equal(result.value.showOffline, true)
  assert.equal(result.value.servePort, 9443)
  assert.equal(result.value.refreshSeconds, 300)
  assert.equal(result.value.tailscalePath, '/opt/tailscale')
  assert.deepEqual(result.value.manualHosts, [{ name: 'Box', url: 'https://box.example.com:8443' }])
})

test('Standard Schema: non-object config and unknown fields are rejected with issues', () => {
  for (const input of ['x', 1, true, [], [1, 2]]) {
    const result = Config['~standard'].validate(input)
    assert.ok(Array.isArray(result.issues) && result.issues.length > 0)
    assert.equal('value' in result, false)
    assert.equal(typeof result.issues[0].message, 'string')
  }
  const unknown = Config['~standard'].validate({ refreshSeconds: 30, nope: 1 })
  assert.ok(unknown.issues.some((issue) => /unknown config field "nope"/.test(issue.message)))
})

test('ranges: refreshSeconds 5..300 and servePort 1..65535 are integer-only', () => {
  const schema = Config['~standard']
  for (const bad of [4, 301, 5.5, '20', null, NaN]) {
    assert.ok(schema.validate({ refreshSeconds: bad }).issues, `refreshSeconds=${String(bad)} should fail`)
  }
  for (const good of [5, 20, 300]) {
    assert.equal(schema.validate({ refreshSeconds: good }).value.refreshSeconds, good)
  }
  for (const bad of [0, 65536, 8443.5, '8443', null, Infinity]) {
    assert.ok(schema.validate({ servePort: bad }).issues, `servePort=${String(bad)} should fail`)
  }
  for (const good of [1, 443, 65535]) {
    assert.equal(schema.validate({ servePort: good }).value.servePort, good)
  }
  for (const key of ['autoDiscover', 'confirmBeforeOpen', 'showOffline']) {
    assert.ok(schema.validate({ [key]: 'true' }).issues, `${key} must be a boolean`)
    assert.equal(schema.validate({ [key]: false }).value[key], false)
  }
})

test('tailscalePath: string, trimmed, bounded, no control characters', () => {
  const schema = Config['~standard']
  assert.equal(schema.validate({ tailscalePath: '  ' }).value.tailscalePath, '')
  assert.ok(schema.validate({ tailscalePath: 42 }).issues)
  assert.ok(schema.validate({ tailscalePath: 'a'.repeat(LIMITS.maxTailscalePath + 1) }).issues)
  assert.equal(schema.validate({ tailscalePath: 'a'.repeat(LIMITS.maxTailscalePath) }).value.tailscalePath.length, LIMITS.maxTailscalePath)
  assert.ok(schema.validate({ tailscalePath: 'bad\npath' }).issues)
})

test('manualHosts: array bounds, object shape, name bound, URL scheme and credentials', () => {
  const schema = Config['~standard']
  const good = (i) => ({ name: `host-${i}`, url: `https://host-${i}.example.com:8443/` })

  assert.equal(schema.validate({ manualHosts: Array.from({ length: 20 }, (_, i) => good(i)) }).value.manualHosts.length, 20)
  const tooMany = schema.validate({ manualHosts: Array.from({ length: 21 }, (_, i) => good(i)) })
  assert.ok(tooMany.issues.some((issue) => /at most 20 entries/.test(issue.message)))

  assert.ok(schema.validate({ manualHosts: 'nope' }).issues)
  assert.ok(schema.validate({ manualHosts: [null] }).issues)
  assert.ok(schema.validate({ manualHosts: [{ name: 1, url: 'https://a.example.com' }] }).issues)
  assert.ok(schema.validate({ manualHosts: [{ name: 'a', url: 1 }] }).issues)
  assert.ok(schema.validate({ manualHosts: [{ name: 'a'.repeat(81), url: 'https://a.example.com' }] }).issues)
  assert.equal(schema.validate({ manualHosts: [{ name: 'a'.repeat(80), url: 'https://a.example.com' }] }).value.manualHosts[0].name.length, 80)

  // Trimming applies before the name length check.
  assert.equal(schema.validate({ manualHosts: [{ name: '  ' + 'a'.repeat(80) + '  ', url: 'https://a.example.com' }] }).value.manualHosts[0].name.length, 80)

  for (const url of [
    'ftp://example.com/',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'not a url',
    'https://',
    'https://user:pass@example.com/',
    'https://user@example.com/',
    'http://:pass@example.com/',
    'https://example.com/\nheader',
    'https://example.com/\n',
  ]) {
    assert.ok(schema.validate({ manualHosts: [{ name: 'x', url }] }).issues, `url should be rejected: ${JSON.stringify(url)}`)
  }
  for (const url of ['https://example.com', 'http://example.com:8080/path?x=1#h', 'https://[::1]:8443/']) {
    assert.equal(schema.validate({ manualHosts: [{ name: 'x', url }] }).issues, undefined, `url should be accepted: ${url}`)
  }
})

test('manualUrlIssue: friendly reasons without echoing the URL', () => {
  assert.equal(manualUrlIssue('https://example.com/a'), null)
  assert.match(manualUrlIssue('ftp://example.com'), /http or https/)
  assert.match(manualUrlIssue('https://u:p@example.com'), /username or/)
  assert.match(manualUrlIssue(''), /empty/)
  assert.match(manualUrlIssue('https://example.com/\u0000'), /control characters/)
  assert.equal(manualUrlIssue(123), 'url must be a string')
})

test('validateConfigPatch: partial patches return only provided fields; empty patch is valid', () => {
  assert.deepEqual(validateConfigPatch({}), { ok: true, value: {} })
  assert.deepEqual(validateConfigPatch({ refreshSeconds: 30 }), { ok: true, value: { refreshSeconds: 30 } })
  assert.deepEqual(validateConfigPatch({ manualHosts: [{ name: ' A ', url: ' https://a.example.com ' }] }), {
    ok: true,
    value: { manualHosts: [{ name: 'A', url: 'https://a.example.com' }] },
  })
  for (const bad of [null, [], 'x', 1]) {
    const result = validateConfigPatch(bad)
    assert.equal(result.ok, false)
    assert.ok(result.issues.length > 0)
  }
  const bad = validateConfigPatch({ servePort: 0, unknown: 1, manualHosts: [{ name: 'x', url: 'javascript:alert(1)' }] })
  assert.equal(bad.ok, false)
  const joined = formatIssues(bad.issues)
  assert.match(joined, /servePort/)
  assert.match(joined, /unknown/)
  assert.match(joined, /manualHosts\[0\]\.url/)
  assert.equal(joined.includes('javascript'), false)
})
