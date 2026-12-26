import test from 'node:test'
import assert from 'node:assert/strict'

import {
  MAX_HOSTS,
  buildHosts,
  buildLocalSelf,
  buildRemoteUrl,
  normalizeManualUrl,
  normalizeUserId,
  parseStatusJson,
  wrapBigUserIds,
} from '../../lib/host/discovery.js'

const SELF_UID = '1234567890123456789'
const FOREIGN_UID = '1234567890123456790'

// Raw text: big UserIDs are written as JSON numbers on purpose so the parser
// itself must preserve them (JS Number would round both to ...6800).
const STATUS_RUNNING = `{
  "Version": "1.80.0",
  "BackendState": "Running",
  "Self": {
    "ID": "nSelf",
    "HostName": "my-pc",
    "DNSName": "my-pc.tailnet-xxxx.ts.net.",
    "OS": "windows",
    "UserID": 1234567890123456789,
    "TailscaleIPs": ["100.64.0.1", "fd7a:115c:a1e0::1"],
    "Online": true,
    "Tags": []
  },
  "Peer": {
    "online": { "ID": "nOnline", "HostName": "mac-mini", "DNSName": "mac-mini.tailnet-xxxx.ts.net.", "OS": "macOS", "UserID": 1234567890123456789, "TailscaleIPs": ["100.64.0.2"], "Online": true, "LastSeen": "2026-12-25T08:00:00Z" },
    "offline": { "ID": "nOffline", "HostName": "old-pc", "DNSName": "old-pc.tailnet-xxxx.ts.net.", "OS": "linux", "UserID": 1234567890123456789, "TailscaleIPs": ["100.64.0.3"], "Online": false, "LastSeen": "2025-12-01T00:00:00Z" },
    "alpha": { "ID": "nAlpha", "HostName": "alpha-pi", "DNSName": "alpha-pi.tailnet-xxxx.ts.net.", "OS": "linux", "UserID": 1234567890123456789, "TailscaleIPs": ["100.64.0.4"], "Online": true, "LastSeen": "2026-12-25T08:10:00Z", "AltSharerUserID": 0 },
    "alt-empty": { "ID": "nAltEmpty", "HostName": "alt-ok", "DNSName": "alt-ok.tailnet-xxxx.ts.net.", "OS": "linux", "UserID": 1234567890123456789, "Online": true, "AltSharerUserID": "" },
    "tagged": { "ID": "nTagged", "HostName": "tagged-box", "DNSName": "tagged-box.tailnet-xxxx.ts.net.", "OS": "linux", "UserID": 1234567890123456789, "Online": true, "Tags": ["tag:server"] },
    "shared": { "ID": "nShared", "HostName": "shared-box", "DNSName": "shared-box.tailnet-xxxx.ts.net.", "OS": "linux", "UserID": 1234567890123456789, "Online": true, "ShareeNode": true },
    "alt-sharer": { "ID": "nAltSharer", "HostName": "alt-shared", "DNSName": "alt-shared.tailnet-xxxx.ts.net.", "OS": "linux", "UserID": 1234567890123456789, "Online": true, "AltSharerUserID": 999 },
    "expired": { "ID": "nExpired", "HostName": "expired-box", "DNSName": "expired-box.tailnet-xxxx.ts.net.", "OS": "linux", "UserID": 1234567890123456789, "Online": true, "Expired": true },
    "foreign": { "ID": "nForeign", "HostName": "foreign-box", "DNSName": "foreign-box.tailnet-xxxx.ts.net.", "OS": "linux", "UserID": 1234567890123456790, "Online": true },
    "clone-self-flag": { "ID": "nClone", "HostName": "clone-self-flag", "DNSName": "clone-self-flag.tailnet-xxxx.ts.net.", "OS": "linux", "UserID": 1234567890123456789, "Online": true, "Self": true },
    "clone-self-id": { "ID": "nSelf", "HostName": "clone-self-id", "DNSName": "clone-self-id.tailnet-xxxx.ts.net.", "OS": "linux", "UserID": 1234567890123456789, "Online": true }
  },
  "User": {
    "1234567890123456789": { "ID": 1234567890123456789, "LoginName": "alice@example.com", "DisplayName": "Alice" }
  },
  "CurrentTailnet": { "Name": "tailnet-xxxx.ts.net", "MagicDNSSuffix": "tailnet-xxxx.ts.net", "MagicDNSEnabled": true }
}`

