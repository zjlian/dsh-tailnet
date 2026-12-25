/**
 * Tailscale status parsing and the host list / account / self projection.
 *
 * Pure functions only: the caller supplies the parsed status object, config,
 * hostname and platform. All filtering rules from DEV-CONTRACT live here:
 * same-account UserID (lossless), untagged, unshared, unexpired, offline
 * visibility, manual HTTPS hosts, deterministic naming and ordering.
 */

import { isRecord, isValidHostname, nonEmptyString, stripTrailingDot } from './util.js'
import { LIMITS, manualUrlIssue } from './config.js'

export const MAX_HOSTS = LIMITS.maxHosts
export const MAX_MANUAL_HOSTS = LIMITS.maxManualHosts
export const MAX_MANUAL_HOST_NAME = LIMITS.maxManualHostName

const SELF_NAME = '本机'

/**
 * Wrap numeric `UserID` (and numeric `ID`, which Tailscale also emits for
 * `User` records) values as JSON strings before `JSON.parse`, so 64-bit IDs
 * survive without Number precision loss. Peers and Self stay comparable as
 * canonical digit strings.
 */
export function wrapBigUserIds(text) {
  return String(text).replace(
    /("(?:ID|[A-Za-z]*UserID)"\s*:\s*)(-?\d+)(?=\s*[,\}\]])/g,
    '$1"$2"',
  )
}

/** Parse `tailscale status --json` output losslessly. Throws on bad input. */
export function parseStatusJson(text) {
  if (typeof text !== 'string' || text.trim() === '') throw new Error('empty status output')
  const parsed = JSON.parse(wrapBigUserIds(text.replace(/^\uFEFF/, '')))
  if (!isRecord(parsed)) throw new Error('status output is not a JSON object')
  return parsed
}

/**
 * Canonical, lossless UserID: digit string without leading zeros, or null for
 * missing/zero/non-numeric values.
 */
export function normalizeUserId(value) {
  if (value === undefined || value === null) return null
  if (typeof value === 'bigint') return value === 0n ? null : value.toString()
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || !Number.isInteger(value) || value <= 0) return null
    return String(value)
  }
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!/^\d+$/.test(trimmed)) return null
    const canonical = trimmed.replace(/^0+(?=\d)/, '')
    return canonical === '0' ? null : canonical
  }
  return null
}

function isEmptyId(value) {
  if (value === undefined || value === null || value === false) return true
  if (typeof value === 'number') return !Number.isFinite(value) || value === 0
  if (typeof value === 'bigint') return value === 0n
  if (typeof value === 'string') {
    const trimmed = value.trim()
    return trimmed === '' || /^0+$/.test(trimmed)
  }
  return false
}

function hasTags(value) {
  if (value === undefined || value === null) return false
  if (Array.isArray(value)) return value.length > 0
  if (typeof value === 'string') return value.trim() !== ''
  if (isRecord(value)) return Object.keys(value).length > 0
  return Boolean(value)
}

function firstIp(value) {
  if (!Array.isArray(value)) return null
  for (const item of value) {
    if (typeof item === 'string' && item.trim() !== '') return item.trim()
  }
  return null
}

function idString(value) {
  if (typeof value === 'string' && value.trim() !== '') return value.trim()
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return ''
}

/** The always-present local self host (used when Tailscale is missing/logged out). */
export function buildLocalSelf(hostname, platform) {
  return {
    id: 'self',
    name: SELF_NAME,
    hostName: typeof hostname === 'string' ? hostname : '',
    dnsName: null,
    ip: null,
    os: typeof platform === 'string' ? platform : '',
    online: true,
    self: true,
    lastSeen: null,
    source: 'local',
    remoteUrl: null,
  }
}

/**
 * `https://<dnsName>:<servePort>/?dshHostView=1` when dnsName is a legal
 * hostname and the port is valid; otherwise null. The port is always written
 * literally (including 443), matching the contract's URL shape.
 */
export function buildRemoteUrl(dnsName, servePort) {
  if (typeof dnsName !== 'string') return null
  const host = stripTrailingDot(dnsName)
  if (host === '' || !isValidHostname(host)) return null
  if (!Number.isInteger(servePort) || servePort < 1 || servePort > 65535) return null
  return `https://${host.toLowerCase()}:${servePort}/?dshHostView=1`
}

/**
 * Normalize a manual host URL with the URL parser and merge `dshHostView=1`
 * into its query, preserving existing query parameters and the fragment.
 * Rejects non-http(s) schemes and URLs carrying credentials. Returns null on
 * any problem; never echoes the input elsewhere.
 */
