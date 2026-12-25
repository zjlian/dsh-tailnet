/**
 * Configuration defaults, limits, normalization and the Standard Schema used
 * by the Cordis loader and the POST /__dsh_tailnet/config route.
 *
 * The schema is a plain Standard Schema v1 object (no schemastery dependency).
 * `~standard.validate` is synchronous and returns `{ value }` (a complete,
 * normalized config) or `{ issues }` (messages only, never echoing values).
 */

import { isRecord } from './util.js'

export const PRODUCT = 'dsh-tailnet'

export const DEFAULT_CONFIG = Object.freeze({
  autoDiscover: true,
  confirmBeforeOpen: true,
  showOffline: true,
  servePort: 8443,
  refreshSeconds: 20,
  manualHosts: Object.freeze([]),
  tailscalePath: '',
})

export const LIMITS = Object.freeze({
  maxManualHosts: 20,
  maxManualHostName: 80,
  minRefreshSeconds: 5,
  maxRefreshSeconds: 300,
  minServePort: 1,
  maxServePort: 65535,
  maxTailscalePath: 1024,
  maxHosts: 40,
  maxBodyBytes: 64 * 1024,
})

export const CONFIG_KEYS = Object.freeze([
  'autoDiscover',
  'confirmBeforeOpen',
  'showOffline',
  'servePort',
  'refreshSeconds',
  'manualHosts',
  'tailscalePath',
])

const BOOLEAN_KEYS = ['autoDiscover', 'confirmBeforeOpen', 'showOffline']

/** A copy of the defaults with a fresh manualHosts array. */
export function defaultConfig() {
  return {
    autoDiscover: DEFAULT_CONFIG.autoDiscover,
    confirmBeforeOpen: DEFAULT_CONFIG.confirmBeforeOpen,
    showOffline: DEFAULT_CONFIG.showOffline,
    servePort: DEFAULT_CONFIG.servePort,
    refreshSeconds: DEFAULT_CONFIG.refreshSeconds,
    manualHosts: [],
    tailscalePath: DEFAULT_CONFIG.tailscalePath,
  }
}

/**
 * Best-effort normalization used by `apply`, the state builder and config
 * merges. Invalid individual fields fall back to their defaults; invalid
 * manual host URLs are kept as strings so the state builder can report them
 * as notices (the strict schema and POST route reject them before saving).
 */
export function normalizeConfig(value) {
  const source = isRecord(value) ? value : {}
  const result = defaultConfig()

  for (const key of BOOLEAN_KEYS) {
    if (typeof source[key] === 'boolean') result[key] = source[key]
  }

  if (
    typeof source.servePort === 'number'
    && Number.isInteger(source.servePort)
    && source.servePort >= LIMITS.minServePort
    && source.servePort <= LIMITS.maxServePort
  ) {
    result.servePort = source.servePort
  }

  if (
    typeof source.refreshSeconds === 'number'
    && Number.isInteger(source.refreshSeconds)
    && source.refreshSeconds >= LIMITS.minRefreshSeconds
    && source.refreshSeconds <= LIMITS.maxRefreshSeconds
  ) {
    result.refreshSeconds = source.refreshSeconds
  }

  if (typeof source.tailscalePath === 'string') {
    const trimmed = source.tailscalePath.trim()
    if (trimmed.length <= LIMITS.maxTailscalePath && !/[\u0000-\u001f\u007f]/.test(trimmed)) {
      result.tailscalePath = trimmed
    }
  }

  if (Array.isArray(source.manualHosts)) {
    const hosts = []
    for (const entry of source.manualHosts) {
      if (!isRecord(entry)) continue
      if (typeof entry.name !== 'string' || typeof entry.url !== 'string') continue
      hosts.push({ name: entry.name.trim(), url: entry.url.trim() })
      if (hosts.length >= LIMITS.maxManualHosts) break
    }
    result.manualHosts = hosts
  }

  return result
}