const runningConfig = (overrides = {}) => ({
  autoDiscover: true,
  confirmBeforeOpen: true,
  showOffline: true,
  servePort: 8443,
  refreshSeconds: 20,
  manualHosts: [],
  tailscalePath: '',
  ...overrides,
})

function statusWith(mutator) {
  const base = {
    BackendState: 'Running',
    Self: {
      ID: 'nSelf',
      HostName: 'my-pc',
      DNSName: 'my-pc.tailnet-xxxx.ts.net.',
      OS: 'windows',
      UserID: SELF_UID,
      TailscaleIPs: ['100.64.0.1'],
      Online: true,
    },
    Peer: {
      a: { ID: 'nA', HostName: 'peer-a', DNSName: 'peer-a.tailnet-xxxx.ts.net.', UserID: SELF_UID, Online: true, OS: 'linux' },
    },
    User: { [SELF_UID]: { ID: SELF_UID, LoginName: 'alice@example.com', DisplayName: 'Alice' } },
    CurrentTailnet: { MagicDNSSuffix: 'tailnet-xxxx.ts.net' },
  }
  mutator(base)
  return base
}

test('parseStatusJson: 64-bit UserID and numeric User.ID survive as canonical strings', () => {
  const parsed = parseStatusJson(STATUS_RUNNING)
  assert.equal(parsed.Self.UserID, SELF_UID)
  assert.equal(typeof parsed.Self.UserID, 'string')
  assert.equal(parsed.Peer.online.UserID, SELF_UID)
  assert.equal(parsed.Peer.foreign.UserID, FOREIGN_UID)
  assert.equal(parsed.User[SELF_UID].ID, SELF_UID)
  // Sanity: a JS Number literal would have merged these two IDs.
  assert.equal(Number(SELF_UID), Number(FOREIGN_UID))

  // Non-numeric / already-string ID fields are not touched.
  assert.equal(parsed.Self.ID, 'nSelf')
  const wrapped = wrapBigUserIds('{"ID":"n1","UserID": 42}')
  assert.equal(JSON.parse(wrapped).ID, 'n1')
  assert.equal(JSON.parse(wrapped).UserID, '42')
  // Keep the lookahead's bracket terminator: reducing the character class
  // when clearing a useless escape once dropped `]` and silently changed behavior.
  assert.equal(wrapBigUserIds('{"UserID": 42]'), '{"UserID": "42"]')
  assert.equal(wrapBigUserIds('{"ID": 7]'), '{"ID": "7"]')
  assert.throws(() => parseStatusJson(''))
  assert.throws(() => parseStatusJson('[]'))
  assert.throws(() => parseStatusJson('not json'))
})

test('normalizeUserId: canonical digit strings, null for missing/zero/non-numeric', () => {
  assert.equal(normalizeUserId('1234567890123456789'), '1234567890123456789')
  assert.equal(normalizeUserId('000123'), '123')
  assert.equal(normalizeUserId(0), null)
  assert.equal(normalizeUserId('0'), null)
  assert.equal(normalizeUserId('000'), null)
  assert.equal(normalizeUserId(''), null)
  assert.equal(normalizeUserId(null), null)
  assert.equal(normalizeUserId(undefined), null)
  assert.equal(normalizeUserId('abc'), null)
  assert.equal(normalizeUserId(12n), '12')
  assert.equal(normalizeUserId(0n), null)
})