export function normalizeManualUrl(raw) {
  if (typeof raw !== 'string') return null
  if (/[\u0000-\u001f\u007f]/.test(raw)) return null
  const trimmed = raw.trim()
  if (trimmed === '') return null
  let url
  try {
    url = new URL(trimmed)
  } catch {
    return null
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  if (url.username !== '' || url.password !== '') return null
  if (url.hostname === '') return null
  const existing = url.searchParams.getAll('dshHostView')
  if (!(existing.length === 1 && existing[0] === '1')) {
    url.searchParams.set('dshHostView', '1')
  }
  return url.toString()
}

function buildManualHosts(rawHosts, notices) {
  const hosts = []
  if (!Array.isArray(rawHosts)) return hosts
  rawHosts.forEach((entry, index) => {
    const label = `manual host #${index + 1}`
    if (index >= MAX_MANUAL_HOSTS) {
      notices.push({ level: 'warn', message: `Ignored ${label}: at most ${MAX_MANUAL_HOSTS} manual hosts are supported.` })
      return
    }
    if (!isRecord(entry)) {
      notices.push({ level: 'warn', message: `Ignored ${label}: entry must be an object with name and url.` })
      return
    }
    const name = typeof entry.name === 'string' ? entry.name.trim() : ''
    if (name.length > MAX_MANUAL_HOST_NAME) {
      notices.push({ level: 'warn', message: `Ignored ${label}: name must be at most ${MAX_MANUAL_HOST_NAME} characters.` })
      return
    }
    const issue = manualUrlIssue(entry.url)
    if (issue !== null) {
      notices.push({ level: 'warn', message: `Ignored ${label}: ${issue}.` })
      return
    }
    const normalized = normalizeManualUrl(entry.url)
    if (normalized === null) {
      notices.push({ level: 'warn', message: `Ignored ${label}: url could not be normalized.` })
      return
    }
    let parsed
    try {
      parsed = new URL(entry.url.trim())
    } catch {
      notices.push({ level: 'warn', message: `Ignored ${label}: url could not be parsed.` })
      return
    }
    hosts.push({
      id: `manual:${index}`,
      name: name || parsed.hostname,
      hostName: parsed.hostname,
      dnsName: null,
      ip: null,
      os: '',
      online: true,
      self: false,
      lastSeen: null,
      source: 'manual',
      remoteUrl: normalized,
    })
  })
  return hosts
}

function findUser(users, userId) {
  if (!isRecord(users) || !userId) return null
  const direct = users[userId]
  if (isRecord(direct)) return direct
  for (const [key, value] of Object.entries(users)) {
    if (key === '__proto__' || !isRecord(value)) continue
    if (normalizeUserId(key) === userId || normalizeUserId(value.ID) === userId) return value
  }
  return null
}

function deriveTailnet(status, dnsName) {
  const current = isRecord(status.CurrentTailnet) ? status.CurrentTailnet : {}
  const magic = stripTrailingDot(typeof current.MagicDNSSuffix === 'string' ? current.MagicDNSSuffix : '')
  if (magic !== '') return magic
  const name = stripTrailingDot(typeof current.Name === 'string' ? current.Name : '')
  if (name !== '') return name
  if (typeof dnsName === 'string') {
    const parts = dnsName.split('.')
    if (parts.length > 1) return parts.slice(1).join('.')
  }
  return ''
}

function deriveAccount(status, userId, dnsName) {
  const user = findUser(status.User, userId)
  const loginName = nonEmptyString(user?.LoginName)
  const displayName = nonEmptyString(user?.DisplayName)
  if (loginName === '' && displayName === '') return null
  return {
    loginName,
    displayName: displayName || loginName,
    tailnet: deriveTailnet(status, dnsName),
  }
}

function collectAutoHosts(status, config, selfId, selfUid) {
  let rawPeers = []
  if (Array.isArray(status.Peer)) rawPeers = status.Peer
  else if (isRecord(status.Peer)) rawPeers = Object.values(status.Peer)

  const hosts = []
  rawPeers.forEach((peer, index) => {
    if (!isRecord(peer)) return
    // Exclude self (flag or same Tailscale node ID).
    if (peer.Self === true) return
    const peerId = idString(peer.ID)
    if (selfId !== '' && peerId === selfId) return
    // Shared, tagged, expired and other-account peers never become auto hosts.
    if (peer.ShareeNode === true) return
    if (!isEmptyId(peer.AltSharerUserID)) return
    if (hasTags(peer.Tags)) return
    if (peer.Expired === true) return
    if (normalizeUserId(peer.UserID) !== selfUid) return
    const online = peer.Online === true
    if (config.showOffline === false && !online) return

    const dnsName = stripTrailingDot(typeof peer.DNSName === 'string' ? peer.DNSName : '') || null
    const hostName = nonEmptyString(peer.HostName)
    const baseName = hostName || (dnsName ? dnsName.split('.')[0] : '') || peerId || `tailscale-${index + 1}`

    hosts.push({
      id: peerId || idString(peer.StableID) || `ts:${index}`,
      name: baseName,
      hostName,
      dnsName,
      ip: firstIp(peer.TailscaleIPs),
      os: typeof peer.OS === 'string' ? peer.OS : '',
      online,
      self: false,
      lastSeen: peer.LastSeen ?? null,
      source: 'tailscale',
      remoteUrl: buildRemoteUrl(dnsName, config.servePort),
    })
  })
  return hosts
}

/**
 * When display names collide (Tailscale HostNames are not unique, and manual
 * hosts can share a name), append a short DNS-derived suffix to the colliding
 * Tailscale hosts: the first DNS label when it differs from the name, else the
 * tailnet suffix. Manual hosts keep the name the user typed.
 */
function disambiguateNames(autoHosts, manualHosts) {
  const counts = new Map()
  for (const host of [...manualHosts, ...autoHosts]) {
    const key = host.name.toLowerCase()
    counts.set(key, (counts.get(key) || 0) + 1)
  }
  for (const host of autoHosts) {
    if ((counts.get(host.name.toLowerCase()) || 0) <= 1) continue
    if (typeof host.dnsName !== 'string' || host.dnsName === '') continue
    const labels = host.dnsName.split('.')
    const first = labels[0] || ''
    const rest = labels.slice(1).join('.')
    let suffix = ''
    if (first !== '' && first.toLowerCase() !== host.name.toLowerCase()) suffix = first
    else if (rest !== '') suffix = rest
    else suffix = host.dnsName
    host.name = `${host.name} (${suffix})`
  }
}

function compareByName(a, b) {
  const left = a.name.toLowerCase()
  const right = b.name.toLowerCase()
  if (left < right) return -1
  if (left > right) return 1
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

/**
 * Build account/self/hosts/notices from a parsed Tailscale status (or null
 * when the status could not be read). Always returns a local self host first,
 * even with no status at all.
 */
export function buildHosts({ status = null, config, hostname = '', platform = '' } = {}) {
  const notices = []
  const localSelf = buildLocalSelf(hostname, platform)
  const manualHosts = buildManualHosts(config?.manualHosts, notices)

  let self = localSelf
  let account = null
  let autoHosts = []

  const statusOk = isRecord(status)
  const backendState = statusOk && typeof status.BackendState === 'string' ? status.BackendState : ''
  const running = backendState === 'Running'
  const selfRaw = statusOk && isRecord(status.Self) ? status.Self : null

  if (running && selfRaw !== null) {
    const dnsName = stripTrailingDot(typeof selfRaw.DNSName === 'string' ? selfRaw.DNSName : '') || null
    self = {
      id: 'self',
      name: SELF_NAME,
      hostName: nonEmptyString(selfRaw.HostName) || (dnsName ? dnsName.split('.')[0] : '') || localSelf.hostName,
      dnsName,
      ip: firstIp(selfRaw.TailscaleIPs),
      os: nonEmptyString(selfRaw.OS) || localSelf.os,
      online: true,
      self: true,
      lastSeen: null,
      source: 'tailscale',
      remoteUrl: null,
    }
    const selfUid = normalizeUserId(selfRaw.UserID)
    account = deriveAccount(status, selfUid, dnsName)

    if (config?.autoDiscover === true) {
      if (hasTags(selfRaw.Tags)) {
        notices.push({
          level: 'info',
          message: 'Automatic discovery is off because this device is tagged. Only this computer and manual hosts are shown.',
        })
      } else if (selfUid === null) {
        notices.push({
          level: 'warn',
          message: 'Automatic discovery is off because Tailscale did not report a user ID for this computer. Only this computer and manual hosts are shown.',
        })
      } else {
        autoHosts = collectAutoHosts(status, config, idString(selfRaw.ID), selfUid)
      }
    }
  } else if (running && selfRaw === null) {
    notices.push({
      level: 'warn',
      message: 'Tailscale reported Running but did not include this computer; automatic discovery is off.',
    })
  }

  disambiguateNames(autoHosts, manualHosts)

  const onlineAuto = autoHosts.filter((host) => host.online).sort(compareByName)
  const offlineAuto = autoHosts.filter((host) => !host.online).sort(compareByName)

  const allHosts = [self, ...manualHosts, ...onlineAuto, ...offlineAuto]
  let hosts = allHosts
  if (allHosts.length > MAX_HOSTS) {
    hosts = allHosts.slice(0, MAX_HOSTS)
    notices.push({
      level: 'info',
      message: `Showing the first ${MAX_HOSTS} hosts (${allHosts.length} available).`,
    })
  }

  return { account, self, hosts, notices }
}
