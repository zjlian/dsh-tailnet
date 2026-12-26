/**
 * ZeroTier local state and optional ZeroTier Central member discovery.
 *
 * Everything here works without admin rights and without `zerotier-cli`:
 * - local networks come from `<dataDir>/networks.d/*.conf` (name, nwid) and
 *   local addresses from `os.networkInterfaces()` adapter names;
 * - Central (legacy API, token from `ZEROTIER_CENTRAL_TOKEN`) is optional,
 *   best effort, and never allowed to leak the token into state or notices.
 *
 * `inspectZeroTier` never throws for missing/unreadable data or failed HTTP;
 * failures become `zerotier.error` / `zerotier.central.error` and notices.
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { isIPv4 } from 'node:net'

import { normalizeConfig } from './config.js'
import { MAX_HOSTS } from './discovery.js'
import { isRecord, nonEmptyString } from './util.js'
import { intToIpv4, ipv4ToInt, netmaskToPrefix } from './ipv4.js'
import { fetchAutoLoginToken } from './autologin-protocol.js'

export const ZEROTIER_CENTRAL_API_BASE = 'https://api.zerotier.com/api/v1'
export const ZEROTIER_CENTRAL_TIMEOUT_MS = 8000
export const ZEROTIER_MAX_DISCOVERY_NETWORKS = 5
export const ZEROTIER_MAX_NETWORKS = 20
export const ZEROTIER_MAX_NAME = 80
export const ZEROTIER_ONLINE_WINDOW_MS = 5 * 60 * 1000
export const ZEROTIER_AUTO_PORT = 3080
export const ZEROTIER_SCAN_TIMEOUT_MS = 350
export const ZEROTIER_SCAN_TTL_MS = 120000
export const ZEROTIER_SCAN_CONCURRENCY = 64
export const ZEROTIER_SCAN_MAX_TARGETS = 254

export const ZEROTIER_NOTICE_DISCONNECTED = 'ZeroTier is installed but no joined network is connected. Only this computer and manual hosts are shown.'

/** ZeroTier-like adapter names: the Windows friendly name or a `zt*` ifname. */
export function isZeroTierInterfaceName(name) {
  return typeof name === 'string' && (/zerotier/i.test(name) || /^zt[a-z0-9]{6,}/i.test(name))
}

function cleanNetworkName(value) {
  let text = typeof value === 'string' ? value : ''
  text = text.replace(/[\u0000-\u001f\u007f]/g, ' ').trim()
  if (text.length > ZEROTIER_MAX_NAME) text = text.slice(0, ZEROTIER_MAX_NAME).trim()
  return text
}

function isDirectory(candidate) {
  try {
    return fs.statSync(candidate).isDirectory()
  } catch {
    return false
  }
}

/**
 * Candidate data directories in priority order. An explicit override (the
 * `zerotierDataDir` seam or `ZEROTIER_DATA_DIR`) is used exclusively so tests
 * and users can point at (or away from) a single location.
 */
export function zerotierDataDirCandidates({ env = {}, platform = process.platform, override = '' } = {}) {
  const explicit = nonEmptyString(override) || nonEmptyString(env.ZEROTIER_DATA_DIR)
  if (explicit !== '') return [explicit]
  const candidates = []
  if (platform === 'win32') {
    const programData = nonEmptyString(env.ProgramData)
      || nonEmptyString(env.PROGRAMDATA)
      || nonEmptyString(env.programdata)
      || 'C:\\ProgramData'
    candidates.push(path.join(programData, 'ZeroTier', 'One'))
  } else if (platform === 'darwin') {
    candidates.push('/Library/Application Support/ZeroTier/One')
  } else {
    candidates.push('/var/lib/zerotier-one')
  }
  // The upstream Linux default is also a valid location on other platforms.
  if (!candidates.includes('/var/lib/zerotier-one')) candidates.push('/var/lib/zerotier-one')
  return candidates
}

/**
 * Parse one networks.d conf file. The file name (`<nwid>.conf`) and an
 * `nwid=` line are both accepted as the id source, but the id must be exactly
 * 16 lowercase hex characters. `.local.conf` files are filtered by the caller.
 * Binary payload lines after the printable header are ignored.
 */
export function parseNetworkConf(text, fileName = '') {
  let rawNwid = ''
  let rawName = ''
  let sawName = false
  for (const line of String(text).replace(/^\uFEFF/, '').split(/\r?\n/)) {
    // The conf often carries binary blobs after the key=value header.
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(line)) break
    if (rawNwid === '') {
      const match = /^nwid=(.*)$/.exec(line)
      if (match !== null) rawNwid = match[1].trim()
    }
    if (!sawName) {
      const match = /^n=(.*)$/.exec(line)
      if (match !== null) {
        rawName = match[1]
        sawName = true
      }
    }
  }
  const stem = fileName.endsWith('.conf') ? fileName.slice(0, -'.conf'.length) : ''
  const id = /^[0-9a-f]{16}$/.test(rawNwid)
    ? rawNwid
    : /^[0-9a-f]{16}$/.test(stem)
      ? stem
      : ''
  if (id === '') return null
  return { id, name: cleanNetworkName(rawName) }
}