test('buildRemoteUrl: valid hostname only, literal port, query dshHostView=1', () => {
  assert.equal(buildRemoteUrl('mac-mini.tailnet-xxxx.ts.net.', 8443), 'https://mac-mini.tailnet-xxxx.ts.net:8443/?dshHostView=1')
  assert.equal(buildRemoteUrl('MAC-MINI.tailnet-xxxx.ts.net', 443), 'https://mac-mini.tailnet-xxxx.ts.net:443/?dshHostView=1')
  for (const bad of [
    '',
    null,
    undefined,
    'https://mac-mini.tailnet-xxxx.ts.net',
    'mac-mini.tailnet-xxxx.ts.net/path',
    'mac-mini:8443',
    'mac mini.tailnet-xxxx.ts.net',
    'bad_host.example.com',
    '-bad.example.com',
    'bad..example.com',
    'a'.repeat(64) + '.example.com',
    'a'.repeat(254),
  ]) {
    assert.equal(buildRemoteUrl(bad, 8443), null, `should reject ${String(bad)}`)
  }
  assert.equal(buildRemoteUrl('mac-mini.example.com', 0), null)
  assert.equal(buildRemoteUrl('mac-mini.example.com', 65536), null)
  assert.equal(buildRemoteUrl('mac-mini.example.com', 8443.5), null)
})

test('normalizeManualUrl: merges dshHostView=1, preserves query/fragment, rejects credentials and non-http(s)', () => {
  assert.equal(normalizeManualUrl('https://lab.example.com:8443/path?x=1#frag'), 'https://lab.example.com:8443/path?x=1&dshHostView=1#frag')
  assert.equal(normalizeManualUrl('http://plain.example.com'), 'http://plain.example.com/?dshHostView=1')
  assert.equal(normalizeManualUrl('https://e.example.com/?dshHostView=1&a=2'), 'https://e.example.com/?dshHostView=1&a=2')
  assert.equal(normalizeManualUrl('https://e.example.com/?dshHostView=0&a=2'), 'https://e.example.com/?dshHostView=1&a=2')
  assert.equal(normalizeManualUrl('https://e.example.com/?a=1&a=2'), 'https://e.example.com/?a=1&a=2&dshHostView=1')
  assert.equal(normalizeManualUrl('  https://e.example.com/  '), 'https://e.example.com/?dshHostView=1')

  for (const bad of [
    '',
    '   ',
    'ftp://e.example.com/',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'https://user:pass@e.example.com/',
    'https://user@e.example.com/',
    'http://:pass@e.example.com/',
    'not a url',
    'https://e.example.com/\n',
    null,
    42,
  ]) {
    assert.equal(normalizeManualUrl(bad), null, `should reject ${JSON.stringify(bad)}`)
  }
})

test('buildHosts: no status returns local self first with local identity only', () => {
  const result = buildHosts({ status: null, config: runningConfig(), hostname: 'my-pc', platform: 'win32' })
  assert.deepEqual(result.self, buildLocalSelf('my-pc', 'win32'))
  assert.deepEqual(result.self, {
    id: 'self',
    name: '本机',
    hostName: 'my-pc',
    dnsName: null,
    ip: null,
    os: 'win32',
    online: true,
    self: true,
    lastSeen: null,
    source: 'local',
    remoteUrl: null,
  })
  assert.deepEqual(result.hosts, [result.self])
  assert.equal(result.account, null)
  assert.deepEqual(result.notices, [])
})

