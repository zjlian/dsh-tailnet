import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { inspectAll, inspectTailnet } from '../../lib/host/inspect.js'
import {
  ZEROTIER_NOTICE_DISCONNECTED,
  inspectZeroTier,
  probeDshLogin,
  zerotierScanCandidates,
  zerotierDataDirCandidates,
} from '../../lib/host/zerotier.js'
import { createFallbackState, createTailnetService } from '../../lib/host/service.js'
import { STATE_PATH, request, startApp } from './helpers.mjs'

const NET_A = 'aaaaaaaaaaaaaaaa'
const NET_B = 'bbbbbbbbbbbbbbbb'
const NET_C = 'cccccccccccccccc'
const NET_D = 'dddddddddddddddd'
const NET_E = 'eeeeeeeeeeeeeeee'
const TOKEN = 'zt-central-test-token-9f3a7c5e'
const API_BASE = 'https://central.example.test/api/v1'
const NOW = 1800000000000
const TS_UID = 1234567890
const TS_CLI = '/usr/bin/tailscale'

function tempRoot(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-tailnet-zt-'))
  t.after(() => {
    try {
      fs.rmSync(dir, { recursive: true, force: true })
    } catch {
      // Best-effort cleanup only.
    }
  })
  return dir
}

function makeDataDir(t, files = {}) {
  const dir = tempRoot(t)
  const networksDir = path.join(dir, 'networks.d')
  fs.mkdirSync(networksDir, { recursive: true })
  for (const [name, content] of Object.entries(files)) {
    fs.writeFileSync(path.join(networksDir, name), content, 'utf8')
  }
  return { dir, networksDir }
}

function conf(id, name) {
  return `v=0000000000000007\nnwid=${id}\nn=${name}\n`
}

function adapterFor(id, ...addresses) {
  return { [`ZeroTier One [${id}]`]: addresses.map((address) => ({ family: 'IPv4', address })) }
}

/**
 * Central member fixture. Defaults to an authorized, online, fresh member with
 * one valid IPv4; individual tests override fields (including setting `online`
 * to undefined to exercise lastSeen-based liveness).
 */
function member(overrides = {}) {
  const { config, ...rest } = overrides
  return {
    nodeId: 'a000000001',
    name: 'Member',
    description: '',
    lastSeen: NOW - 10_000,
    online: true,
    config: { authorized: true, ipAssignments: ['10.77.0.11'], ...(config ?? {}) },
    ...rest,
  }
}

function makeWorld(t, {
  members = [],
  networkName = 'Zeta Net',
  localIps = ['10.77.0.5'],
  id = NET_A,
  config = {},
  now = NOW,
} = {}) {
  const { dir } = makeDataDir(t, { [`${id}.conf`]: conf(id, networkName) })
  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push({ url, init })
    return { ok: true, status: 200, json: async () => members }
  }
  const options = {
    zerotierDataDir: dir,
    interfaces: () => ({ [`ZeroTier One [${id}]`]: localIps.map((address) => ({ family: 'IPv4', address })) }),
    env: { ZEROTIER_CENTRAL_TOKEN: TOKEN },
    apiBase: API_BASE,
    config: { showOffline: true, ...config },
    now,
    fetchImpl,
  }
  return { id, dir, calls, members, fetchImpl, options }
}

/**
 * Isolated options with no Tailscale CLI and no ZeroTier data/adapters. Tests
 * that need a real tailnet/ZeroTier world spread their own options after this.
 */
function isolatedOptions(missingDir, extra = {}) {
  return {
    platform: 'linux',
    env: {},
    hostname: 'local-pc',
    exists: () => false,
    exec: async () => { throw new Error('tailscale must not run') },
    zerotierDataDir: missingDir,
    interfaces: () => ({}),
    ...extra,
  }
}

function tsStatus({ peers = null, self = {} } = {}) {
  return JSON.stringify({
    BackendState: 'Running',
    Self: {
      ID: 'nSelf',
      HostName: 'my-pc',
      DNSName: 'my-pc.tailnet-xxxx.ts.net.',
      OS: 'windows',
      UserID: TS_UID,
      TailscaleIPs: ['100.64.0.1'],
      Online: true,
      ...self,
    },
    Peer: peers ?? {
      mac: {
        ID: 'nMac',
        HostName: 'mac-mini',
        DNSName: 'mac-mini.tailnet-xxxx.ts.net.',
        OS: 'macOS',
        UserID: TS_UID,
        TailscaleIPs: ['100.64.0.2'],
        Online: true,
      },
    },
    User: { [String(TS_UID)]: { ID: TS_UID, LoginName: 'alice@example.com', DisplayName: 'Alice' } },
    CurrentTailnet: { MagicDNSSuffix: 'tailnet-xxxx.ts.net' },
  })
}

function tailnetRunning(status = tsStatus()) {
  return {
    platform: 'linux',
    env: {},
    hostname: 'local-pc',
    exists: (candidate) => candidate === TS_CLI,
    exec: async (file, args) => {
      if (args[0] === 'status') return { stdout: status, stderr: '' }
      if (args[0] === 'serve') return { stdout: '{}', stderr: '' }
      throw new Error('unexpected tailscale arguments')
    },
  }
}

test('local: no data dir and no ZeroTier adapters -> installed/running false, empty state, no hosts/notices', async (t) => {
  const missing = path.join(tempRoot(t), 'missing')
  const result = await inspectZeroTier({
    zerotierDataDir: missing,
    interfaces: () => ({}),
    env: {},
    platform: 'win32',
  })
  assert.deepEqual(result.zerotier, {
    installed: false,
    running: false,
    dataDir: '',
    networks: [],
    central: { configured: false, ok: false, discovered: 0, error: null },
    scan: { enabled: false, found: 0 },
    error: null,
  })
  assert.deepEqual(result.hosts, [])
  assert.deepEqual(result.notices, [])
})

test('local: parses *.conf, maps adapter IPs by nwid, skips .local.conf/invalid ids, sorts by name then id', async (t) => {
  const { dir } = makeDataDir(t, {
    [`${NET_A}.conf`]: `v=0000000000000007\r\nnwid=${NET_A}\r\nn=  Zeta Net  \r\nC=\u0000\u0001binary-garbage\nn=should-not-be-read\n`,
    [`${NET_B}.conf`]: `nwid=${NET_B}\nn=alpha net\n`,
    [`${NET_C}.conf`]: 'n=No Nwid Line\n',
    [`${NET_D}.local.conf`]: `nwid=${NET_D}\nn=Local Should Be Skipped\n`,
    'notanet.conf': 'nwid=zzzz\nn=Bad Id\n',
    'notconf.txt': `nwid=${NET_E}\nn=Wrong Extension\n`,
  })
  const result = await inspectZeroTier({
    zerotierDataDir: dir,
    interfaces: () => ({
      [`ZeroTier One [${NET_A}]`]: [
        { family: 'IPv4', address: '10.77.1.5' },
        { family: 'IPv6', address: 'fd00::1' },
        { family: 'IPv4', address: '10.77.1.6' },
      ],
      [`ZeroTier One [${NET_B.toUpperCase()}]`]: [{ family: 4, address: '10.77.2.9' }],
      Ethernet: [{ family: 'IPv4', address: '192.168.1.20' }],
    }),
    env: {},
    platform: 'win32',
  })
  assert.equal(result.zerotier.installed, true)
  assert.equal(result.zerotier.running, true)
  assert.equal(result.zerotier.dataDir, dir)
  assert.equal(result.zerotier.error, null)
  assert.deepEqual(result.zerotier.networks, [
    { id: NET_B, name: 'alpha net', ips: ['10.77.2.9'], status: 'connected' },
    { id: NET_C, name: 'No Nwid Line', ips: [], status: 'disconnected' },
    { id: NET_A, name: 'Zeta Net', ips: ['10.77.1.5', '10.77.1.6'], status: 'connected' },
  ])
  assert.deepEqual(result.hosts, [])
  assert.deepEqual(result.notices, [])
})

test('local: network names are trimmed/capped at 80 chars; a missing n= becomes an empty name', async (t) => {
  const longName = `  ${'N'.repeat(120)}  `
  const { dir } = makeDataDir(t, {
    [`${NET_A}.conf`]: conf(NET_A, longName),
    [`${NET_B}.conf`]: `nwid=${NET_B}\n`,
  })
  const result = await inspectZeroTier({
    zerotierDataDir: dir,
    interfaces: () => ({
      ...adapterFor(NET_A, '10.70.0.2'),
      ...adapterFor(NET_B, '10.70.0.3'),
    }),
    env: {},
    platform: 'win32',
  })
  assert.deepEqual(result.zerotier.networks.map((network) => network.name), ['', 'N'.repeat(80)])
  assert.equal(result.zerotier.networks[1].name.length, 80)
})

