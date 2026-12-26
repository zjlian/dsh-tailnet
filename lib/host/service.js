/**
 * State service: a short (2 s) in-memory cache around one inspection so
 * repeated GET state calls do not re-run the CLI, with no background timers.
 * `getState()` resolves with a complete state object and never rejects.
 */

import { PRODUCT, normalizeConfig } from './config.js'
import { buildHosts, buildLocalSelf } from './discovery.js'
import { defaultHostname } from './util.js'
import { inspectTailnet } from './inspect.js'

export const STATE_CACHE_TTL_MS = 2000

/**
 * Last-resort state used when inspection itself threw (a bug or unexpected
 * runtime failure): still shaped exactly like a normal state, still includes
 * local + valid manual hosts, and never exposes the internal error message.
 */
export function createFallbackState(config, { now = Date.now, hostname, platform } = {}) {
  const normalized = normalizeConfig(config)
  const host = typeof hostname === 'string' ? hostname : defaultHostname()
  const plat = typeof platform === 'string' ? platform : process.platform
  let discovery
  try {
    discovery = buildHosts({ status: null, config: normalized, hostname: host, platform: plat })
  } catch {
    const local = buildLocalSelf(host, plat)
    discovery = { account: null, self: local, hosts: [local], notices: [] }
  }
  return {
    product: PRODUCT,
    generatedAt: new Date(now()).toISOString(),
    backend: {
      installed: true,
      state: 'CLIError',
      running: false,
      cliPath: '',
      error: 'internal-error',
    },
    account: null,
    self: discovery.self,
    serve: {
      state: 'unknown',
      url: null,
      port: normalized.servePort,
      funnel: false,
      error: 'internal-error',
    },
    config: normalized,
    hosts: discovery.hosts,
    notices: [
      ...discovery.notices,
      { level: 'error', message: 'Tailnet state could not be collected because of an unexpected error.' },
    ],
    zerotier: null,
  }
}

function normalizeInspection(parts, config) {
  if (parts === null || typeof parts !== 'object') throw new Error('inspection returned no data')
  if (parts.backend === null || typeof parts.backend !== 'object') throw new Error('inspection has no backend')
  if (parts.self === null || typeof parts.self !== 'object') throw new Error('inspection has no self host')
  if (!Array.isArray(parts.hosts) || parts.hosts.length === 0) throw new Error('inspection has no hosts')
  return {
    product: PRODUCT,
    backend: parts.backend,
    account: parts.account ?? null,
    self: parts.self,
    serve: parts.serve ?? {
      state: 'unknown',
      url: null,
      port: config.servePort,
      funnel: false,
      error: 'internal-error',
    },
    config,
    hosts: parts.hosts,
    notices: Array.isArray(parts.notices) ? parts.notices : [],
    zerotier: parts.zerotier ?? null,
  }
}

/**
 * @param {object} options
 * @param {object} options.config raw or normalized config
 * @param {Function} [options.inspect] async (config) => inspection parts
 * @param {Function} [options.now] clock in ms (tests)
 * @param {number} [options.cacheTtlMs] 0 disables caching
 * @param {string} [options.hostname]
 * @param {string} [options.platform]
 */
export function createTailnetService({
  config,
  inspect = inspectTailnet,
  now = Date.now,
  cacheTtlMs = STATE_CACHE_TTL_MS,
  hostname,
  platform,
} = {}) {
  const normalized = normalizeConfig(config)
  const ttl = Number.isFinite(cacheTtlMs) && cacheTtlMs >= 0 ? cacheTtlMs : STATE_CACHE_TTL_MS
  const clock = typeof now === 'function' ? now : Date.now
  const runInspect = typeof inspect === 'function' ? inspect : inspectTailnet

  let cache = null
  let inflight = null
  let generation = 0

  async function buildState() {
    try {
      const parts = await runInspect(normalized)
      const state = normalizeInspection(parts, normalized)
      return { ...state, generatedAt: new Date(clock()).toISOString() }
    } catch {
      return createFallbackState(normalized, { now: clock, hostname, platform })
    }
  }

  return {
    getConfig() {
      return normalized
    },
    invalidate() {
      cache = null
      generation += 1
      // Detach any inspection started before the save. Its result still
      // settles for callers already waiting on it, but must not be cached or
      // shared with a request that starts after invalidation.
      inflight = null
    },
    getFallbackState() {
      return createFallbackState(normalized, { now: clock, hostname, platform })
    },
    async getState() {
      const current = clock()
      if (cache !== null && current - cache.at >= 0 && current - cache.at < ttl) {
        return cache.state
      }
      if (inflight !== null) return inflight
      const startedGeneration = generation
      const pending = buildState()
        .then((state) => {
          if (generation === startedGeneration) cache = { at: clock(), state }
          return state
        })
        .catch(() => createFallbackState(normalized, { now: clock, hostname, platform }))
        .finally(() => {
          if (inflight === pending) inflight = null
        })
      inflight = pending
      return pending
    },
  }
}