/**
 * Read `*.conf` directly in `networks.d`; missing/unreadable directories are
 * reported as an error code instead of throwing.
 */
function readNetworkDir(dataDir) {
  if (dataDir === '') return { networks: [], error: null, readable: false }
  const networksDir = path.join(dataDir, 'networks.d')
  let entries
  try {
    entries = fs.readdirSync(networksDir)
  } catch {
    return { networks: [], error: 'networks-unreadable', readable: false }
  }
  let error = null
  const byId = new Map()
  const files = []
  for (const entry of Array.isArray(entries) ? entries : []) {
    if (typeof entry !== 'string') continue
    if (!entry.endsWith('.conf') || entry.endsWith('.local.conf')) continue
    files.push(entry)
  }
  files.sort()
  for (const file of files) {
    let text
    try {
      text = fs.readFileSync(path.join(networksDir, file), 'utf8')
    } catch {
      error = 'networks-unreadable'
      continue
    }
    const parsed = parseNetworkConf(text, file)
    if (parsed !== null && !byId.has(parsed.id)) byId.set(parsed.id, parsed)
  }
  return { networks: [...byId.values()], error, readable: true }
}

/** Normalize `os.networkInterfaces()` (or a test seam) to `{ name, ips }[]`. */
function collectInterfaces(source) {
  let raw
  try {
    raw = typeof source === 'function'
      ? source()
      : source !== undefined && source !== null
        ? source
        : os.networkInterfaces()
  } catch {
    return []
  }
  if (!isRecord(raw)) return []
  const adapters = []
  for (const [rawName, list] of Object.entries(raw)) {
    const name = typeof rawName === 'string' ? rawName : String(rawName)
    const ips = []
    const seen = new Set()
    if (Array.isArray(list)) {
      for (const entry of list) {
        if (!isRecord(entry)) continue
        const family = entry.family
        const ipv4Family = family === 4 || (typeof family === 'string' && family.toLowerCase() === 'ipv4')
        if (!ipv4Family && family !== undefined && family !== null) continue
        const address = typeof entry.address === 'string' ? entry.address.trim() : ''
        if (!isIPv4(address) || seen.has(address)) continue
        seen.add(address)
        ips.push(address)
      }
    }
    adapters.push({ name, ips })
  }
  return adapters
}

/**
 * Adapter-only fallback: synthesize network entries from ZeroTier-like adapter
 * names that carry a 16-hex network id (e.g. `ZeroTier One [<nwid>]`). Entries
 * may have zero IPs (IPv6-only adapter) and then stay `disconnected`.
 */
function synthesizeNetworks(ztAdapters) {
  const byId = new Map()
  for (const adapter of ztAdapters) {
    const match = /[0-9a-f]{16}/i.exec(adapter.name)
    if (match === null) continue
    const id = match[0].toLowerCase()
    if (!byId.has(id)) byId.set(id, { id, name: '', ips: [], status: 'disconnected' })
    const network = byId.get(id)
    for (const ip of adapter.ips) {
      if (!network.ips.includes(ip)) network.ips.push(ip)
    }
  }
  const networks = [...byId.values()]
  for (const network of networks) network.status = network.ips.length > 0 ? 'connected' : 'disconnected'
  return networks
}

/**
 * Attach local IPv4s to parsed networks by adapter-name match. With exactly
 * one parsed network and no id match at all, all ZeroTier-like adapters are
 * treated as belonging to that network.
 */
function assignIps(networks, adapters, ztAdapters) {
  for (const network of networks) {
    const ips = []
    const seen = new Set()
    let matched = false
    for (const adapter of adapters) {
      if (!adapter.name.toLowerCase().includes(network.id)) continue
      matched = true
      for (const ip of adapter.ips) {
        if (seen.has(ip)) continue
        seen.add(ip)
        ips.push(ip)
      }
    }
    if (!matched && networks.length === 1) {
      for (const adapter of ztAdapters) {
        for (const ip of adapter.ips) {
          if (seen.has(ip)) continue
          seen.add(ip)
          ips.push(ip)
        }
      }
    }
    network.ips = ips
    network.status = ips.length > 0 ? 'connected' : 'disconnected'
  }
}