test('buildHosts: Running filters shared/tagged/expired/foreign/self and keeps online+offline same-account peers', () => {
  const status = parseStatusJson(STATUS_RUNNING)
  const result = buildHosts({ status, config: runningConfig(), hostname: 'local-pc', platform: 'win32' })

  // Self comes from Tailscale, trailing DNS dot removed, first IP chosen.
  assert.deepEqual(result.self, {
    id: 'self',
    name: '本机',
    hostName: 'my-pc',
    dnsName: 'my-pc.tailnet-xxxx.ts.net',
    ip: '100.64.0.1',
    os: 'windows',
    online: true,
    self: true,
    lastSeen: null,
    source: 'tailscale',
    remoteUrl: null,
  })
  assert.equal(result.hosts[0], result.self)

  assert.deepEqual(result.account, {
    loginName: 'alice@example.com',
    displayName: 'Alice',
    tailnet: 'tailnet-xxxx.ts.net',
  })

  // AltSharerUserID 0 and "" both pass the filter; online sorted by name
  // (alpha-pi, alt-ok, mac-mini) then offline (old-pc).
  assert.deepEqual(
    result.hosts.map((host) => host.name),
    ['本机', 'alpha-pi', 'alt-ok', 'mac-mini', 'old-pc'],
  )
  const names = result.hosts.map((host) => host.name)
  for (const excluded of ['tagged-box', 'shared-box', 'alt-shared', 'expired-box', 'foreign-box', 'clone-self-flag', 'clone-self-id']) {
    assert.equal(names.includes(excluded), false, `${excluded} must be excluded`)
  }

  const mac = result.hosts.find((host) => host.hostName === 'mac-mini')
  assert.deepEqual(mac, {
    id: 'nOnline',
    name: 'mac-mini',
    hostName: 'mac-mini',
    dnsName: 'mac-mini.tailnet-xxxx.ts.net',
    ip: '100.64.0.2',
    os: 'macOS',
    online: true,
    self: false,
    lastSeen: '2026-12-25T08:00:00Z',
    source: 'tailscale',
    remoteUrl: 'https://mac-mini.tailnet-xxxx.ts.net:8443/?dshHostView=1',
  })
  const oldPc = result.hosts.find((host) => host.hostName === 'old-pc')
  assert.equal(oldPc.online, false)
  assert.equal(oldPc.lastSeen, '2025-12-01T00:00:00Z')
  assert.equal(oldPc.remoteUrl, 'https://old-pc.tailnet-xxxx.ts.net:8443/?dshHostView=1')
  assert.equal(result.notices.length, 0)
})

test('buildHosts: showOffline=false filters offline peers but never manual hosts', () => {
  const status = parseStatusJson(STATUS_RUNNING)
  const config = runningConfig({
    showOffline: false,
    manualHosts: [{ name: 'Lab', url: 'https://lab.example.com/' }],
  })
  const result = buildHosts({ status, config, hostname: 'local-pc', platform: 'win32' })
  const names = result.hosts.map((host) => host.name)
  assert.equal(names.includes('old-pc'), false)
  assert.equal(names.includes('mac-mini'), true)
  assert.equal(names[1], 'Lab')
  assert.equal(result.hosts.find((host) => host.source === 'manual').online, true)
})

test('buildHosts: autoDiscover=false adds no Tailscale peers but keeps manual hosts and account', () => {
  const status = parseStatusJson(STATUS_RUNNING)
  const config = runningConfig({ autoDiscover: false, manualHosts: [{ name: 'Lab', url: 'https://lab.example.com/' }] })
  const result = buildHosts({ status, config, hostname: 'local-pc', platform: 'win32' })
  assert.deepEqual(result.hosts.map((host) => host.name), ['本机', 'Lab'])
  assert.equal(result.hosts[0].source, 'tailscale')
  assert.ok(result.account)
  assert.equal(result.notices.some((notice) => /Automatic discovery is off/.test(notice.message)), false)
})

test('buildHosts: wrong account is excluded by lossless 64-bit comparison (neighboring IDs differ)', () => {
  const status = parseStatusJson(STATUS_RUNNING)
  const result = buildHosts({ status, config: runningConfig(), hostname: 'local-pc', platform: 'win32' })
  assert.equal(result.hosts.some((host) => host.hostName === 'foreign-box'), false)
  // The fixture's foreign ID differs only in the last digit from Self.
  assert.notEqual(SELF_UID, FOREIGN_UID)

  // Additionally prove the comparison works at the boundary of 2^53.
  const boundary = statusWith((s) => {
    s.Self.UserID = SELF_UID
    s.Peer.boundary = { ID: 'nB', HostName: 'boundary', DNSName: 'boundary.tailnet-xxxx.ts.net.', UserID: SELF_UID, Online: true }
  })
  const parsed = parseStatusJson(JSON.stringify(boundary).replace(`"UserID":"${SELF_UID}"`, `"UserID":${SELF_UID}`))
  const found = buildHosts({ status: parsed, config: runningConfig(), hostname: 'local-pc', platform: 'win32' })
  assert.equal(found.hosts.some((host) => host.hostName === 'boundary'), true)
})

