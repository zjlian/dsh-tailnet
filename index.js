/**
 * dsh-tailnet Host entry.
 *
 * Mounts three routes on the composition's WebServer:
 *   GET  /__dsh_tailnet/state   (owner only)  Tailscale + ZeroTier discovery + Serve state
 *   POST /__dsh_tailnet/config  (owner only)  validated save through configEditor
 *   GET  /__dsh_tailnet/info    (anonymous)   product identity
 *
 * `Config` is a plain Standard Schema v1 object (validate -> { value } or
 * { issues }); `apply` also normalizes whatever raw object the loader hands it.
 * No client code, profile files or package manifest are touched from here.
 */

import { Config, normalizeConfig } from './lib/host/config.js'
import { createTailnetService } from './lib/host/service.js'
import { registerRoutes } from './lib/host/routes.js'
import { version, dshVersion, instanceId, buildInfo } from './lib/host/info.js'
import { inspectAll } from './lib/host/inspect.js'

export const name = 'dsh-tailnet'

/** webServer is required; configEditor is optional and read lazily. */
export const inject = ['webServer']

export { Config, version, dshVersion, instanceId, buildInfo }

/**
 * @param {object} ctx Cordis plugin context (webServer injected).
 * @param {object} [config] raw or normalized plugin config.
 * @param {object} [overrides] test seams: inspect/now/cacheTtlMs/platform/env/
 *   hostname/exists/exec/timeoutMs/zerotierDataDir/interfaces/fetchImpl/apiBase/
 *   zerotierScan/scanProbe/scanTimeoutMs/scanCache/scanCacheTtlMs/
 *   getEditor/entry/version/dshVersion/instanceId.
 */
export function apply(ctx, config = {}, overrides = {}) {
  const normalized = normalizeConfig(config)
  const seams = overrides !== null && typeof overrides === 'object' ? overrides : {}

  const inspection = typeof seams.inspect === 'function'
    ? seams.inspect
    : (current) => inspectAll({
      config: current,
      platform: seams.platform,
      env: seams.env,
      hostname: seams.hostname,
      exists: seams.exists,
      exec: seams.exec,
      timeoutMs: seams.timeoutMs,
      now: seams.now,
      zerotierDataDir: seams.zerotierDataDir,
      interfaces: seams.interfaces,
      fetchImpl: seams.fetchImpl,
      apiBase: seams.apiBase,
      // Discover DSH Web hosts inside the user's own ZeroTier subnet(s) so
      // ZeroTier works without a Central token or a manual-host entry.
      zerotierScan: seams.zerotierScan !== false,
      scanProbe: seams.scanProbe,
      scanTimeoutMs: seams.scanTimeoutMs,
      scanCache: seams.scanCache,
      scanCacheTtlMs: seams.scanCacheTtlMs,
    })

  const service = createTailnetService({
    config: normalized,
    inspect: inspection,
    now: seams.now,
    cacheTtlMs: seams.cacheTtlMs,
    hostname: seams.hostname,
    platform: seams.platform,
  })

  const getEditor = () => {
    if (typeof seams.getEditor === 'function') return seams.getEditor()
    if (typeof ctx.get === 'function') return ctx.get('configEditor')
    return undefined
  }

  const getEntry = () => {
    if (seams.entry !== undefined) return seams.entry
    try {
      return ctx.fiber?.entry
    } catch {
      return undefined
    }
  }

  return registerRoutes(ctx, {
    service,
    version: seams.version ?? version,
    dshVersion: seams.dshVersion ?? dshVersion,
    instanceId: seams.instanceId ?? instanceId,
    getEditor,
    getEntry,
    onSaved: () => service.invalidate(),
  })
}