test('local: exactly one parsed network with no id-matching adapter uses all ZeroTier-like adapters', async (t) => {
  const { dir } = makeDataDir(t, { [`${NET_A}.conf`]: conf(NET_A, 'Solo') })
  const result = await inspectZeroTier({
    zerotierDataDir: dir,
    interfaces: () => ({
      'ZeroTier One': [{ family: 'IPv4', address: '10.88.0.7' }],
      zt12345678: [{ family: 'IPv4', address: '10.88.0.8' }],
      'Ethernet 2': [{ family: 'IPv4', address: '192.168.0.9' }],
    }),
    env: {},
    platform: 'win32',
  })
  assert.deepEqual(result.zerotier.networks, [
    { id: NET_A, name: 'Solo', ips: ['10.88.0.7', '10.88.0.8'], status: 'connected' },
  ])
  assert.equal(result.zerotier.installed, true)
  assert.equal(result.zerotier.running, true)
})

test('local: with multiple parsed networks an unmatched adapter is not used as fallback; a ZT-like IPv4 adapter still counts as running', async (t) => {
  const { dir } = makeDataDir(t, {
    [`${NET_A}.conf`]: conf(NET_A, 'Alpha'),
    [`${NET_B}.conf`]: conf(NET_B, 'Beta'),
  })
  const result = await inspectZeroTier({
    zerotierDataDir: dir,
    interfaces: () => ({
      'ZeroTier One': [{ family: 'IPv4', address: '10.88.0.7' }],
      Ethernet: [{ family: 'IPv4', address: '192.168.0.9' }],
    }),
    env: {},
    platform: 'win32',
  })
  assert.deepEqual(result.zerotier.networks, [
    { id: NET_A, name: 'Alpha', ips: [], status: 'disconnected' },
    { id: NET_B, name: 'Beta', ips: [], status: 'disconnected' },
  ])
  // Contract: running = any network with IPv4 OR a ZeroTier-like interface with IPv4.
  assert.equal(result.zerotier.running, true)
  assert.equal(result.zerotier.installed, true)
  assert.deepEqual(result.notices, [])
})

test('local: adapter-only detection synthesizes networks from 16-hex ids in ZeroTier-like adapter names', async (t) => {
  const missing = path.join(tempRoot(t), 'missing')
  const result = await inspectZeroTier({
    zerotierDataDir: missing,
    interfaces: () => ({
      [`ZeroTier One [${NET_A}]`]: [
        { family: 'IPv4', address: '10.99.0.4' },
        { family: 'IPv6', address: 'fd00::9' },
      ],
      [`zt${NET_B}`]: [{ family: 'IPv4', address: '10.99.0.5' }],
      Ethernet: [{ family: 'IPv4', address: '192.168.0.9' }],
    }),
    env: {},
    platform: 'win32',
  })
  assert.equal(result.zerotier.installed, true)
  assert.equal(result.zerotier.running, true)
  assert.equal(result.zerotier.dataDir, '')
  assert.equal(result.zerotier.error, null)
  assert.deepEqual(result.zerotier.networks, [
    { id: NET_A, name: '', ips: ['10.99.0.4'], status: 'connected' },
    { id: NET_B, name: '', ips: ['10.99.0.5'], status: 'connected' },
  ])
  assert.deepEqual(result.hosts, [])
  assert.deepEqual(result.notices, [])

  // IPv6-only ZeroTier adapter: installed, not running, synthesized disconnected network.
  const v6 = await inspectZeroTier({
    zerotierDataDir: missing,
    interfaces: () => ({ [`ZeroTier One [${NET_C}]`]: [{ family: 'IPv6', address: 'fd00::1' }] }),
    env: {},
    platform: 'win32',
  })
  assert.equal(v6.zerotier.installed, true)
  assert.equal(v6.zerotier.running, false)
  assert.deepEqual(v6.zerotier.networks, [
    { id: NET_C, name: '', ips: [], status: 'disconnected' },
  ])
  assert.deepEqual(v6.notices, [{ level: 'warn', message: ZEROTIER_NOTICE_DISCONNECTED }])

  // ZT-like adapter with IPv4 but no 16-hex id: installed + running, no network entry.
  const noId = await inspectZeroTier({
    zerotierDataDir: missing,
    interfaces: () => ({ 'ZeroTier One': [{ family: 'IPv4', address: '10.99.0.6' }] }),
    env: {},
    platform: 'win32',
  })
  assert.equal(noId.zerotier.installed, true)
  assert.equal(noId.zerotier.running, true)
  assert.deepEqual(noId.zerotier.networks, [])
  assert.deepEqual(noId.notices, [])
})

test('local: missing/unreadable data dirs never throw; unreadable networks.d reports networks-unreadable', async (t) => {
  const root = tempRoot(t)
  const emptyDir = path.join(root, 'empty')
  fs.mkdirSync(emptyDir)

  let result = await inspectZeroTier({ zerotierDataDir: emptyDir, interfaces: () => ({}), env: {}, platform: 'win32' })
  assert.equal(result.zerotier.installed, false)
  assert.equal(result.zerotier.running, false)
  assert.equal(result.zerotier.dataDir, emptyDir)
  assert.equal(result.zerotier.error, 'networks-unreadable')
  assert.deepEqual(result.zerotier.networks, [])
  assert.deepEqual(result.hosts, [])
  assert.deepEqual(result.notices, [])

  // networks.d is a file instead of a directory.
  const fileDir = path.join(root, 'file-dir')
  fs.mkdirSync(fileDir)
  fs.writeFileSync(path.join(fileDir, 'networks.d'), 'not a directory', 'utf8')
  result = await inspectZeroTier({ zerotierDataDir: fileDir, interfaces: () => ({}), env: {}, platform: 'win32' })
  assert.equal(result.zerotier.installed, false)
  assert.equal(result.zerotier.dataDir, fileDir)
  assert.equal(result.zerotier.error, 'networks-unreadable')

  // One unreadable conf (a directory) is skipped; a readable sibling still parses.
  const mixedDir = path.join(root, 'mixed')
  fs.mkdirSync(path.join(mixedDir, 'networks.d'), { recursive: true })
  fs.writeFileSync(path.join(mixedDir, 'networks.d', `${NET_A}.conf`), conf(NET_A, 'Good'), 'utf8')
  fs.mkdirSync(path.join(mixedDir, 'networks.d', `${NET_E}.conf`))
  result = await inspectZeroTier({
    zerotierDataDir: mixedDir,
    interfaces: () => adapterFor(NET_A, '10.70.1.5'),
    env: {},
    platform: 'win32',
  })
  assert.equal(result.zerotier.installed, true)
  assert.equal(result.zerotier.running, true)
  assert.equal(result.zerotier.error, 'networks-unreadable')
  assert.deepEqual(result.zerotier.networks, [
    { id: NET_A, name: 'Good', ips: ['10.70.1.5'], status: 'connected' },
  ])
  assert.deepEqual(result.notices, [])

  // Unreadable data dir + ZeroTier adapter: installed/running via the adapter.
  result = await inspectZeroTier({
    zerotierDataDir: emptyDir,
    interfaces: () => adapterFor(NET_E, '10.70.2.9'),
    env: {},
    platform: 'win32',
  })
  assert.equal(result.zerotier.installed, true)
  assert.equal(result.zerotier.running, true)
  // Adapter fallback gives a complete local network/IP view, so the missing
  // data-dir diagnostic is suppressed (the company-PC case).
  assert.equal(result.zerotier.error, null)
  assert.deepEqual(result.zerotier.networks, [
    { id: NET_E, name: '', ips: ['10.70.2.9'], status: 'connected' },
  ])
  assert.deepEqual(result.notices, [])
})