test('buildHosts: tagged Self -> no auto discovery, notice, manual+self remain', () => {
  const status = statusWith((s) => {
    s.Self.Tags = ['tag:server']
  })
  const config = runningConfig({ manualHosts: [{ name: 'Lab', url: 'https://lab.example.com/' }] })
  const result = buildHosts({ status, config, hostname: 'local-pc', platform: 'win32' })
  assert.deepEqual(result.hosts.map((host) => host.name), ['本机', 'Lab'])
  assert.equal(result.hosts.some((host) => host.source === 'tailscale' && host.self === false), false)
  assert.ok(result.notices.some((notice) => /tagged/.test(notice.message)))
})

test('buildHosts: missing or zero Self.UserID -> no auto discovery, notice', () => {
  for (const mutate of [(s) => { delete s.Self.UserID }, (s) => { s.Self.UserID = 0 }]) {
    const status = statusWith(mutate)
    const result = buildHosts({ status, config: runningConfig(), hostname: 'local-pc', platform: 'win32' })
    assert.deepEqual(result.hosts.map((host) => host.name), ['本机'])
    assert.ok(result.notices.some((notice) => /user ID/.test(notice.message)), JSON.stringify(result.notices))
  }
})

test('buildHosts: Running without Self falls back to local self and explains', () => {
  const status = statusWith((s) => { delete s.Self })
  const result = buildHosts({ status, config: runningConfig(), hostname: 'local-pc', platform: 'win32' })
  assert.equal(result.self.source, 'local')
  assert.equal(result.self.dnsName, null)
  assert.deepEqual(result.hosts.map((host) => host.name), ['本机'])
  assert.ok(result.notices.some((notice) => /did not include this computer/.test(notice.message)))
})

test('buildHosts: NeedsLogin / Stopped return local self only, even when stale Self/Peer data exists', () => {
  for (const backendState of ['NeedsLogin', 'Stopped', 'Starting']) {
    const status = statusWith((s) => { s.BackendState = backendState })
    const result = buildHosts({ status, config: runningConfig(), hostname: 'local-pc', platform: 'win32' })
    assert.deepEqual(result.hosts, [buildLocalSelf('local-pc', 'win32')])
    assert.equal(result.account, null)
    assert.equal(result.self.source, 'local')
  }
})

test('buildHosts: manual hosts merge with normalized URLs and appear in configured order after self', () => {
  const status = parseStatusJson(STATUS_RUNNING)
  const config = runningConfig({
    manualHosts: [
      { name: 'Lab', url: 'https://lab.example.com:8443/path?x=1#frag' },
      { name: '', url: 'http://plain.example.com' },
      { name: 'Existing', url: 'https://e.example.com/?dshHostView=1&a=2' },
    ],
  })
  const result = buildHosts({ status, config, hostname: 'local-pc', platform: 'win32' })
  const manual = result.hosts.filter((host) => host.source === 'manual')
  assert.deepEqual(manual.map((host) => host.name), ['Lab', 'plain.example.com', 'Existing'])
  assert.deepEqual(manual.map((host) => host.remoteUrl), [
    'https://lab.example.com:8443/path?x=1&dshHostView=1#frag',
    'http://plain.example.com/?dshHostView=1',
    'https://e.example.com/?dshHostView=1&a=2',
  ])
  assert.deepEqual(manual[0], {
    id: 'manual:0',
    name: 'Lab',
    hostName: 'lab.example.com',
    dnsName: null,
    ip: null,
    os: '',
    online: true,
    self: false,
    lastSeen: null,
    source: 'manual',
    remoteUrl: 'https://lab.example.com:8443/path?x=1&dshHostView=1#frag',
  })
  // self -> manual (config order) -> online (sorted) -> offline
  assert.deepEqual(
    result.hosts.map((host) => `${host.source}:${host.name}`),
    ['tailscale:本机', 'manual:Lab', 'manual:plain.example.com', 'manual:Existing', 'tailscale:alpha-pi', 'tailscale:alt-ok', 'tailscale:mac-mini', 'tailscale:old-pc'],
  )
})