function compareNetworks(a, b) {
  const an = a.name.toLowerCase()
  const bn = b.name.toLowerCase()
  if (an < bn) return -1
  if (an > bn) return 1
  if (a.name < b.name) return -1
  if (a.name > b.name) return 1
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

/** Deterministic network order: name first, then 16-hex id; cap at 20. */
function sortNetworks(networks) {
  return [...networks].sort(compareNetworks).slice(0, ZEROTIER_MAX_NETWORKS)
}

/**
 * Local inspection: data dir discovery, network parsing, adapter mapping.
 * `running` is true when a network (or a ZeroTier-like adapter) has IPv4.
 * `selfIps` is every IPv4 on ZeroTier-like adapters, independent of whether an
 * adapter name could be mapped to a parsed network id.
 */
export function inspectZeroTierLocal(options = {}) {
  const opts = isRecord(options) ? options : {}
  const env = isRecord(opts.env) ? opts.env : process.env
  const platform = typeof opts.platform === 'string' ? opts.platform : process.platform
  const override = typeof opts.zerotierDataDir === 'string' ? opts.zerotierDataDir : ''
  const candidates = zerotierDataDirCandidates({ env, platform, override })
  let dataDir = ''
  for (const candidate of candidates) {
    if (isDirectory(candidate)) {
      dataDir = candidate
      break
    }
  }

  const read = readNetworkDir(dataDir)
  const adapters = collectInterfaces(opts.interfaces)
  const ztAdapters = adapters.filter((adapter) => isZeroTierInterfaceName(adapter.name))

  let networks
  if (read.networks.length > 0) {
    networks = sortNetworks(read.networks)
    assignIps(networks, adapters, ztAdapters)
  } else {
    networks = sortNetworks(synthesizeNetworks(ztAdapters))
  }

  const networksReadable = read.readable === true
  const installed = networksReadable || ztAdapters.length > 0
  const running = networks.some((network) => network.ips.length > 0)
    || ztAdapters.some((adapter) => adapter.ips.length > 0)

  // Adapter-only fallback is fully usable when the data directory cannot be
  // read (common for a normal Windows user). Do not surface a scary
  // `networks-unreadable` detail when the adapter already gives us a working
  // network/IP view. Partial reads that still produced parsed networks keep
  // their diagnostic.
  const error = read.networks.length === 0 && networks.length > 0 ? null : read.error
  const selfIps = []
  for (const adapter of ztAdapters) {
    for (const ip of adapter.ips) if (!selfIps.includes(ip)) selfIps.push(ip)
  }

  return { installed, running, dataDir, networks, error, selfIps }
}

function resolveNow(now) {
  if (typeof now === 'function') {
    try {
      const value = Number(now())
      if (Number.isFinite(value)) return value
    } catch {
      // fall through to Date.now
    }
  } else if (typeof now === 'number' && Number.isFinite(now)) {
    return now
  }
  return Date.now()
}

function resolveCentralTimeout(options) {
  for (const value of [options.centralTimeoutMs, options.zerotierTimeoutMs, options.timeoutMs]) {
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value
  }
  return ZEROTIER_CENTRAL_TIMEOUT_MS
}

function resolveApiBase(value) {
  const base = nonEmptyString(value) || ZEROTIER_CENTRAL_API_BASE
  return base.replace(/\/+$/, '')
}

function isAbortLike(error) {
  if (error === null || typeof error !== 'object') return false
  return error.name === 'AbortError'
    || error.name === 'TimeoutError'
    || error.code === 'ABORT_ERR'
    || error.code === 'ERR_ABORTED'
}

/**
 * One Central member request with a hard deadline (a never-settling injected
 * fetch cannot hang inspection). Returns a classified `{ ok, members }` or
 * `{ ok: false, error }`; never throws and never includes response text/token.
 */
async function fetchNetworkMembers({ fetchImpl, url, token, timeoutMs }) {
  const controller = new AbortController()
  let timer = null
  let timedOut = false
  const timeout = new Promise((resolve, reject) => {
    timer = setTimeout(() => {
      timedOut = true
      try {
        controller.abort()
      } catch {
        // Abort is best effort; the race below still settles.
      }
      const error = new Error('ZeroTier Central request timed out')
      error.name = 'AbortError'
      reject(error)
    }, timeoutMs)
  })

  const request = (async () => {
    let response
    try {
      response = await fetchImpl(url, {
        method: 'GET',
        headers: {
          Authorization: `token ${token}`,
          Accept: 'application/json',
        },
        signal: controller.signal,
      })
    } catch (error) {
      if (timedOut || isAbortLike(error)) return { ok: false, error: 'timeout' }
      return { ok: false, error: 'network-error' }
    }
    if (response === null || typeof response !== 'object') return { ok: false, error: 'network-error' }
    const status = typeof response.status === 'number' ? response.status : null
    if (status === 401 || status === 403) return { ok: false, error: 'unauthorized' }
    const accepted = response.ok === true
      || (response.ok === undefined && status !== null && status >= 200 && status < 300)
    if (!accepted) {
      return { ok: false, error: status !== null && status > 0 ? `http-${status}` : 'network-error' }
    }
    let payload
    try {
      if (typeof response.json === 'function') payload = await response.json()
      else if (typeof response.text === 'function') payload = JSON.parse(await response.text())
      else return { ok: false, error: 'invalid-json' }
    } catch (error) {
      if (timedOut || isAbortLike(error)) return { ok: false, error: 'timeout' }
      return { ok: false, error: 'invalid-json' }
    }
    if (!Array.isArray(payload)) return { ok: false, error: 'invalid-json' }
    return { ok: true, members: payload }
  })()

  try {
    return await Promise.race([request, timeout])
  } catch (error) {
    if (timedOut || isAbortLike(error)) return { ok: false, error: 'timeout' }
    return { ok: false, error: 'network-error' }
  } finally {
    if (timer !== null) clearTimeout(timer)
  }
}

/**
 * Project one Central member to a host. Returns null for members that must not
 * be listed: unauthorized, missing valid IPv4, or self (any assigned IP is a
 * local IPv4 of this network or any local ZeroTier adapter).
 *
 * Online rule: an explicit boolean `online` wins; otherwise a positive numeric
 * `lastSeen` within 5 minutes of `now` is online; otherwise offline (Central
 * always sends `lastSeen`, so unknown/absent means not provably online).
 */
function memberToHost(member, network, { nowMs, showOffline, selfIps }) {
  if (!isRecord(member)) return null
  const config = isRecord(member.config) ? member.config : {}
  if (config.authorized === false) return null
  const assignments = []
  if (Array.isArray(config.ipAssignments)) {
    for (const value of config.ipAssignments) {
      if (typeof value !== 'string') continue
      const address = value.trim()
      if (isIPv4(address)) assignments.push(address)
    }
  }
  if (assignments.length === 0) return null
  // Exclude this machine by every IPv4 on any local ZeroTier adapter, and keep
  // the network's mapped IPs too: an adapter may lack the nwid, belong to
  // another joined network, or carry the nwid without a ZeroTier-like name.
  // Listing ourselves as a remote host would open a loop back into this DSH.
  const localIps = new Set([
    ...(Array.isArray(selfIps) ? selfIps : []),
    ...(Array.isArray(network.ips) ? network.ips : []),
  ])
  if (assignments.some((address) => localIps.has(address))) return null

  const nodeId = nonEmptyString(member.nodeId)
  if (nodeId === '') return null
  const lastSeen = typeof member.lastSeen === 'number' && Number.isFinite(member.lastSeen)
    ? member.lastSeen
    : null
  let online
  if (typeof member.online === 'boolean') online = member.online
  else if (lastSeen !== null && lastSeen > 0) online = nowMs - lastSeen <= ZEROTIER_ONLINE_WINDOW_MS
  else online = false
  if (showOffline === false && !online) return null

  const name = cleanNetworkName(member.name)
    || cleanNetworkName(member.description)
    || cleanNetworkName(nodeId)
  const ip = assignments[0]
  return {
    id: `zt:${network.id}:${nodeId}`,
    name,
    hostName: '',
    dnsName: null,
    ip,
    os: '',
    online,
    self: false,
    lastSeen,
    source: 'zerotier',
    remoteUrl: `http://${ip}:${ZEROTIER_AUTO_PORT}/?dshHostView=1`,
    networkId: network.id,
    networkName: network.name,
  }
}

function compareZtHosts(a, b) {
  if (a.online !== b.online) return a.online ? -1 : 1
  const an = a.name.toLowerCase()
  const bn = b.name.toLowerCase()
  if (an < bn) return -1
  if (an > bn) return 1
  if (a.id < b.id) return -1
  if (a.id > b.id) return 1
  return 0
}

/**
 * Keep the first host per remoteUrl (input order wins). `existingUrls` lets the
 * caller pre-seed URLs already present in manual/Tailscale hosts.
 */
export function dedupeHostsByRemoteUrl(hosts, existingUrls = null) {
  const seen = existingUrls instanceof Set ? new Set(existingUrls) : new Set()
  const kept = []
  for (const host of hosts) {
    const url = isRecord(host) && typeof host.remoteUrl === 'string' ? host.remoteUrl : ''
    if (url !== '') {
      if (seen.has(url)) continue
      seen.add(url)
    }
    kept.push(host)
  }
  return kept
}

/**
 * Merge Central members and subnet-scan hits into one entry per peer IP.
 *
 * Both sources describe the same computer, but their remoteUrl differs once
 * the scan adds the auto-login token (and dshHostView). Deduping by URL
 * therefore listed the peer twice. Keep the first (Central) entry's friendly
 * name/id, adopt the scan's auto-login URL, and mark the peer online because
 * the subnet probe just reached it.
 */
function mergeZeroTierPeers(hosts) {
  const byIp = new Map()
  const merged = []
  for (const host of hosts) {
    if (!isRecord(host) || typeof host.ip !== 'string' || host.ip === '') {
      merged.push(host)
      continue
    }
    const current = byIp.get(host.ip)
    if (current === undefined) {
      const copy = { ...host }
      byIp.set(host.ip, copy)
      merged.push(copy)
      continue
    }
    if (host.online === true) current.online = true
    if (host.autoLogin === true && current.autoLogin !== true) {
      current.remoteUrl = host.remoteUrl
      current.autoLogin = true
      if (!current.networkId && host.networkId) current.networkId = host.networkId
      if (!current.networkName && host.networkName) current.networkName = host.networkName
    }
  }
  return merged
}

function scanNetworkIdFor(name, address, localNetworks) {
  const match = /(?:^|[^0-9a-f])([0-9a-f]{16})(?:[^0-9a-f]|$)/i.exec(name || '')
  if (match !== null) return match[1].toLowerCase()
  for (const network of Array.isArray(localNetworks) ? localNetworks : []) {
    if (network !== null && typeof network === 'object' && Array.isArray(network.ips) && network.ips.includes(address)) {
      return nonEmptyString(network.id).toLowerCase()
    }
  }
  return ''
}

/**
 * Enumerate candidate DSH Web hosts on the local ZeroTier subnet(s).
 *
 * Only ZeroTier-like adapters are used. Each adapter is probed within its own
 * IPv4 subnet when that subnet is between /24 and /30; larger networks fall
 * back to the /24 containing the local address so discovery stays bounded.
 * Already-local addresses are skipped and at most 254 candidates are returned;
 * the quota is shared round-robin across subnets so later networks are not starved.
 * Pure function (interfaces seam injectable) so it is easy to unit-test.
 *
 * @param {object} [options]
 * @param {object|Function} [options.interfaces] os.networkInterfaces() or seam
 * @param {Array} [options.localNetworks] parsed zeroTier networks (name map)
 * @returns {Array<{ip:string,networkId:string,networkName:string}>}
 */
export function zerotierScanCandidates({ interfaces, localNetworks = [] } = {}) {
  let raw
  try {
    raw = typeof interfaces === 'function'
      ? interfaces()
      : interfaces !== undefined && interfaces !== null
        ? interfaces
        : os.networkInterfaces()
  } catch {
    return []
  }
  if (!isRecord(raw)) return []

  const selfIps = new Set()
  const targets = new Map()
  for (const [rawName, list] of Object.entries(raw)) {
    if (!Array.isArray(list)) continue
    for (const entry of list) {
      if (!isRecord(entry)) continue
      const family = entry.family
      const ipv4Family = family === 4 || (typeof family === 'string' && family.toLowerCase() === 'ipv4')
      if (!ipv4Family && family !== undefined && family !== null) continue
      const address = typeof entry.address === 'string' ? entry.address.trim() : ''
      if (isIPv4(address)) selfIps.add(address)
    }
  }

  const names = new Map()
  for (const network of Array.isArray(localNetworks) ? localNetworks : []) {
    if (network !== null && typeof network === 'object' && nonEmptyString(network.id) !== '') {
      names.set(nonEmptyString(network.id).toLowerCase(), nonEmptyString(network.name))
    }
  }

  const ranges = []
  for (const [rawName, list] of Object.entries(raw)) {
    const name = typeof rawName === 'string' ? rawName : String(rawName)
    if (!isZeroTierInterfaceName(name) || !Array.isArray(list)) continue
    for (const entry of list) {
      if (!isRecord(entry)) continue
      const family = entry.family
      const ipv4Family = family === 4 || (typeof family === 'string' && family.toLowerCase() === 'ipv4')
      if (!ipv4Family && family !== undefined && family !== null) continue
      const address = typeof entry.address === 'string' ? entry.address.trim() : ''
      const addressInt = ipv4ToInt(address)
      if (addressInt === null) continue
      const prefix = netmaskToPrefix(typeof entry.netmask === 'string' ? entry.netmask.trim() : '')
      // /24 through /30 are scanned as-is; broader or point-to-point masks
      // fall back to the /24 containing the local address.
      const effectivePrefix = prefix >= 24 && prefix <= 30 ? prefix : 24
      const mask = (effectivePrefix === 32 ? 0xffffffff : (0xffffffff << (32 - effectivePrefix)) >>> 0) >>> 0
      const base = (addressInt & mask) >>> 0
      const hostBits = 32 - effectivePrefix
      const first = (base + 1) >>> 0
      const last = (base + ((2 ** hostBits) - 2)) >>> 0
      const networkId = scanNetworkIdFor(name, address, localNetworks)
      const networkName = networkId !== '' ? (names.get(networkId) || '') : ''
      ranges.push({ first, last, networkId, networkName })
    }
  }

  // Interleave subnets so the global 254-target quota is shared: without this,
  // the first /24 uses nearly the whole quota and later networks get almost no
  // probes. A single subnet still enumerates in its natural ascending order.
  const cursors = ranges.map((range) => range.first)
  let active = ranges.length
  while (targets.size < ZEROTIER_SCAN_MAX_TARGETS && active > 0) {
    for (let index = 0; index < ranges.length && targets.size < ZEROTIER_SCAN_MAX_TARGETS; index += 1) {
      const range = ranges[index]
      let cursor = cursors[index]
      if (cursor === null) continue
      while (cursor !== null) {
        const ip = intToIpv4(cursor)
        const done = cursor === range.last
        cursor = done ? null : (cursor + 1) >>> 0
        if (selfIps.has(ip) || targets.has(ip)) continue
        targets.set(ip, { ip, networkId: range.networkId, networkName: range.networkName })
        break
      }
      cursors[index] = cursor
      if (cursor === null) active -= 1
    }
  }
  return [...targets.values()]
}

async function readTextCapped(response, maxBytes) {
  if (!response || !response.body || typeof response.body.getReader !== 'function') {
    const text = typeof response?.text === 'function' ? await response.text() : ''
    return typeof text === 'string' ? text.slice(0, maxBytes) : ''
  }
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let total = 0
  let text = ''
  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      text += decoder.decode(value, { stream: true })
    }
  } finally {
    try { await reader.cancel() } catch {}
  }
  return text + decoder.decode()
}

