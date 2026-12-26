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
import { disposeAutoServe, ensureZeroTierWeb } from './lib/host/autoserve.js'
import { resolveDesktopLoginToken } from './lib/host/desktoplogin.js'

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
export function apply(ctx, config = {}, overrides) {
  const normalized = normalizeConfig(config)
  const seams = overrides !== null && typeof overrides === 'object' ? overrides : {}
  // `undefined` only in the real Cordis entry (tests pass seam objects). Used
  // to limit the one-time Windows firewall prompt to production.
  const productionEntry = overrides === undefined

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
      scanAutoLogin: seams.scanAutoLogin !== false,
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

  const disposeRoutes = registerRoutes(ctx, {
    service,
    version: seams.version ?? version,
    dshVersion: seams.dshVersion ?? dshVersion,
    instanceId: seams.instanceId ?? instanceId,
    getEditor,
    getEntry,
    onSaved: () => service.invalidate(),
  })

  // Zero-config ZeroTier exposure (production, Windows): publish this Desktop
  // Host's own live WebServer on the ZeroTier address:3080 through an in-process
  // reverse proxy (no second DSH process sharing DSH_HOME, so sessions stay in
  // sync with the Desktop window). Firewall onboarding prompts/UAC only when the
  // inbound rule is missing; the optional 3081 token endpoint serves this Host's
  // own launch token to consenting peers. Never runs in tests (`overrides` is an
  // object there) and never blocks plugin activation.
  let cancelAutoServe = null
  if (productionEntry && process.platform === 'win32') {
    try {
      const controller = new AbortController()
      let timer = setTimeout(() => {
        timer = null
        if (controller.signal.aborted) return
        let upstreamOrigin = ''
        try { upstreamOrigin = ctx.webServer.getOrigin() } catch {}
        ensureZeroTierWeb({
          env: process.env,
          signal: controller.signal,
          upstreamOrigin,
          getLoginToken: () => resolveDesktopLoginToken(ctx),
        }).catch(() => {})
      }, 1500)
      if (timer && typeof timer.unref === 'function') timer.unref()
      cancelAutoServe = () => {
        try { clearTimeout(timer) } catch {}
        timer = null
        try { controller.abort() } catch {}
      }
    } catch {
      // onboarding must not break activation
    }
  }

  let cleaned = false
  const cleanup = () => {
    if (cleaned) return
    cleaned = true
    // DSH awaits this disposer during shutdown (including the Desktop update
    // handoff): cancel a pending/in-flight proxy start and close the proxy and
    // token endpoint this activation owns before the Host goes away.
    try { if (cancelAutoServe) cancelAutoServe() } catch {}
    try { disposeAutoServe() } catch {}
    disposeRoutes()
  }

  // Cordis calls a non-arrow `apply` with `new` (functions with a prototype
  // are treated as constructors). A function returned from that call is used
  // as the plugin instance instead of being collected as a disposer, so the
  // cleanup must also be registered through ctx.effect. This is the path the
  // real DSH loader takes on plugin reload and on the update shutdown.
  if (typeof ctx.effect === 'function') {
    ctx.effect(() => cleanup, 'dsh-tailnet: cleanup')
  }

  return cleanup
}
