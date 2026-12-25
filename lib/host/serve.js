/**
 * `tailscale serve status --json` interpretation.
 *
 * Never over-claims: `running` requires both a Running backend and a Web
 * handler for this machine on the configured serve port; `funnel` is true
 * only when the output actually marks allow-funnel for an entry.
 */

import { isRecord, stripTrailingDot, isValidHostname } from './util.js'

/** Split `host:port` keys as emitted under `Web`; null when malformed. */
function parseHostPort(key) {
  if (typeof key !== 'string') return null
  const index = key.lastIndexOf(':')
  if (index <= 0) return null
  const host = stripTrailingDot(key.slice(0, index))
  const port = Number(key.slice(index + 1))
  if (host === '' || !Number.isInteger(port) || port < 1 || port > 65535) return null
  return { host, port }
}

/** Web entries that actually carry at least one handler. */
function extractWebEntries(parsed) {
  const web = isRecord(parsed.Web) ? parsed.Web : isRecord(parsed.web) ? parsed.web : null
  if (web === null) return []
  const entries = []
  for (const [key, value] of Object.entries(web)) {
    if (key === '__proto__' || !isRecord(value)) continue
    const hostPort = parseHostPort(key)
    if (hostPort === null) continue
    const handlers = isRecord(value.Handlers) ? value.Handlers : null
    if (handlers === null || Object.keys(handlers).length === 0) continue
    entries.push({
      key,
      host: hostPort.host,
      port: hostPort.port,
      funnel: value.Funnel === true,
    })
  }
  return entries
}

function truthyFunnelValue(value) {
  if (value === true) return true
  if (isRecord(value)) return value.Allow === true || value.allow === true
  return false
}

/**
 * Infer whether Funnel is enabled from serve output. `AllowFunnel` is a map of
 * `host:port -> boolean`; a truthy entry (or a per-entry `Funnel: true`) means
 * the tailnet currently allows Funnel on some serve endpoint — report it so
 * the UI can warn, even if that endpoint is not on servePort.
 */
export function inferFunnel(parsed) {
  if (!isRecord(parsed)) return false
  const allow = parsed.AllowFunnel
  if (allow === true) return true
  if (isRecord(allow)) {
    for (const value of Object.values(allow)) {
      if (truthyFunnelValue(value)) return true
    }
  } else if (Array.isArray(allow) && allow.length > 0) {
    return true
  }
  if (isRecord(parsed.Web)) {
    for (const value of Object.values(parsed.Web)) {
      if (isRecord(value) && value.Funnel === true) return true
    }
  }
  return false
}

function pickServedEntry(entries, { selfDnsName, servePort }) {
  const onPort = entries.filter((entry) => entry.port === servePort)
  if (onPort.length === 0) return null
  const self = stripTrailingDot(typeof selfDnsName === 'string' ? selfDnsName : '').toLowerCase()
  if (self !== '') {
    return onPort.find((entry) => entry.host.toLowerCase() === self) || null
  }
  return onPort[0]
}

const NO_SERVE_TEXT = /^no serve config\b/i

/**
 * Interpret one `tailscale serve status --json` run.
 *
 * @param {object} input
 * @param {{ok:boolean,stdout:string,stderr:string,code:?string,detail:string}|null} input.run
 *   CLI outcome; null means the CLI itself is unavailable.
 * @param {boolean} input.backendRunning
 * @param {?string} input.selfDnsName
 * @param {number} input.servePort
 * @returns {{state:'running'|'inactive'|'unknown', url:?string, port:number, funnel:boolean, error:?string}}
 */
export function interpretServe({ run = null, backendRunning = false, selfDnsName = null, servePort = 8443 } = {}) {
  const port = Number.isInteger(servePort) && servePort >= 1 && servePort <= 65535 ? servePort : 8443
  const base = { state: 'unknown', url: null, port, funnel: false, error: null }

  if (run === null || run === undefined) {
    return { ...base, error: 'cli-unavailable' }
  }

  const stdout = typeof run.stdout === 'string' ? run.stdout.trim() : ''

  if (stdout === '') {
    if (run.ok) return { ...base, state: 'inactive' }
    return { ...base, error: run.detail || run.code || 'cli-error' }
  }

  let parsed
  try {
    parsed = JSON.parse(stdout.replace(/^\uFEFF/, ''))
  } catch {
    if (NO_SERVE_TEXT.test(stdout)) return { ...base, state: 'inactive' }
    if (run.ok) return { ...base, error: 'invalid-json' }
    return { ...base, error: run.detail || 'invalid-json' }
  }

  if (parsed === null || parsed === undefined) {
    return { ...base, state: 'inactive' }
  }
  if (!isRecord(parsed)) {
    return run.ok ? { ...base, error: 'invalid-json' } : { ...base, error: run.detail || 'invalid-json' }
  }

  const funnel = inferFunnel(parsed)
  const entries = extractWebEntries(parsed)
  if (entries.length === 0) {
    return { ...base, state: 'inactive', funnel }
  }

  const matched = pickServedEntry(entries, { selfDnsName, servePort: port })
  if (matched === null) {
    return { ...base, state: 'inactive', funnel }
  }
  if (!isValidHostname(matched.host)) {
    return { ...base, state: 'unknown', funnel, error: 'invalid-hostname' }
  }
  if (!backendRunning) {
    return { ...base, state: 'inactive', funnel }
  }

  return {
    state: 'running',
    url: `https://${matched.host.toLowerCase()}:${port}/`,
    port,
    funnel,
    error: null,
  }
}