/** Human-readable reason a manual host URL is unacceptable, or null when valid. */
export function manualUrlIssue(raw) {
  if (typeof raw !== 'string') return 'url must be a string'
  if (/[\u0000-\u001f\u007f]/.test(raw)) return 'url must not contain control characters'
  const trimmed = raw.trim()
  if (trimmed === '') return 'url must not be empty'
  let url
  try {
    url = new URL(trimmed)
  } catch {
    return 'url must be a valid http(s) URL'
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return 'url must use http or https'
  if (url.username !== '' || url.password !== '') return 'url must not contain a username or password'
  if (url.hostname === '') return 'url must include a host'
  return null
}

/**
 * Validate the fields present in `value`. Returns issues plus a clean object
 * containing only keys that were present and valid. Missing keys are allowed
 * here so the same routine serves both the full Config schema and partial
 * POST patches.
 */
function validateFields(value) {
  const issues = []
  const clean = {}

  for (const key of Object.keys(value)) {
    if (!CONFIG_KEYS.includes(key)) {
      issues.push({ path: key, message: `unknown config field "${key}"` })
    }
  }

  for (const key of BOOLEAN_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(value, key)) continue
    if (typeof value[key] !== 'boolean') {
      issues.push({ path: key, message: `${key} must be a boolean` })
    } else {
      clean[key] = value[key]
    }
  }

  if (Object.prototype.hasOwnProperty.call(value, 'servePort')) {
    const port = value.servePort
    if (
      typeof port !== 'number'
      || !Number.isInteger(port)
      || port < LIMITS.minServePort
      || port > LIMITS.maxServePort
    ) {
      issues.push({
        path: 'servePort',
        message: `servePort must be an integer between ${LIMITS.minServePort} and ${LIMITS.maxServePort}`,
      })
    } else {
      clean.servePort = port
    }
  }

  if (Object.prototype.hasOwnProperty.call(value, 'refreshSeconds')) {
    const seconds = value.refreshSeconds
    if (
      typeof seconds !== 'number'
      || !Number.isInteger(seconds)
      || seconds < LIMITS.minRefreshSeconds
      || seconds > LIMITS.maxRefreshSeconds
    ) {
      issues.push({
        path: 'refreshSeconds',
        message: `refreshSeconds must be an integer between ${LIMITS.minRefreshSeconds} and ${LIMITS.maxRefreshSeconds}`,
      })
    } else {
      clean.refreshSeconds = seconds
    }
  }

  if (Object.prototype.hasOwnProperty.call(value, 'tailscalePath')) {
    const raw = value.tailscalePath
    if (typeof raw !== 'string') {
      issues.push({ path: 'tailscalePath', message: 'tailscalePath must be a string' })
    } else {
      const trimmed = raw.trim()
      if (trimmed.length > LIMITS.maxTailscalePath) {
        issues.push({
          path: 'tailscalePath',
          message: `tailscalePath must be at most ${LIMITS.maxTailscalePath} characters`,
        })
      } else if (/[\u0000-\u001f\u007f]/.test(trimmed)) {
        issues.push({ path: 'tailscalePath', message: 'tailscalePath must not contain control characters' })
      } else {
        clean.tailscalePath = trimmed
      }
    }
  }

  if (Object.prototype.hasOwnProperty.call(value, 'manualHosts')) {
    const list = value.manualHosts
    if (!Array.isArray(list)) {
      issues.push({ path: 'manualHosts', message: 'manualHosts must be an array' })
    } else if (list.length > LIMITS.maxManualHosts) {
      issues.push({
        path: 'manualHosts',
        message: `manualHosts must contain at most ${LIMITS.maxManualHosts} entries`,
      })
    } else {
      const cleanList = []
      let hasIssue = false
      list.forEach((entry, index) => {
        const prefix = `manualHosts[${index}]`
        if (!isRecord(entry)) {
          issues.push({ path: prefix, message: 'each manual host must be an object with name and url' })
          hasIssue = true
          return
        }
        let entryOk = true
        if (typeof entry.name !== 'string') {
          issues.push({ path: `${prefix}.name`, message: 'name must be a string' })
          entryOk = false
        } else if (entry.name.trim().length > LIMITS.maxManualHostName) {
          issues.push({
            path: `${prefix}.name`,
            message: `name must be at most ${LIMITS.maxManualHostName} characters`,
          })
          entryOk = false
        }
        if (typeof entry.url !== 'string') {
          issues.push({ path: `${prefix}.url`, message: 'url must be a string' })
          entryOk = false
        } else {
          const urlIssue = manualUrlIssue(entry.url)
          if (urlIssue !== null) {
            issues.push({ path: `${prefix}.url`, message: urlIssue })
            entryOk = false
          }
        }
        if (entryOk) cleanList.push({ name: entry.name.trim(), url: entry.url.trim() })
      })
      if (!hasIssue && issues.length === 0) clean.manualHosts = cleanList
    }
  }

  return { issues, clean }
}

/** Validate a partial config patch (POST body). Returns only the provided keys. */
export function validateConfigPatch(patch) {
  if (!isRecord(patch)) {
    return { ok: false, issues: [{ path: '', message: 'config patch must be a JSON object' }] }
  }
  const { issues, clean } = validateFields(patch)
  if (issues.length > 0) return { ok: false, issues }
  return { ok: true, value: clean }
}

/** Flatten issues into one message for the HTTP error envelope. */
export function formatIssues(issues) {
  const messages = []
  for (const issue of Array.isArray(issues) ? issues : []) {
    if (!issue || typeof issue.message !== 'string') continue
    const text = issue.path ? `${issue.path}: ${issue.message}` : issue.message
    if (!messages.includes(text)) messages.push(text)
  }
  return messages.join('; ') || 'invalid configuration'
}

/**
 * Standard Schema v1 object exported as `Config`. Unknown fields and invalid
 * values are rejected; missing fields take defaults; a valid result is the
 * complete normalized config so the loader hands `apply` a full object.
 */
export const Config = Object.freeze({
  '~standard': Object.freeze({
    version: 1,
    vendor: 'dsh-tailnet',
    validate(value) {
      if (value === undefined || value === null) {
        return { value: normalizeConfig({}) }
      }
      if (!isRecord(value)) {
        return { issues: [{ message: 'config must be an object' }] }
      }
      const { issues, clean } = validateFields(value)
      if (issues.length > 0) {
        return { issues: issues.map((issue) => ({ message: issue.path ? `${issue.path}: ${issue.message}` : issue.message })) }
      }
      return { value: normalizeConfig(clean) }
    },
  }),
})