test('buildHosts: invalid manual hosts are ignored with notices that never echo URLs or credentials', () => {
  const config = runningConfig({
    manualHosts: [
      { name: 'Good', url: 'https://good.example.com/' },
      { name: 'Ftp', url: 'ftp://secret-host.example/' },
      { name: 'Creds', url: 'https://alice:s3cr3tValue@creds-host.example/' },
      { name: 'x'.repeat(81), url: 'https://long-name.example/' },
      { name: 'Bad Host', url: 'https://bad host.example/' },
      { name: 'Good2', url: 'https://good2.example.com/' },
    ],
  })
  const result = buildHosts({ status: null, config, hostname: 'local-pc', platform: 'win32' })
  assert.deepEqual(result.hosts.map((host) => host.name), ['本机', 'Good', 'Good2'])
  assert.equal(result.hosts[1].id, 'manual:0')
  assert.equal(result.hosts[2].id, 'manual:5')
  assert.equal(result.notices.length, 4)
  for (const notice of result.notices) {
    assert.equal(notice.level, 'warn')
    assert.match(notice.message, /^Ignored manual host #\d+:/)
    assert.equal(/secret-host|s3cr3tValue|alice:|creds-host|long-name|bad host/i.test(notice.message), false, notice.message)
  }
})

test('buildHosts: duplicate names get a short DNS suffix; manual names stay as typed', () => {
  const status = statusWith((s) => {
    s.Peer = {
      p1: { ID: 'nP1', HostName: 'mac-mini', DNSName: 'mac-mini.tailnet-xxxx.ts.net.', UserID: SELF_UID, Online: true },
      p2: { ID: 'nP2', HostName: 'mac-mini', DNSName: 'mac-mini-1.tailnet-xxxx.ts.net.', UserID: SELF_UID, Online: true },
    }
  })
  const config = runningConfig({ manualHosts: [{ name: 'mac-mini', url: 'https://mac-mini.example.com/' }] })
  const result = buildHosts({ status, config, hostname: 'local-pc', platform: 'win32' })
  const names = result.hosts.map((host) => host.name)
  assert.equal(new Set(names).size, names.length, `names must be unique: ${JSON.stringify(names)}`)
  assert.equal(names[0], '本机')
  assert.equal(names[1], 'mac-mini') // manual keeps user text and position
  assert.equal(names.includes('mac-mini (tailnet-xxxx.ts.net)'), true)
  assert.equal(names.includes('mac-mini (mac-mini-1)'), true)

  // Two Tailscale peers colliding with each other (no manual) use the first DNS
  // label when it differs, and the tailnet suffix when the first label is the name.
  const peerOnly = buildHosts({ status, config: runningConfig(), hostname: 'local-pc', platform: 'win32' })
  assert.deepEqual(peerOnly.hosts.map((host) => host.name), ['本机', 'mac-mini (mac-mini-1)', 'mac-mini (tailnet-xxxx.ts.net)'])
})

test('buildHosts: Name prefers HostName, falls back to DNS label; invalid DNS never becomes a URL', () => {
  const status = statusWith((s) => {
    s.Peer = {
      noHost: { ID: 'nNoHost', DNSName: 'dns-only.tailnet-xxxx.ts.net.', UserID: SELF_UID, Online: true },
      badDns: { ID: 'nBadDns', HostName: 'weird', DNSName: 'not a host!', UserID: SELF_UID, Online: true },
      noDns: { ID: 'nNoDns', HostName: 'bare', UserID: SELF_UID, Online: true },
    }
  })
  const result = buildHosts({ status, config: runningConfig(), hostname: 'local-pc', platform: 'win32' })
  const dnsOnly = result.hosts.find((host) => host.id === 'nNoHost')
  assert.equal(dnsOnly.name, 'dns-only')
  assert.equal(dnsOnly.hostName, '')
  assert.equal(dnsOnly.remoteUrl, 'https://dns-only.tailnet-xxxx.ts.net:8443/?dshHostView=1')
  const weird = result.hosts.find((host) => host.id === 'nBadDns')
  assert.equal(weird.name, 'weird')
  assert.equal(weird.dnsName, 'not a host!')
  assert.equal(weird.remoteUrl, null)
  const bare = result.hosts.find((host) => host.id === 'nNoDns')
  assert.equal(bare.dnsName, null)
  assert.equal(bare.remoteUrl, null)
})

test('buildHosts: online sorted by name, offline sorted by name, manual order untouched', () => {
  const peers = {}
  const entries = [
    ['zeta', true],
    ['Alpha', true],
    ['beta', true],
    ['offline-z', false],
    ['offline-a', false],
  ]
  for (const [name, online] of entries) {
    peers[name] = { ID: `n-${name}`, HostName: name, DNSName: `${name.toLowerCase()}.tailnet-xxxx.ts.net.`, UserID: SELF_UID, Online: online }
  }
  const status = statusWith((s) => { s.Peer = peers })
  const config = runningConfig({
    manualHosts: [
      { name: 'Zulu', url: 'https://zulu.example.com/' },
      { name: 'Yankee', url: 'https://yankee.example.com/' },
    ],
  })
  const result = buildHosts({ status, config, hostname: 'local-pc', platform: 'win32' })
  assert.deepEqual(result.hosts.map((host) => `${host.source}:${host.name}`), [
    'tailscale:本机',
    'manual:Zulu',
    'manual:Yankee',
    'tailscale:Alpha',
    'tailscale:beta',
    'tailscale:zeta',
    'tailscale:offline-a',
    'tailscale:offline-z',
  ])
})

test('buildHosts: at most 40 hosts, keeping self and manual priority, with an info notice', () => {
  const peers = {}
  for (let i = 0; i < 50; i += 1) {
    const name = `node-${String(i).padStart(2, '0')}`
    peers[`p${i}`] = { ID: `n${i}`, HostName: name, DNSName: `${name}.tailnet-xxxx.ts.net.`, UserID: SELF_UID, Online: true }
  }
  const status = statusWith((s) => { s.Peer = peers })
  const config = runningConfig({
    manualHosts: [
      { name: 'Manual A', url: 'https://a.example.com/' },
      { name: 'Manual B', url: 'https://b.example.com/' },
    ],
  })
  const result = buildHosts({ status, config, hostname: 'local-pc', platform: 'win32' })
  assert.equal(result.hosts.length, MAX_HOSTS)
  assert.equal(result.hosts.length, 40)
  assert.equal(result.hosts[0].self, true)
  assert.equal(result.hosts[1].name, 'Manual A')
  assert.equal(result.hosts[2].name, 'Manual B')
  assert.equal(result.hosts[3].name, 'node-00')
  assert.equal(result.hosts[39].name, 'node-36')
  assert.ok(result.notices.some((notice) => notice.level === 'info' && /40/.test(notice.message) && /53/.test(notice.message)))
})

test('buildHosts: account falls back gracefully when User data is incomplete', () => {
  const base = parseStatusJson(STATUS_RUNNING)

  const noUsers = { ...base, User: undefined }
  const r1 = buildHosts({ status: noUsers, config: runningConfig(), hostname: 'local-pc', platform: 'win32' })
  assert.equal(r1.account, null)

  const displayOnly = { ...base, User: { [SELF_UID]: { LoginName: 'bob@example.com' } } }
  const r2 = buildHosts({ status: displayOnly, config: runningConfig(), hostname: 'local-pc', platform: 'win32' })
  assert.deepEqual(r2.account, { loginName: 'bob@example.com', displayName: 'bob@example.com', tailnet: 'tailnet-xxxx.ts.net' })

  const noTailnet = { ...base, CurrentTailnet: undefined }
  const r3 = buildHosts({ status: noTailnet, config: runningConfig(), hostname: 'local-pc', platform: 'win32' })
  assert.equal(r3.account.tailnet, 'tailnet-xxxx.ts.net')
})

test('buildHosts: custom servePort flows into peer/host remoteUrl but not self', () => {
  const status = parseStatusJson(STATUS_RUNNING)
  const result = buildHosts({ status, config: runningConfig({ servePort: 9443 }), hostname: 'local-pc', platform: 'win32' })
  assert.equal(result.hosts[0].remoteUrl, null)
  const mac = result.hosts.find((host) => host.hostName === 'mac-mini')
  assert.equal(mac.remoteUrl, 'https://mac-mini.tailnet-xxxx.ts.net:9443/?dshHostView=1')
})