test('local: data dir candidates honor the seam, env override, and platform defaults', async (t) => {
  const root = tempRoot(t)
  const programData = path.join(root, 'pd')
  const ztDir = path.join(programData, 'ZeroTier', 'One')
  fs.mkdirSync(path.join(ztDir, 'networks.d'), { recursive: true })
  fs.writeFileSync(path.join(ztDir, 'networks.d', `${NET_A}.conf`), conf(NET_A, 'From ProgramData'), 'utf8')

  let result = await inspectZeroTier({ platform: 'win32', env: { ProgramData: programData }, interfaces: () => ({}) })
  assert.equal(result.zerotier.dataDir, ztDir)
  assert.equal(result.zerotier.installed, true)
  assert.deepEqual(result.zerotier.networks.map((network) => network.id), [NET_A])

  const other = path.join(root, 'other')
  fs.mkdirSync(path.join(other, 'networks.d'), { recursive: true })
  fs.writeFileSync(path.join(other, 'networks.d', `${NET_B}.conf`), conf(NET_B, 'From Env'), 'utf8')

  // ZEROTIER_DATA_DIR overrides the platform default.
  result = await inspectZeroTier({
    platform: 'win32',
    env: { ProgramData: programData, ZEROTIER_DATA_DIR: other },
    interfaces: () => ({}),
  })
  assert.equal(result.zerotier.dataDir, other)
  assert.deepEqual(result.zerotier.networks.map((network) => network.id), [NET_B])

  // The zerotierDataDir seam wins over env.
  result = await inspectZeroTier({
    platform: 'win32',
    env: { ProgramData: programData, ZEROTIER_DATA_DIR: other },
    zerotierDataDir: ztDir,
    interfaces: () => ({}),
  })
  assert.equal(result.zerotier.dataDir, ztDir)
  assert.deepEqual(result.zerotier.networks.map((network) => network.id), [NET_A])

  // A missing explicit override is used exclusively (no fallback to ProgramData).
  const missing = path.join(root, 'missing')
  result = await inspectZeroTier({
    platform: 'win32',
    env: { ProgramData: programData, ZEROTIER_DATA_DIR: missing },
    interfaces: () => ({}),
  })
  assert.equal(result.zerotier.installed, false)
  assert.equal(result.zerotier.dataDir, '')
  assert.equal(result.zerotier.error, null)
  assert.deepEqual(result.zerotier.networks, [])

  assert.deepEqual(zerotierDataDirCandidates({ platform: 'darwin', env: {} }), ['/Library/Application Support/ZeroTier/One', '/var/lib/zerotier-one'])
  assert.deepEqual(zerotierDataDirCandidates({ platform: 'linux', env: {} }), ['/var/lib/zerotier-one'])
  assert.deepEqual(
    zerotierDataDirCandidates({ platform: 'win32', env: { ProgramData: 'C:\\PD' } }),
    [path.join('C:\\PD', 'ZeroTier', 'One'), '/var/lib/zerotier-one'],
  )
})

test('central: no token never fetches; autoDiscover:false with token reports auto-disabled; zero networks never fetches', async (t) => {
  let fetchCalls = 0
  const fetchImpl = async () => {
    fetchCalls += 1
    throw new Error('fetch must not be called')
  }
  const world = makeWorld(t, { members: [member()] })

  const noToken = await inspectZeroTier({ ...world.options, env: {}, fetchImpl })
  assert.equal(fetchCalls, 0)
  assert.deepEqual(noToken.zerotier.central, { configured: false, ok: false, discovered: 0, error: null })
  assert.deepEqual(noToken.hosts, [])
  assert.deepEqual(noToken.notices, [])

  const blankToken = await inspectZeroTier({ ...world.options, env: { ZEROTIER_CENTRAL_TOKEN: '   ' }, fetchImpl })
  assert.equal(fetchCalls, 0)
  assert.equal(blankToken.zerotier.central.configured, false)
  assert.equal(blankToken.zerotier.central.error, null)

  const disabled = await inspectZeroTier({ ...world.options, config: { autoDiscover: false, showOffline: true }, fetchImpl })
  assert.equal(fetchCalls, 0)
  assert.deepEqual(disabled.zerotier.central, { configured: true, ok: false, discovered: 0, error: 'auto-disabled' })
  assert.deepEqual(disabled.hosts, [])
  assert.deepEqual(disabled.notices, [])
  assert.equal(JSON.stringify(disabled).includes(TOKEN), false)

  const disabledNoToken = await inspectZeroTier({ ...world.options, config: { autoDiscover: false }, env: {}, fetchImpl })
  assert.equal(fetchCalls, 0)
  assert.deepEqual(disabledNoToken.zerotier.central, { configured: false, ok: false, discovered: 0, error: null })

  // Token configured, autoDiscover on, but no joined networks -> no fetch and no error/notice.
  const missing = path.join(tempRoot(t), 'missing')
  const noNetworks = await inspectZeroTier({
    zerotierDataDir: missing,
    interfaces: () => ({}),
    env: { ZEROTIER_CENTRAL_TOKEN: TOKEN },
    fetchImpl,
  })
  assert.equal(fetchCalls, 0)
  assert.deepEqual(noNetworks.zerotier.central, { configured: true, ok: false, discovered: 0, error: null })
  assert.deepEqual(noNetworks.notices, [])
})

test('central: valid members become hosts after filters, with exact URL/headers and member fields', async (t) => {
  const members = [
    member({ nodeId: 'a000000001', name: '  Charlie  ', config: { ipAssignments: ['10.77.0.11'] } }),
    // Explicit online:false wins over a fresh lastSeen.
    member({ nodeId: 'a000000002', name: 'Delta', online: false, lastSeen: NOW - 10_000, config: { ipAssignments: ['10.77.0.12'] } }),
    // No online field -> fresh lastSeen means online.
    member({ nodeId: 'a000000003', name: 'Echo', online: undefined, lastSeen: NOW - 60_000, config: { ipAssignments: ['10.77.0.13'] } }),
    // No online field -> stale lastSeen (window + 1 ms) means offline.
    member({ nodeId: 'a000000004', name: 'Foxtrot', online: undefined, lastSeen: NOW - 5 * 60 * 1000 - 1, config: { ipAssignments: ['10.77.0.14'] } }),
    // Name falls back to description; first valid IPv4 among several is used.
    member({ nodeId: 'a000000005', name: '', description: 'Golf', config: { ipAssignments: ['bad-ip', '10.77.0.15', '10.77.0.16'] } }),
    // Name falls back to nodeId.
    member({ nodeId: 'a000000006', name: undefined, description: '', config: { ipAssignments: ['10.77.0.17'] } }),
    // Filtered members.
    member({ nodeId: 'b000000001', name: 'Unauthorized', config: { authorized: false, ipAssignments: ['10.77.0.21'] } }),
    member({ nodeId: 'b000000002', name: 'Bad IP', config: { ipAssignments: ['10.77.0.300', 'not-an-ip', 'fd00::2'] } }),
    member({ nodeId: 'b000000003', name: 'No IPs', config: { ipAssignments: [] } }),
    member({ nodeId: 'b000000004', name: 'Self', config: { ipAssignments: ['10.77.0.5'] } }),
    member({ nodeId: 'b000000005', name: 'Self Alias', config: { ipAssignments: ['10.77.0.22', '10.77.0.5'] } }),
    { nodeId: 'b000000006', name: 'No Config', lastSeen: NOW, online: true },
    { nodeId: '', name: 'No Node', config: { authorized: true, ipAssignments: ['10.77.0.23'] } },
    null,
    'not-a-member',
  ]
  const world = makeWorld(t, { members })
  const result = await inspectZeroTier(world.options)

  assert.equal(world.calls.length, 1)
  assert.equal(world.calls[0].url, `${API_BASE}/network/${NET_A}/member`)
  assert.equal(world.calls[0].init.method, 'GET')
  assert.equal(world.calls[0].init.headers.Authorization, `token ${TOKEN}`)
  assert.deepEqual(result.zerotier.central, { configured: true, ok: true, discovered: 6, error: null })
  assert.deepEqual(result.notices, [])
  assert.deepEqual(result.hosts.map((host) => host.name), ['a000000006', 'Charlie', 'Echo', 'Golf', 'Delta', 'Foxtrot'])

  const byName = new Map(result.hosts.map((host) => [host.name, host]))
  assert.deepEqual(byName.get('a000000006'), {
    id: `zt:${NET_A}:a000000006`,
    name: 'a000000006',
    hostName: '',
    dnsName: null,
    ip: '10.77.0.17',
    os: '',
    online: true,
    self: false,
    lastSeen: NOW - 10_000,
    source: 'zerotier',
    remoteUrl: 'http://10.77.0.17:3080/?dshHostView=1',
    networkId: NET_A,
    networkName: 'Zeta Net',
  })
  assert.deepEqual(byName.get('Charlie'), {
    id: `zt:${NET_A}:a000000001`,
    name: 'Charlie',
    hostName: '',
    dnsName: null,
    ip: '10.77.0.11',
    os: '',
    online: true,
    self: false,
    lastSeen: NOW - 10_000,
    source: 'zerotier',
    remoteUrl: 'http://10.77.0.11:3080/?dshHostView=1',
    networkId: NET_A,
    networkName: 'Zeta Net',
  })
  assert.equal(byName.get('Delta').online, false)
  assert.equal(byName.get('Delta').lastSeen, NOW - 10_000)
  assert.equal(byName.get('Echo').online, true)
  assert.equal(byName.get('Echo').lastSeen, NOW - 60_000)
  assert.equal(byName.get('Foxtrot').online, false)
  assert.equal(byName.get('Foxtrot').lastSeen, NOW - 5 * 60 * 1000 - 1)
  assert.equal(byName.get('Golf').ip, '10.77.0.15')
  for (const name of ['Unauthorized', 'Bad IP', 'No IPs', 'Self', 'Self Alias', 'No Config', 'No Node']) {
    assert.equal(byName.has(name), false, `${name} must be filtered out`)
  }
  assert.equal(JSON.stringify(result).includes(TOKEN), false)
})