/**
 * Resolve the one redirect probeDshLogin follows: the same-origin root redirect
 * that adds `dshHostView=1` (the Desktop web proxy uses it so remote views hide
 * their own host sidebar). Returns an absolute same-origin URL, or null.
 */
function probeRedirectUrl(response, requestUrl, ip, port) {
  if (!response || typeof response.status !== 'number' || response.status < 300 || response.status > 399) return null
  let location = ''
  try { location = String(response.headers?.get?.('location') || '').trim() } catch { return null }
  if (location === '') return null
  let target
  try { target = new URL(location, requestUrl) } catch { return null }
  if (target.protocol !== 'http:' || target.hostname !== ip || target.port !== String(port)) return null
  if (target.pathname !== '/' || target.searchParams.get('dshHostView') !== '1' || target.searchParams.has('token')) return null
  return target.href
}

/**
 * Probe one candidate over plain HTTP and recognize the DSH Web login page
 * (`Connect to this Host` / `id="token-form"`). Any other service or status is
 * ignored. The Desktop web proxy redirects a clean root request to
 * `/?dshHostView=1` before serving that login page, so follow that one safe
 * same-origin redirect. Never throws.
 */
export async function probeDshLogin(ip, { port = ZEROTIER_AUTO_PORT, timeoutMs = ZEROTIER_SCAN_TIMEOUT_MS, fetchImpl } = {}) {
  const doFetch = typeof fetchImpl === 'function'
    ? fetchImpl
    : typeof globalThis.fetch === 'function'
      ? globalThis.fetch
      : null
  if (doFetch === null || !isIPv4(ip)) return false
  const url = `http://${ip}:${port}/`
  const signal = AbortSignal.timeout(timeoutMs)
  let response
  try {
    response = await doFetch(url, {
      method: 'GET',
      redirect: 'manual',
      headers: { accept: 'text/html' },
      signal,
    })
    const redirectUrl = probeRedirectUrl(response, url, ip, port)
    if (redirectUrl !== null) {
      try { await response.body?.cancel?.() } catch {}
      response = await doFetch(redirectUrl, {
        method: 'GET',
        redirect: 'manual',
        headers: { accept: 'text/html' },
        signal,
      })
    }
  } catch {
    return false
  }
  try {
    if (!response || (response.status !== 401 && response.status !== 200)) {
      try { await response?.body?.cancel?.() } catch {}
      return false
    }
    const contentType = String(response.headers?.get?.('content-type') || '').toLowerCase()
    if (contentType !== '' && !contentType.includes('text/html')) {
      try { await response.body?.cancel?.() } catch {}
      return false
    }
    const text = await readTextCapped(response, 32768)
    return /Connect to this Host|连接到此 Host|连接到此主机|id=["']token-form["']/i.test(text)
  } catch {
    return false
  }
}

const defaultScanCache = new Map()

/**
 * Best-effort DSH Web discovery inside the user's own ZeroTier subnet.
 * Runs only when explicitly enabled by the caller (`zerotierScan: true`),
 * the config allows automatic discovery, `ZEROTIER_SCAN` is not `0`, and a
 * ZeroTier network is running. Results are cached for two minutes because a
 * /24 scan is up to 254 local probes.
 */
async function scanZeroTierDshWeb({ opts, local, env }) {
  const config = normalizeConfig(opts.config)
  if (config.autoDiscover === false) return { enabled: false, hosts: [] }
  if (nonEmptyString(env.ZEROTIER_SCAN) === '0') return { enabled: false, hosts: [] }
  if (opts.zerotierScan !== true || local.running !== true) return { enabled: false, hosts: [] }

  const targets = zerotierScanCandidates({ interfaces: opts.interfaces, localNetworks: local.networks })
  if (targets.length === 0) return { enabled: true, hosts: [] }

  const port = ZEROTIER_AUTO_PORT
  const cache = opts.scanCache instanceof Map ? opts.scanCache : defaultScanCache
  const nowMs = resolveNow(opts.now)
  const ttlMs = Number.isFinite(opts.scanCacheTtlMs) && opts.scanCacheTtlMs >= 0
    ? opts.scanCacheTtlMs
    : ZEROTIER_SCAN_TTL_MS
  const cacheKey = `${port}:${targets.map((target) => target.ip).join(',')}`
  const cached = cache.get(cacheKey)

  let hitIps
  if (cached && cached.ips instanceof Set && nowMs - cached.at < ttlMs) {
    hitIps = cached.ips
  } else {
    hitIps = new Set()
    const timeoutMs = Number.isFinite(opts.scanTimeoutMs) && opts.scanTimeoutMs > 0
      ? opts.scanTimeoutMs
      : ZEROTIER_SCAN_TIMEOUT_MS
    const fetchImpl = typeof opts.fetchImpl === 'function'
      ? opts.fetchImpl
      : typeof globalThis.fetch === 'function'
        ? globalThis.fetch
        : null
    const probe = typeof opts.scanProbe === 'function'
      ? opts.scanProbe
      : (ip, info) => probeDshLogin(ip, { ...info, fetchImpl })
    let next = 0
    const workers = Array.from({ length: Math.min(ZEROTIER_SCAN_CONCURRENCY, targets.length) }, async () => {
      for (;;) {
        const index = next
        next += 1
        if (index >= targets.length) return
        const target = targets[index]
        let ok = false
        try { ok = (await probe(target.ip, { port, timeoutMs })) === true } catch { ok = false }
        if (ok) hitIps.add(target.ip)
      }
    })
    await Promise.all(workers)
    cache.set(cacheKey, { at: nowMs, ips: hitIps })
    if (cache.size > 16) {
      const oldest = [...cache.keys()][0]
      cache.delete(oldest)
    }
  }

  // Optional auto-login: when the peer's dsh-tailnet has local consent and its
  // token endpoint is reachable on the ZeroTier address, open the host with
  // DSH's own startup-token login URL so the login/pairing page is skipped.
  // Without consent/endpoint this is exactly the old login-page remoteUrl.
  const tokens = new Map()
  if (opts.scanAutoLogin === true && hitIps.size > 0) {
    const doFetch = typeof opts.fetchImpl === 'function'
      ? opts.fetchImpl
      : typeof globalThis.fetch === 'function'
        ? globalThis.fetch
        : null
    if (doFetch) {
      await Promise.all([...hitIps].map(async (ip) => {
        try {
          const token = await fetchAutoLoginToken(ip, { fetchImpl: doFetch })
          if (token) tokens.set(ip, token)
        } catch {}
      }))
    }
  }
  const hosts = await Promise.all(targets.filter((target) => hitIps.has(target.ip)).map(async (target) => {
    const token = tokens.get(target.ip)
    const host = {
      id: `zt-scan:${target.ip}`,
      name: `ZeroTier ${target.ip}`,
      hostName: '',
      dnsName: null,
      ip: target.ip,
      os: '',
      online: true,
      self: false,
      lastSeen: null,
      source: 'zerotier',
            remoteUrl: token
              ? `http://${target.ip}:${port}/?token=${encodeURIComponent(token)}&dshHostView=1`
        : `http://${target.ip}:${port}/?dshHostView=1`,
      networkId: target.networkId,
      networkName: target.networkName,
    }
    if (token) host.autoLogin = true
    return host
  }))
  return { enabled: true, hosts }
}

/**
 * Full ZeroTier inspection without the 40-host truncation (the merge step in
 * `inspectAll` applies the global cap). Returns
 * `{ zerotier, hosts, notices }`, where `hosts` is sorted online/name/id and
 * deduped among ZeroTier hosts; `central.discovered` is a tentative count that
 * the caller may lower after cross-provider dedupe/truncation.
 *
 * Central failure policy: `ok:false` and `error` = code of the first failing
 * network (in sorted network order); hosts from successful networks are still
 * used so a partial outage never hides reachable members.
 */
export async function inspectZeroTierRaw(options = {}) {
  const opts = isRecord(options) ? options : {}
  const config = normalizeConfig(opts.config)
  const env = isRecord(opts.env) ? opts.env : process.env
  const local = inspectZeroTierLocal({
    zerotierDataDir: opts.zerotierDataDir,
    interfaces: opts.interfaces,
    platform: opts.platform,
    env,
  })

  const token = nonEmptyString(env.ZEROTIER_CENTRAL_TOKEN)
  const configured = token !== ''
  const central = { configured, ok: false, discovered: 0, error: null }
  let hosts = []
  const notices = []

  if (local.installed && !local.running) {
    notices.push({ level: 'warn', message: ZEROTIER_NOTICE_DISCONNECTED })
  }

  if (configured && config.autoDiscover === false) {
    central.error = 'auto-disabled'
  } else if (configured && local.networks.length > 0) {
    const targets = local.networks.slice(0, ZEROTIER_MAX_DISCOVERY_NETWORKS)
    const apiBase = resolveApiBase(opts.apiBase)
    const timeoutMs = resolveCentralTimeout(opts)
    const nowMs = resolveNow(opts.now)
    const fetchImpl = typeof opts.fetchImpl === 'function'
      ? opts.fetchImpl
      : typeof globalThis.fetch === 'function'
        ? globalThis.fetch
        : null

    let firstError = null
    if (fetchImpl === null) {
      firstError = 'network-error'
    } else {
      const results = await Promise.all(targets.map(async (network) => {
        const url = `${apiBase}/network/${encodeURIComponent(network.id)}/member`
        const result = await fetchNetworkMembers({ fetchImpl, url, token, timeoutMs })
        return { network, result }
      }))
      for (const { network, result } of results) {
        if (!result.ok) {
          if (firstError === null) firstError = result.error
          continue
        }
        for (const member of result.members) {
          const host = memberToHost(member, network, { nowMs, showOffline: config.showOffline, selfIps: local.selfIps })
          if (host !== null) hosts.push(host)
        }
      }
    }
    if (firstError === null) {
      central.ok = true
      central.error = null
    } else {
      central.ok = false
      central.error = firstError
    }
    hosts = dedupeHostsByRemoteUrl([...hosts].sort(compareZtHosts))
    central.discovered = hosts.length
  }

  if (central.configured && central.error !== null && central.error !== 'auto-disabled') {
    notices.push({
      level: 'warn',
      message: `ZeroTier Central discovery failed (${central.error}). ZeroTier network members are not listed; manual hosts still work.`,
    })
  }

  const scan = { enabled: false, found: 0 }
  const scanResult = await scanZeroTierDshWeb({ opts, local, env })
  if (scanResult.enabled) {
    scan.enabled = true
    if (scanResult.hosts.length > 0) {
      hosts = mergeZeroTierPeers([...hosts, ...scanResult.hosts]).sort(compareZtHosts)
      scan.found = scanResult.hosts.length
    }
  }

  return {
    zerotier: {
      installed: local.installed,
      running: local.running,
      dataDir: local.dataDir,
      networks: local.networks,
      central,
      scan,
      error: local.error,
    },
    hosts,
    notices,
  }
}

/**
 * Inspect ZeroTier only. `hosts` is truncated to MAX_HOSTS with the usual
 * "Showing the first N hosts (M available)." notice,
 * `central.discovered` counts the hosts that remain in `hosts`, and
 * `scan.found` counts subnet-probed hits (before de-duplication/truncation).
 *
 * Seams: config, env, platform, zerotierDataDir, interfaces, fetchImpl,
 * apiBase, now, timeoutMs/centralTimeoutMs/zerotierTimeoutMs.
 */
export async function inspectZeroTier(options = {}) {
  const raw = await inspectZeroTierRaw(options)
  const notices = [...raw.notices]
  let hosts = raw.hosts
  if (hosts.length > MAX_HOSTS) {
    const available = hosts.length
    hosts = hosts.slice(0, MAX_HOSTS)
    notices.push({
      level: 'info',
      message: `Showing the first ${MAX_HOSTS} hosts (${available} available).`,
    })
  }
  const discovered = hosts.filter((host) => host.source === 'zerotier').length
  return {
    zerotier: {
      ...raw.zerotier,
      central: { ...raw.zerotier.central, discovered },
      scan: { ...raw.zerotier.scan },
    },
    hosts,
    notices,
  }
}