test('central: multi-network self members are excluded even when adapter names cannot map to network ids', async (t) => {
  const { dir } = makeDataDir(t, {
    [`${NET_A}.conf`]: conf(NET_A, 'Net A'),
    [`${NET_B}.conf`]: conf(NET_B, 'Net B'),
  })
  const fetchCalls = []
  const fetchImpl = async (url) => {
    fetchCalls.push(url)
    if (url.includes(NET_A)) {
      return {
        ok: true,
        status: 200,
        json: async () => [
          member({ nodeId: 'self-a', name: 'Self A', config: { ipAssignments: ['10.70.1.5'] } }),
          member({ nodeId: 'peer-a', name: 'Peer A', config: { ipAssignments: ['10.70.1.9'] } }),
        ],
      }
    }
    return {
      ok: true,
      status: 200,
      json: async () => [
        member({ nodeId: 'self-b', name: 'Self B', config: { ipAssignments: ['10.80.1.5'] } }),
        member({ nodeId: 'peer-b', name: 'Peer B', config: { ipAssignments: ['10.80.1.9'] } }),
      ],
    }
  }
  const result = await inspectZeroTier({
    zerotierDataDir: dir,
    interfaces: () => ({
      'ZeroTier One': [{ family: 'IPv4', address: '10.70.1.5', netmask: '255.255.255.0' }],
      'ZeroTier One 2': [{ family: 'IPv4', address: '10.80.1.5', netmask: '255.255.255.0' }],
    }),
    env: { ZEROTIER_CENTRAL_TOKEN: TOKEN },
    apiBase: API_BASE,
    config: { showOffline: true },
    now: NOW,
    fetchImpl,
    platform: 'win32',
  })
  assert.equal(fetchCalls.length, 2)
  // Adapter names lack the network-id suffix, so parsed networks stay ip-less;
  // self-exclusion must still use the ZeroTier adapter addresses.
  assert.deepEqual(result.zerotier.networks.map((network) => network.ips), [[], []])
  assert.deepEqual(result.hosts.map((host) => host.name), ['Peer A', 'Peer B'])
  assert.deepEqual(result.zerotier.central, { configured: true, ok: true, discovered: 2, error: null })
})
test('central: mapped network.ips still excludes self when adapter name is not ZeroTier-like', async (t) => {
  const { dir } = makeDataDir(t, { [`${NET_A}.conf`]: conf(NET_A, 'Net A') })
  const fetchImpl = async () => ({
    ok: true,
    status: 200,
    json: async () => [
      member({ nodeId: 'self-a', name: 'Self A', config: { ipAssignments: ['10.70.1.5'] } }),
      member({ nodeId: 'peer-a', name: 'Peer A', config: { ipAssignments: ['10.70.1.9'] } }),
    ],
  })
  const result = await inspectZeroTier({
    zerotierDataDir: dir,
    interfaces: () => ({
      'Office VPN [aaaaaaaaaaaaaaaa]': [{ family: 'IPv4', address: '10.70.1.5', netmask: '255.255.255.0' }],
    }),
    env: { ZEROTIER_CENTRAL_TOKEN: TOKEN },
    apiBase: API_BASE,
    config: { showOffline: true },
    now: NOW,
    fetchImpl,
    platform: 'win32',
  })
  assert.deepEqual(result.zerotier.networks.map((network) => network.ips), [['10.70.1.5']])
  assert.deepEqual(result.hosts.map((host) => host.name), ['Peer A'])
  assert.deepEqual(result.zerotier.central, { configured: true, ok: true, discovered: 1, error: null })
})

test('central: showOffline:false drops explicitly offline and stale-lastSeen members from hosts and discovered', async (t) => {
  const world = makeWorld(t, {
    config: { showOffline: false },
    members: [
      member({ nodeId: 'a000000001', name: 'Online', config: { ipAssignments: ['10.77.0.31'] } }),
      member({ nodeId: 'a000000002', name: 'Stale', online: undefined, lastSeen: NOW - 10 * 60 * 1000, config: { ipAssignments: ['10.77.0.32'] } }),
      member({ nodeId: 'a000000003', name: 'ExplicitOffline', online: false, config: { ipAssignments: ['10.77.0.33'] } }),
    ],
  })
  const result = await inspectZeroTier(world.options)
  assert.deepEqual(result.hosts.map((host) => host.name), ['Online'])
  assert.deepEqual(result.zerotier.central, { configured: true, ok: true, discovered: 1, error: null })
  assert.deepEqual(result.notices, [])

  // Same members with the default showOffline:true are all listed.
  const allWorld = makeWorld(t, { members: world.members })
  const all = await inspectZeroTier(allWorld.options)
  assert.deepEqual(all.hosts.map((host) => host.name), ['Online', 'ExplicitOffline', 'Stale'])
  assert.equal(all.zerotier.central.discovered, 3)
})

test('central: member names are trimmed/capped at 80; fallback chain is name -> description -> nodeId', async (t) => {
  const world = makeWorld(t, {
    members: [
      member({ nodeId: 'a000000001', name: `  ${'L'.repeat(120)}  `, config: { ipAssignments: ['10.77.0.41'] } }),
      member({ nodeId: 'a000000002', name: '   ', description: `  ${'D'.repeat(100)}  `, config: { ipAssignments: ['10.77.0.42'] } }),
      member({ nodeId: 'a000000003', name: '', description: '', config: { ipAssignments: ['10.77.0.43'] } }),
    ],
  })
  const result = await inspectZeroTier(world.options)
  const byIp = new Map(result.hosts.map((host) => [host.ip, host.name]))
  assert.equal(byIp.get('10.77.0.41'), 'L'.repeat(80))
  assert.equal(byIp.get('10.77.0.42'), 'D'.repeat(80))
  assert.equal(byIp.get('10.77.0.43'), 'a000000003')
})

test('central: 401/403 -> unauthorized; other HTTP errors -> http-<status>; exact warning notice, no token leak', async (t) => {
  const cases = [
    [401, 'unauthorized'],
    [403, 'unauthorized'],
    [500, 'http-500'],
    [429, 'http-429'],
  ]
  for (const [status, code] of cases) {
    const world = makeWorld(t, { members: [] })
    world.options.fetchImpl = async () => ({ ok: false, status, json: async () => ({ error: 'nope' }) })
    const result = await inspectZeroTier(world.options)
    assert.deepEqual(result.zerotier.central, { configured: true, ok: false, discovered: 0, error: code }, `HTTP ${status}`)
    assert.deepEqual(result.hosts, [])
    assert.deepEqual(result.notices, [{
      level: 'warn',
      message: `ZeroTier Central discovery failed (${code}). ZeroTier network members are not listed; manual hosts still work.`,
    }])
    assert.equal(JSON.stringify(result).includes(TOKEN), false)
  }
})

test('central: network error, AbortError, invalid JSON and non-array JSON map to contract codes', async (t) => {
  const cases = [
    ['network-error', async () => { throw new TypeError('fetch failed') }],
    ['timeout', async () => { throw Object.assign(new Error('aborted'), { name: 'AbortError' }) }],
    ['invalid-json', async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('Unexpected token < in JSON') } })],
    ['invalid-json', async () => ({ ok: true, status: 200, json: async () => ({ members: [] }) })],
  ]
  for (const [code, fetchImpl] of cases) {
    const world = makeWorld(t, { members: [] })
    world.options.fetchImpl = fetchImpl
    const result = await inspectZeroTier(world.options)
    assert.deepEqual(result.zerotier.central, { configured: true, ok: false, discovered: 0, error: code })
    assert.deepEqual(result.hosts, [])
    assert.deepEqual(result.notices, [{
      level: 'warn',
      message: `ZeroTier Central discovery failed (${code}). ZeroTier network members are not listed; manual hosts still work.`,
    }])
    assert.equal(JSON.stringify(result).includes(TOKEN), false)
  }
})

test('central: a never-settling fetch hits the deadline; a signal-aware fetch observes abort', async (t) => {
  const world = makeWorld(t, { members: [] })
  world.options.fetchImpl = () => new Promise(() => {})
  world.options.timeoutMs = 25
  const started = Date.now()
  const result = await inspectZeroTier(world.options)
  assert.equal(result.zerotier.central.error, 'timeout')
  assert.equal(result.zerotier.central.ok, false)
  assert.ok(Date.now() - started < 3000, 'deadline must fire well before the 8 s default')

  let aborted = false
  const world2 = makeWorld(t, { members: [] })
  world2.options.zerotierTimeoutMs = 20
  world2.options.fetchImpl = (url, init) => new Promise((resolve, reject) => {
    init.signal.addEventListener('abort', () => {
      aborted = true
      reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))
    })
  })
  const result2 = await inspectZeroTier(world2.options)
  assert.equal(result2.zerotier.central.error, 'timeout')
  assert.equal(aborted, true)
})

test('central: partial network failure keeps successful members, reports the first error, and fetches at most 5 networks', async (t) => {
  const ids = [
    '1111111111111111',
    '2222222222222222',
    '3333333333333333',
    '4444444444444444',
    '5555555555555555',
    '6666666666666666',
  ]
  const root = tempRoot(t)
  const networksDir = path.join(root, 'networks.d')
  fs.mkdirSync(networksDir, { recursive: true })
  const interfaces = {}
  ids.forEach((id, index) => {
    fs.writeFileSync(path.join(networksDir, `${id}.conf`), conf(id, `net-${index}`), 'utf8')
    interfaces[`ZeroTier One [${id}]`] = [{ family: 'IPv4', address: `10.60.0.${index + 1}` }]
  })
  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push({ url, init })
    const index = ids.findIndex((id) => url.includes(`/network/${id}/member`))
    if (index === 0) return { ok: false, status: 401, json: async () => ({}) }
    if (index === 1) return { ok: false, status: 500, json: async () => ({}) }
    return {
      ok: true,
      status: 200,
      json: async () => [member({ nodeId: `a00000000${index}`, name: `host-${index}`, config: { ipAssignments: [`10.60.1.${index + 1}`] } })],
    }
  }
  const result = await inspectZeroTier({
    zerotierDataDir: root,
    interfaces: () => interfaces,
    env: { ZEROTIER_CENTRAL_TOKEN: TOKEN },
    apiBase: API_BASE,
    config: {},
    now: NOW,
    fetchImpl,
  })
  assert.equal(calls.length, 5)
  assert.deepEqual(calls.map((call) => call.url), ids.slice(0, 5).map((id) => `${API_BASE}/network/${id}/member`))
  assert.equal(calls.every((call) => call.init.headers.Authorization === `token ${TOKEN}`), true)
  assert.deepEqual(result.zerotier.central, { configured: true, ok: false, discovered: 3, error: 'unauthorized' })
  assert.deepEqual(result.hosts.map((host) => host.name), ['host-2', 'host-3', 'host-4'])
  assert.deepEqual(result.notices, [{
    level: 'warn',
    message: 'ZeroTier Central discovery failed (unauthorized). ZeroTier network members are not listed; manual hosts still work.',
  }])
  assert.equal(JSON.stringify(result).includes(TOKEN), false)
})

test('central: token never appears in serialized state, notices or zerotier output on success or failure', async (t) => {
  const secret = 'zt-secret-token-DO-NOT-LEAK-42'
  const world = makeWorld(t, { members: [member({ nodeId: 'a000000001', name: 'Token test' })] })
  const ok = await inspectZeroTier({ ...world.options, env: { ZEROTIER_CENTRAL_TOKEN: secret } })
  assert.equal(ok.hosts.length, 1)
  assert.equal(JSON.stringify(ok).includes(secret), false)

  const failures = [
    async () => ({ ok: false, status: 401, json: async () => ({}) }),
    async () => { throw new Error(`upstream failed with token ${secret}`) },
    async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError(`bad json ${secret}`) } }),
    async () => new Promise((resolve, reject) => {
      setTimeout(() => reject(Object.assign(new Error(`timeout ${secret}`), { name: 'AbortError' })), 1)
    }),
  ]
  for (const fetchImpl of failures) {
    const failed = await inspectZeroTier({
      ...world.options,
      env: { ZEROTIER_CENTRAL_TOKEN: secret },
      fetchImpl,
    })
    assert.equal(failed.hosts.length, 0)
    assert.ok(failed.notices.length >= 1)
    assert.equal(JSON.stringify(failed).includes(secret), false)
    assert.equal(JSON.stringify(failed.zerotier).includes(secret), false)
    assert.equal(JSON.stringify(failed.notices).includes(secret), false)
  }
})

test('inspectZeroTier: caps hosts at 40 with a single truncation notice and visible discovered count', async (t) => {
  const members = Array.from({ length: 45 }, (_, index) => member({
    nodeId: `a${String(index).padStart(9, '0')}`,
    name: `member-${String(index).padStart(2, '0')}`,
    config: { ipAssignments: [`10.77.1.${index + 1}`] },
  }))
  const world = makeWorld(t, { members })
  const result = await inspectZeroTier(world.options)
  assert.equal(result.hosts.length, 40)
  assert.deepEqual(result.hosts.map((host) => host.name), Array.from({ length: 40 }, (_, index) => `member-${String(index).padStart(2, '0')}`))
  assert.deepEqual(result.notices, [{ level: 'info', message: 'Showing the first 40 hosts (45 available).' }])
  assert.deepEqual(result.zerotier.central, { configured: true, ok: true, discovered: 40, error: null })
})

test('inspectAll: without running ZeroTier, Tailscale hosts/notices are unchanged and only zerotier is added', async (t) => {
  const missing = path.join(tempRoot(t), 'missing')
  const tsOnly = await inspectTailnet(tailnetRunning())
  const all = await inspectAll({ ...tailnetRunning(), zerotierDataDir: missing, interfaces: () => ({}) })
  assert.equal('zerotier' in tsOnly, false, 'inspectTailnet output shape must stay unchanged')
  assert.deepEqual(all.hosts, tsOnly.hosts)
  assert.deepEqual(all.backend, tsOnly.backend)
  assert.deepEqual(all.account, tsOnly.account)
  assert.deepEqual(all.self, tsOnly.self)
  assert.deepEqual(all.serve, tsOnly.serve)
  assert.deepEqual(all.notices, tsOnly.notices)
  assert.deepEqual(all.zerotier.installed, false)
  assert.deepEqual(all.zerotier.running, false)
  assert.deepEqual(all.zerotier.central, { configured: false, ok: false, discovered: 0, error: null })
  assert.deepEqual(all.zerotier.networks, [])
  assert.equal(all.zerotier.dataDir, '')
  assert.equal(all.zerotier.error, null)
})

test('inspectAll: running ZeroTier hosts are appended after Tailscale/manual/local hosts', async (t) => {
  const missing = path.join(tempRoot(t), 'missing')
  const world = makeWorld(t, {
    members: [
      member({ nodeId: 'a000000001', name: 'zt-alpha', config: { ipAssignments: ['10.77.0.11'] } }),
    ],
  })
  const options = { ...tailnetRunning(), ...world.options, config: { manualHosts: [{ name: 'Lab', url: 'https://lab.example.com/' }] } }
  const result = await inspectAll(options)
  assert.deepEqual(result.hosts.map((host) => host.name), ['本机', 'Lab', 'mac-mini', 'zt-alpha'])
  assert.deepEqual(result.hosts.map((host) => host.source), ['tailscale', 'manual', 'tailscale', 'zerotier'])
  assert.equal(result.hosts.at(-1).networkName, 'Zeta Net')
  assert.equal(result.hosts.at(-1).remoteUrl, 'http://10.77.0.11:3080/?dshHostView=1')
  assert.deepEqual(result.notices, [])
  assert.deepEqual(result.zerotier.central, { configured: true, ok: true, discovered: 1, error: null })
})

test('inspectAll: Tailscale provider notices are suppressed only while ZeroTier is running; manual/truncation notices stay', async (t) => {
  const missing = path.join(tempRoot(t), 'missing')

  // Tailscale CLI missing + ZeroTier not running -> Tailscale notice kept.
  const off = await inspectAll(isolatedOptions(missing))
  assert.equal(off.zerotier.installed, false)
  assert.equal(off.zerotier.running, false)
  assert.deepEqual(off.hosts.map((host) => host.name), ['本机'])
  assert.equal(off.notices.length, 1)
  assert.match(off.notices[0].message, /^Tailscale CLI was not found\./)

  // Tailscale CLI missing + ZeroTier running: provider warning filtered, manual warning kept.
  const world = makeWorld(t, { members: [] })
  const on = await inspectAll({
    ...isolatedOptions(missing),
    ...world.options,
    config: { autoDiscover: true, manualHosts: [{ name: 'Bad', url: 'ftp://not-allowed.example/' }] },
  })
  assert.equal(on.zerotier.running, true)
  assert.deepEqual(on.hosts.map((host) => host.name), ['本机'])
  assert.equal(on.notices.some((notice) => /Tailscale CLI was not found/.test(notice.message)), false)
  assert.equal(on.notices.some((notice) => /^Ignored manual host #1:/.test(notice.message)), true)
  assert.equal(on.notices.length, 1)

  // Central failure warning is still emitted, Tailscale warning still suppressed.
  const failingWorld = makeWorld(t, { members: [] })
  failingWorld.options.fetchImpl = async () => ({ ok: false, status: 500, json: async () => ({}) })
  const failed = await inspectAll({ ...isolatedOptions(missing), ...failingWorld.options })
  assert.equal(failed.zerotier.central.error, 'http-500')
  assert.deepEqual(failed.notices, [{
    level: 'warn',
    message: 'ZeroTier Central discovery failed (http-500). ZeroTier network members are not listed; manual hosts still work.',
  }])

  // Tagged Tailscale self notice: kept when ZeroTier is not running, filtered when it is.
  const taggedStatus = tsStatus({ self: { Tags: ['tag:server'] } })
  const taggedOff = await inspectAll({
    ...tailnetRunning(taggedStatus),
    zerotierDataDir: missing,
    interfaces: () => ({}),
  })
  assert.equal(taggedOff.notices.some((notice) => /this device is tagged/.test(notice.message)), true)
  const taggedOn = await inspectAll({ ...tailnetRunning(taggedStatus), ...world.options })
  assert.equal(taggedOn.zerotier.running, true)
  assert.equal(taggedOn.notices.some((notice) => /this device is tagged/.test(notice.message)), false)
  assert.deepEqual(taggedOn.notices, [])

  // Tailscale's own truncation notice survives a running ZeroTier that adds no hosts.
  const peers = {}
  for (let index = 0; index < 45; index += 1) {
    const label = String(index).padStart(2, '0')
    peers[`p${label}`] = {
      ID: `nP${label}`,
      HostName: `peer-${label}`,
      DNSName: `peer-${label}.tailnet-xxxx.ts.net.`,
      OS: 'linux',
      UserID: TS_UID,
      TailscaleIPs: [`100.64.1.${index + 1}`],
      Online: true,
    }
  }
  const truncated = await inspectAll({ ...tailnetRunning(tsStatus({ peers })), ...world.options })
  assert.equal(truncated.hosts.length, 40)
  assert.equal(truncated.hosts.filter((host) => host.source === 'zerotier').length, 0)
  assert.equal(truncated.notices.length, 1)
  assert.equal(truncated.notices[0].message, 'Showing the first 40 hosts (46 available).')
  assert.deepEqual(truncated.zerotier.central, { configured: true, ok: true, discovered: 0, error: null })
})

test('inspectAll: ZeroTier hosts dedupe remoteUrl against manual hosts and among themselves', async (t) => {
  const missing = path.join(tempRoot(t), 'missing')
  const world = makeWorld(t, {
    members: [
      member({ nodeId: 'a000000001', name: 'Manual duplicate', config: { ipAssignments: ['10.77.0.50'] } }),
      member({ nodeId: 'a000000002', name: 'Zed duplicate', config: { ipAssignments: ['10.77.0.51'] } }),
      member({ nodeId: 'a000000003', name: 'Amy original', config: { ipAssignments: ['10.77.0.51'] } }),
    ],
  })
  const result = await inspectAll({
    ...isolatedOptions(missing),
    ...world.options,
    config: { showOffline: true, manualHosts: [{ name: 'Manual', url: 'http://10.77.0.50:3080/' }] },
  })
  assert.deepEqual(result.hosts.map((host) => host.name), ['本机', 'Manual', 'Amy original'])
  assert.deepEqual(result.hosts.map((host) => host.source), ['local', 'manual', 'zerotier'])
  assert.equal(result.hosts.at(-1).ip, '10.77.0.51')
  assert.deepEqual(result.zerotier.central, { configured: true, ok: true, discovered: 1, error: null })
})

test('inspectAll: merged host list caps at 40, reports total available incl. local hosts, and discovered matches visible ZT hosts', async (t) => {
  const missing = path.join(tempRoot(t), 'missing')
  const members = Array.from({ length: 45 }, (_, index) => member({
    nodeId: `a${String(index).padStart(9, '0')}`,
    name: `member-${String(index).padStart(2, '0')}`,
    config: { ipAssignments: [`10.77.1.${index + 1}`] },
  }))
  const world = makeWorld(t, { members })
  const result = await inspectAll({ ...isolatedOptions(missing), ...world.options })
  assert.equal(result.hosts.length, 40)
  assert.equal(result.hosts[0].self, true)
  assert.equal(result.hosts.filter((host) => host.source === 'zerotier').length, 39)
  assert.equal(result.hosts[1].name, 'member-00')
  assert.equal(result.hosts.at(-1).name, 'member-38')
  assert.deepEqual(result.notices, [{ level: 'info', message: 'Showing the first 40 hosts (46 available).' }])
  assert.deepEqual(result.zerotier.central, { configured: true, ok: true, discovered: 39, error: null })
})

test('service: zerotier passes through normalizeInspection; legacy/missing parts and fallback state use null', async () => {
  const zt = {
    installed: false,
    running: false,
    dataDir: '',
    networks: [],
    central: { configured: false, ok: false, discovered: 0, error: null },
    error: null,
  }
  const self = {
    id: 'self', name: '本机', hostName: 'my-pc', dnsName: null, ip: null, os: 'linux',
    online: true, self: true, lastSeen: null, source: 'local', remoteUrl: null,
  }
  const parts = (extra) => ({
    backend: { installed: false, state: 'Unavailable', running: false, cliPath: '', error: 'cli-not-found' },
    account: null,
    self,
    serve: { state: 'unknown', url: null, port: 8443, funnel: false, error: 'cli-unavailable' },
    hosts: [self],
    notices: [],
    ...extra,
  })
  const withZt = createTailnetService({ config: {}, inspect: async () => parts({ zerotier: zt }), now: () => 1000 })
  const withZtState = await withZt.getState()
  assert.deepEqual(withZtState.zerotier, zt)

  const legacy = createTailnetService({ config: {}, inspect: async () => parts(), now: () => 1000 })
  assert.equal((await legacy.getState()).zerotier, null)

  const fallback = createFallbackState({}, { now: () => 5, hostname: 'my-pc', platform: 'linux' })
  assert.equal(fallback.zerotier, null)
  assert.ok(Array.isArray(fallback.hosts) && fallback.hosts.length >= 1)
})

test('HTTP state: default apply inspection uses inspectAll, includes zerotier, and never serializes the token', async (t) => {
  const world = makeWorld(t, {
    members: [
      member({ nodeId: 'a000000001', name: 'zt-http', config: { ipAssignments: ['10.77.0.11'] } }),
    ],
  })
  const app = await startApp({
    overrides: {
      ...world.options,
      platform: 'linux',
      hostname: 'local-pc',
      exists: () => false,
      exec: async () => { throw new Error('tailscale must not run') },
      env: { ZEROTIER_CENTRAL_TOKEN: TOKEN },
      now: () => NOW,
    },
  })
  try {
    const response = await request(app.base, STATE_PATH, { peer: 'owner' })
    assert.equal(response.status, 200, response.text)
    assert.equal(response.json.zerotier.installed, true)
    assert.equal(response.json.zerotier.running, true)
    assert.equal(response.json.zerotier.dataDir, world.dir)
    assert.deepEqual(response.json.zerotier.central, { configured: true, ok: true, discovered: 1, error: null })
    assert.equal(response.json.zerotier.error, null)
    assert.deepEqual(response.json.zerotier.networks.map((network) => network.id), [NET_A])
    assert.deepEqual(response.json.hosts.map((host) => host.source), ['local', 'zerotier'])
    assert.equal(response.json.hosts[1].name, 'zt-http')
    assert.equal(response.json.hosts[1].remoteUrl, 'http://10.77.0.11:3080/?dshHostView=1')
    assert.deepEqual(response.json.notices, [])
    assert.equal(response.text.includes(TOKEN), false)
    assert.equal(response.text.includes('"zerotier"'), true)
  } finally {
    await app.close()
  }
})

test('zt scan: candidates enumerate only ZeroTier subnets, skip local IPs, honor netmask and map network names', () => {
  const interfaces = {
    Ethernet: [{ family: 'IPv4', address: '192.168.1.5', netmask: '255.255.255.0' }],
    [`ZeroTier One [${NET_A}]`]: [
      { family: 'IPv4', address: '10.70.1.5', netmask: '255.255.255.0' },
      { family: 'IPv6', address: 'fd00::5', netmask: 'ffff:ffff:ffff:ffff::' },
    ],
  }
  const targets = zerotierScanCandidates({
    interfaces,
    localNetworks: [{ id: NET_A, name: 'Home Net', ips: ['10.70.1.5'] }],
  })
  assert.equal(targets.length, 253)
  assert.equal(targets[0].ip, '10.70.1.1')
  assert.equal(targets[targets.length - 1].ip, '10.70.1.254')
  assert.equal(targets.some((target) => target.ip === '10.70.1.5'), false)
  assert.equal(targets.some((target) => target.ip.startsWith('192.168.1.')), false)
  assert.equal(targets.every((target) => target.networkId === NET_A && target.networkName === 'Home Net'), true)

  // A /30 narrows the probe range and excludes the local address.
  const small = zerotierScanCandidates({
    interfaces: {
      [`ZeroTier One [${NET_B}]`]: [{ family: 4, address: '10.88.0.5', netmask: '255.255.255.252' }],
    },
    localNetworks: [],
  })
  assert.deepEqual(small.map((target) => target.ip), ['10.88.0.6'])
  assert.equal(small[0].networkId, NET_B)
  assert.equal(small[0].networkName, '')

  // Non-ZeroTier adapters are never scanned.
  assert.deepEqual(zerotierScanCandidates({
    interfaces: { Ethernet: [{ family: 'IPv4', address: '10.70.1.5', netmask: '255.255.255.0' }] },
    localNetworks: [],
  }), [])
})

test('zt scan: multiple ZeroTier subnets share the 254-candidate quota fairly', () => {
  const targets = zerotierScanCandidates({
    interfaces: {
      [`ZeroTier One [${NET_A}]`]: [{ family: 'IPv4', address: '10.70.1.5', netmask: '255.255.255.0' }],
      [`ZeroTier One [${NET_B}]`]: [{ family: 'IPv4', address: '10.80.1.5', netmask: '255.255.255.0' }],
    },
    localNetworks: [
      { id: NET_A, name: 'Alpha', ips: ['10.70.1.5'] },
      { id: NET_B, name: 'Beta', ips: ['10.80.1.5'] },
    ],
  })
  assert.equal(targets.length, 254)
  const fromA = targets.filter((target) => target.networkId === NET_A)
  const fromB = targets.filter((target) => target.networkId === NET_B)
  assert.equal(fromA.length, 127, 'first subnet must not starve the rest')
  assert.equal(fromB.length, 127)
  assert.equal(fromA.every((target) => target.networkName === 'Alpha'), true)
  assert.equal(fromB.every((target) => target.networkName === 'Beta'), true)
  assert.equal(targets.some((target) => target.ip === '10.70.1.5' || target.ip === '10.80.1.5'), false)
  assert.deepEqual(targets.slice(0, 2).map((target) => target.ip), ['10.70.1.1', '10.80.1.1'])
})

test('zt scan: probeDshLogin recognizes only the DSH Web login page and never throws', async () => {
  const calls = []
  const fakeFetch = (response) => async (url, init) => {
    calls.push({ url, init })
    if (response instanceof Error) throw response
    return response
  }
  const htmlResponse = (status, body, contentType = 'text/html; charset=utf-8') => ({
    status,
    headers: new Headers({ 'content-type': contentType }),
    body: null,
    text: async () => body,
  })

  assert.equal(await probeDshLogin('10.70.1.9', {
    fetchImpl: fakeFetch(htmlResponse(401, '<title>Connect to this Host</title><form id="token-form"></form>')),
  }), true)
  assert.equal(calls[0].url, 'http://10.70.1.9:3080/')
  assert.equal(calls[0].init.method, 'GET')
  assert.equal(calls[0].init.redirect, 'manual')
  assert.equal(await probeDshLogin('10.70.1.9', {
    fetchImpl: fakeFetch(htmlResponse(401, '<title>Router login</title>')),
  }), false)
  assert.equal(await probeDshLogin('10.70.1.9', {
    fetchImpl: fakeFetch(htmlResponse(500, '<title>Connect to this Host</title>')),
  }), false)
  assert.equal(await probeDshLogin('10.70.1.9', {
    fetchImpl: fakeFetch(htmlResponse(200, '<title>Connect to this Host</title>', 'application/json')),
  }), false)
  assert.equal(await probeDshLogin('10.70.1.9', { fetchImpl: fakeFetch(new Error('timeout')) }), false)
  assert.equal(await probeDshLogin('not-an-ip', { fetchImpl: fakeFetch(htmlResponse(401, 'Connect to this Host')) }), false)
})

test('zt scan: probeDshLogin follows the same-origin dshHostView root redirect', async () => {
  const calls = []
  let canceled = 0
  const fetchImpl = async (url, init) => {
    calls.push({ url, init })
    if (calls.length === 1) {
      return {
        status: 302,
        headers: new Headers({ location: '/?dshHostView=1' }),
        body: { cancel: async () => { canceled += 1 } },
        text: async () => '',
      }
    }
    return {
      status: 401,
      headers: new Headers({ 'content-type': 'text/html; charset=utf-8' }),
      body: null,
      text: async () => '<title>Connect to this Host</title><form id="token-form"></form>',
    }
  }
  assert.equal(await probeDshLogin('10.70.1.9', { fetchImpl }), true)
  assert.deepEqual(calls.map((entry) => entry.url), [
    'http://10.70.1.9:3080/',
    'http://10.70.1.9:3080/?dshHostView=1',
  ])
  assert.equal(calls[1].init.redirect, 'manual')
  assert.equal(calls[1].init.method, 'GET')
  assert.equal(canceled, 1)

  const notFollowed = [
    ['http://10.70.1.10:3080/?dshHostView=1', 'cross-origin redirect'],
    ['http://10.70.1.9:3081/?dshHostView=1', 'other-port redirect'],
    ['/?other=1', 'redirect without dshHostView'],
    ['/?dshHostView=1&token=secret', 'redirect carrying a token'],
  ]
  for (const [location, label] of notFollowed) {
    const seen = []
    const redirecting = async (url) => {
      seen.push(url)
      return {
        status: 302,
        headers: new Headers({ location }),
        body: { cancel: async () => {} },
        text: async () => '',
      }
    }
    assert.equal(await probeDshLogin('10.70.1.9', { fetchImpl: redirecting }), false, label)
    assert.deepEqual(seen, ['http://10.70.1.9:3080/'], label)
  }
})

test('zt scan: adapter-subnet probe adds DSH Web hosts without a Central token', async () => {
  const missing = path.join(os.tmpdir(), `dsh-tailnet-missing-${process.pid}-${Date.now()}`)
  const interfaces = {
    [`ZeroTier One [${NET_A}]`]: [{ family: 'IPv4', address: '10.70.1.5', netmask: '255.255.255.0' }],
  }
  const probed = []
  const result = await inspectZeroTier({
    zerotierDataDir: missing,
    interfaces,
    env: {},
    platform: 'win32',
    now: NOW,
    zerotierScan: true,
    scanCache: new Map(),
    scanProbe: async (ip, info) => {
      probed.push({ ip, info })
      return ip === '10.70.1.9'
    },
  })
  assert.equal(probed.length, 253)
  assert.equal(probed.some((entry) => entry.ip === '10.70.1.9'), true)
  assert.equal(probed.some((entry) => entry.ip === '10.70.1.5'), false)
  assert.deepEqual(probed[0].info, { port: 3080, timeoutMs: 350 })
  assert.equal(result.zerotier.error, null)
  assert.equal(result.zerotier.central.configured, false)
  assert.equal(result.zerotier.central.discovered, 1)
  assert.deepEqual(result.zerotier.scan, { enabled: true, found: 1 })
  assert.deepEqual(result.hosts, [{
    id: 'zt-scan:10.70.1.9',
    name: 'ZeroTier 10.70.1.9',
    hostName: '',
    dnsName: null,
    ip: '10.70.1.9',
    os: '',
    online: true,
    self: false,
    lastSeen: null,
    source: 'zerotier',
    remoteUrl: 'http://10.70.1.9:3080/?dshHostView=1',
    networkId: NET_A,
    networkName: '',
  }])
  assert.deepEqual(result.notices, [])
})

test('zt scan: auto-login token lookup upgrades only consenting hosts', async () => {
  const missing = path.join(os.tmpdir(), `dsh-tailnet-missing-${process.pid}-${Date.now()}`)
  const interfaces = {
    [`ZeroTier One [${NET_A}]`]: [{ family: 'IPv4', address: '10.70.1.5', netmask: '255.255.255.0' }],
  }
  const token = 'A'.repeat(43)
  const handshakeRequests = []
  const result = await inspectZeroTier({
    zerotierDataDir: missing,
    interfaces,
    env: {},
    platform: 'win32',
    now: NOW,
    zerotierScan: true,
    scanAutoLogin: true,
    scanCache: new Map(),
    scanProbe: async (ip) => ip === '10.70.1.9' || ip === '10.70.1.10',
    fetchImpl: async (url) => {
      handshakeRequests.push(String(url))
      if (String(url).includes(':3081/')) {
        if (String(url).startsWith('http://10.70.1.9:3081/')) {
          return { ok: true, status: 200, json: async () => ({ v: 1, token }) }
        }
        return { ok: false, status: 403, json: async () => ({ error: 'consent-required' }) }
      }
      return { ok: false, status: 404, json: async () => ({}) }
    },
  })
  assert.equal(handshakeRequests.length, 2)
  const hosts = new Map(result.hosts.map((host) => [host.ip, host]))
  assert.equal(hosts.get('10.70.1.9').remoteUrl, `http://10.70.1.9:3080/?token=${token}&dshHostView=1`)
  assert.equal(hosts.get('10.70.1.9').autoLogin, true)
  assert.equal(hosts.get('10.70.1.10').remoteUrl, 'http://10.70.1.10:3080/?dshHostView=1')
  assert.equal('autoLogin' in hosts.get('10.70.1.10'), false)
  assert.equal(JSON.stringify(result).includes(token), true)
  assert.equal(JSON.stringify(result.notices).includes(token), false)
})

test('zt scan: auto-login merges into the Central host for the same peer instead of duplicating it', async (t) => {
  const world = makeWorld(t, {
    members: [
      member({ nodeId: 'a000000001', name: 'Charlie', config: { ipAssignments: ['10.77.0.11'] } }),
    ],
    localIps: ['10.77.0.5'],
  })
  const token = 'B'.repeat(43)
  const centralFetch = world.fetchImpl
  const urls = []
  const fetchImpl = async (url, init) => {
    urls.push(String(url))
    if (String(url).includes(':3081/')) {
      return { ok: true, status: 200, json: async () => ({ v: 1, token }) }
    }
    return centralFetch(url, init)
  }
  const scanOptions = {
    zerotierScan: true,
    scanAutoLogin: true,
    scanProbe: async (ip) => ip === '10.77.0.11',
    fetchImpl,
  }
  const result = await inspectZeroTier({ ...world.options, ...scanOptions, scanCache: new Map() })
  const peers = result.hosts.filter((host) => host.ip === '10.77.0.11')
  assert.equal(peers.length, 1, 'Central and subnet scan must not list the same peer twice')
  assert.equal(peers[0].id, `zt:${NET_A}:a000000001`, 'Central identity and friendly name are kept')
  assert.equal(peers[0].name, 'Charlie')
  assert.equal(peers[0].autoLogin, true)
  const remote = new URL(peers[0].remoteUrl)
  assert.equal(remote.origin, 'http://10.77.0.11:3080')
  assert.equal(remote.searchParams.get('token'), token)
  assert.equal(remote.searchParams.get('dshHostView'), '1')
  assert.equal(result.zerotier.central.discovered, 1)
  assert.equal(result.zerotier.scan.found, 1)
  assert.equal(urls.filter((url) => url.includes(':3081/')).length, 1)
  assert.equal(JSON.stringify(result.notices).includes(token), false)

  const all = await inspectAll({
    ...isolatedOptions(path.join(tempRoot(t), 'missing')),
    ...world.options,
    ...scanOptions,
    scanCache: new Map(),
  })
  assert.equal(all.hosts.filter((host) => host.ip === '10.77.0.11').length, 1, 'inspectAll keeps the merged peer single')
  assert.equal(all.zerotier.central.discovered, 1)
  assert.equal(all.zerotier.scan.found, 1)
})

test('zt scan: a scanned peer upgrades an offline Central member instead of duplicating it', async (t) => {
  const world = makeWorld(t, {
    members: [
      member({ nodeId: 'a000000001', name: 'Sleepy', online: false, config: { ipAssignments: ['10.77.0.11'] } }),
    ],
    localIps: ['10.77.0.5'],
  })
  const token = 'C'.repeat(43)
  const centralFetch = world.fetchImpl
  const fetchImpl = async (url, init) => {
    if (String(url).includes(':3081/')) {
      return { ok: true, status: 200, json: async () => ({ v: 1, token }) }
    }
    return centralFetch(url, init)
  }
  const result = await inspectZeroTier({
    ...world.options,
    zerotierScan: true,
    scanAutoLogin: true,
    scanProbe: async (ip) => ip === '10.77.0.11',
    scanCache: new Map(),
    fetchImpl,
  })
  const peers = result.hosts.filter((host) => host.ip === '10.77.0.11')
  assert.equal(peers.length, 1, 'offline Central member and scan hit must stay a single peer')
  assert.equal(peers[0].id, `zt:${NET_A}:a000000001`, 'Central identity is kept')
  assert.equal(peers[0].name, 'Sleepy')
  assert.equal(peers[0].online, true, 'a successful subnet probe proves the peer is online')
  assert.equal(peers[0].autoLogin, true)
  const remote = new URL(peers[0].remoteUrl)
  assert.equal(remote.searchParams.get('token'), token)
  assert.equal(remote.searchParams.get('dshHostView'), '1')
  assert.equal(result.zerotier.central.discovered, 1)
  assert.equal(result.zerotier.scan.found, 1)
})

test('zt scan: a scan hit without an auto-login token still merges into the Central host', async (t) => {
  const world = makeWorld(t, {
    members: [
      member({ nodeId: 'a000000001', name: 'Charlie', config: { ipAssignments: ['10.77.0.11'] } }),
    ],
    localIps: ['10.77.0.5'],
  })
  const centralFetch = world.fetchImpl
  const fetchImpl = async (url, init) => {
    if (String(url).includes(':3081/')) {
      return { ok: false, status: 403, json: async () => ({ error: 'consent-required' }) }
    }
    return centralFetch(url, init)
  }
  const result = await inspectZeroTier({
    ...world.options,
    zerotierScan: true,
    scanAutoLogin: true,
    scanProbe: async (ip) => ip === '10.77.0.11',
    scanCache: new Map(),
    fetchImpl,
  })
  const peers = result.hosts.filter((host) => host.ip === '10.77.0.11')
  assert.equal(peers.length, 1, 'consent denied must not duplicate the Central host')
  assert.equal(peers[0].id, `zt:${NET_A}:a000000001`)
  assert.equal(peers[0].name, 'Charlie')
  assert.equal(peers[0].online, true)
  assert.equal('autoLogin' in peers[0], false)
  assert.equal(peers[0].remoteUrl, 'http://10.77.0.11:3080/?dshHostView=1')
  assert.equal(result.zerotier.central.discovered, 1)
  assert.equal(result.zerotier.scan.found, 1)
  assert.equal(JSON.stringify(result).includes('token='), false)
})

test('zt scan: scan.found counts only subnet-probed hosts, not Central-only members', async (t) => {
  const missing = path.join(tempRoot(t), 'missing')
  const world = makeWorld(t, {
    members: [
      member({ nodeId: 'a000000001', name: 'Central only', config: { ipAssignments: ['10.77.0.11'] } }),
    ],
    localIps: ['10.77.0.5'],
  })
  const scanOptions = { zerotierScan: true, scanProbe: async () => false, scanCache: new Map() }
  const direct = await inspectZeroTier({ ...world.options, ...scanOptions })
  assert.equal(direct.hosts.length, 1)
  assert.equal(direct.zerotier.central.discovered, 1)
  assert.deepEqual(direct.zerotier.scan, { enabled: true, found: 0 })

  const all = await inspectAll({
    ...isolatedOptions(missing),
    ...world.options,
    ...scanOptions,
  })
  assert.equal(all.hosts.length, 2, 'self + Central-only peer')
  assert.equal(all.zerotier.central.discovered, 1)
  assert.deepEqual(all.zerotier.scan, { enabled: true, found: 0 })
})

test('zt scan: disabled by default, ZEROTIER_SCAN=0, or autoDiscover=false', async () => {
  const missing = path.join(os.tmpdir(), `dsh-tailnet-missing-${process.pid}-${Date.now()}`)
  const interfaces = {
    [`ZeroTier One [${NET_A}]`]: [{ family: 'IPv4', address: '10.70.1.5', netmask: '255.255.255.0' }],
  }
  let calls = 0
  const scanProbe = async () => {
    calls += 1
    return true
  }
  const base = { zerotierDataDir: missing, interfaces, platform: 'win32', now: NOW, scanProbe }

  const noFlag = await inspectZeroTier({ ...base, env: {}, scanCache: new Map() })
  assert.equal(calls, 0)
  assert.deepEqual(noFlag.zerotier.scan, { enabled: false, found: 0 })
  assert.deepEqual(noFlag.hosts, [])

  const envOff = await inspectZeroTier({ ...base, env: { ZEROTIER_SCAN: '0' }, zerotierScan: true, scanCache: new Map() })
  assert.equal(calls, 0)
  assert.deepEqual(envOff.zerotier.scan, { enabled: false, found: 0 })

  const autoOff = await inspectZeroTier({ ...base, env: {}, config: { autoDiscover: false }, zerotierScan: true, scanCache: new Map() })
  assert.equal(calls, 0)
  assert.deepEqual(autoOff.zerotier.scan, { enabled: false, found: 0 })
})

test('zt scan: caches hits for the TTL and rescans after it expires', async () => {
  const missing = path.join(os.tmpdir(), `dsh-tailnet-missing-${process.pid}-${Date.now()}`)
  const interfaces = {
    [`ZeroTier One [${NET_A}]`]: [{ family: 'IPv4', address: '10.70.1.5', netmask: '255.255.255.0' }],
  }
  const cache = new Map()
  let calls = 0
  const options = {
    zerotierDataDir: missing,
    interfaces,
    env: {},
    platform: 'win32',
    now: NOW,
    zerotierScan: true,
    scanCache: cache,
    scanCacheTtlMs: 60000,
    scanProbe: async (ip) => {
      calls += 1
      return ip === '10.70.1.9'
    },
  }
  const first = await inspectZeroTier(options)
  assert.equal(calls, 253)
  assert.equal(first.hosts.length, 1)
  assert.equal(cache.size, 1)

  const cached = await inspectZeroTier({ ...options, now: NOW + 1000 })
  assert.equal(calls, 253)
  assert.equal(cached.hosts.length, 1)
  assert.deepEqual(cached.zerotier.scan, { enabled: true, found: 1 })

  const expired = await inspectZeroTier({ ...options, now: NOW + 60001 })
  assert.equal(calls, 506)
  assert.equal(expired.hosts.length, 1)
})
