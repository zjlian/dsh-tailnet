/**
 * Zero-config ZeroTier exposure for DSH Desktop.
 *
 * When this machine is attached to a ZeroTier network and nothing is serving
 * DSH Web on its ZeroTier address:3080 yet, expose the Desktop Host's own
 * WebServer through an in-process reverse proxy bound to that address.
 *
 * Earlier versions started a second DSH Web process with the same DSH_HOME
 * (eventually a mirrored `dsh-tailnet-web` profile). That broke DSH's single-
 * writer storage/workspace assumptions: the second process opened its own
 * in-memory Workspace registry and header index at startup, so sessions
 * created in Desktop afterwards never appeared in the remote sidebar. The
 * proxy removes the second process entirely: remote browsers talk to the
 * same live Host as the Desktop window, with DSH's own login/token flow and
 * the exact same workspaces, sessions and in-flight updates.
 *
 * Startup also runs the existing firewall onboarding (prompt/UAC only when
 * the ZeroTier-scoped inbound rule for 3080 is missing) and, when the user
 * previously granted consent, exposes the Desktop Host's own launch token on
 * port 3081 to the local ZeroTier subnet for auto-login.
 *
 * Lifecycle: the proxy and token endpoint belong to this plugin activation.
 * Plugin disposal (Desktop quit, update handoff, plugin reload) closes both
 * before returning, so no listener or child survives the activation. A legacy
 * auto-started DSH Web process occupying 3080 is stopped and replaced by the
 * proxy during activation; unrelated listeners are never killed.
 */

import fs from 'node:fs'
import { isIPv4 } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

import { inspectZeroTierLocal } from './zerotier.js'
import { FIREWALL_PORT, promptFirewallAccess } from './firewall.js'
import { ensureAutoLogin, stopAutoLoginServer } from './autologin.js'
import { startDesktopWebProxy } from './webproxy.js'

export const AUTOSERVE_DIAG_LOG = 'dsh-tailnet-autoserve.log'
export const LEGACY_MIRRORED_PROFILE = 'dsh-tailnet-web'
// Stable loopback authority for rewritten Host/Origin headers. DSH's browser
// cookie binds to this authority, so keeping it constant lets a remote browser
// stay signed in across Desktop restarts even though the loopback WebServer
// port is randomly allocated on each launch. 127.0.0.1:<port> is accepted by
// DSH's trusted-host checks without modifying Desktop's profile configuration.
export const PROXY_REWRITE_AUTHORITY = '127.0.0.1:3080'

/** Active proxy handle owned by this module activation, or null. */
let activeProxy = null

function appendDiag(env, message) {
  try {
    fs.appendFileSync(path.join(os.tmpdir(), AUTOSERVE_DIAG_LOG), `${new Date().toISOString()} ${message}\n`)
  } catch {}
}

function findListenerPid(ip, port) {
  try {
    const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-NetTCPConnection -LocalAddress '${ip}' -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1).OwningProcess`], { encoding: 'utf8', timeout: 4000, windowsHide: true })
    const pid = Number(String(out).trim())
    return Number.isInteger(pid) && pid > 0 ? pid : 0
  } catch { return 0 }
}

function readProcessCommandLine(pid) {
  try {
    return String(execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-CimInstance Win32_Process -Filter "ProcessId = ${Number(pid)}").CommandLine`], { encoding: 'utf8', timeout: 4000, windowsHide: true })).trim()
  } catch { return '' }
}

function stopProcessTree(pid) {
  const numeric = Number(pid)
  if (!Number.isInteger(numeric) || numeric <= 0) return false
  try {
    // DSH's whole-application shutdown allows 5 s for every plugin disposer;
    // taskkill normally returns in well under a second, so bound it to leave
    // room for the rest of the disposal and the updater handoff.
    execFileSync('taskkill', ['/PID', String(numeric), '/T', '/F'], { stdio: 'ignore', timeout: 2500, windowsHide: true })
    return true
  } catch { return false }
}

export function commandLineProfile(commandLine) {
  const match = String(commandLine || '').match(/--profile(?:=|\s+)(?:"([^"]+)"|'([^']+)'|([^\s]+))/)
  return match ? (match[1] || match[2] || match[3] || '') : ''
}

/** Only DSH Web processes previously auto-started/used on 3080 are replaced. */
export function isLegacyAutoServedProfile(profile) {
  return profile === 'web' || profile === LEGACY_MIRRORED_PROFILE
}

function parseOrigin(value) {
  try {
    const url = new URL(String(value || ''))
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    return url
  } catch { return null }
}

function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)) }

/**
 * Ensure this machine's DSH Desktop is reachable through ZeroTier. Safe to
 * call on every plugin activation; a proxy already owned by this activation is
 * reused. Never throws.
 *
 * Production passes `upstreamOrigin` (the Desktop WebServer origin from
 * ctx.webServer.getOrigin()) and `getLoginToken` (the Desktop Host's launch
 * token from webserver/entry-url). Tests may inject `interfaces`, `prompt`,
 * `findListener`/`readCommandLine`/`stopListener` and `startProxy`.
 */
export async function ensureZeroTierWeb(options = {}) {
  const env = options.env !== null && typeof options.env === 'object' ? options.env : process.env
  const platform = typeof options.platform === 'string' ? options.platform : process.platform
  const prompt = typeof options.prompt === 'function' ? options.prompt : promptFirewallAccess
  const promptAllowed = env.DSH_TAILNET_FIREWALL_PROMPT !== '0'
  const dshHome = typeof env.DSH_HOME === 'string' && env.DSH_HOME.trim() !== ''
    ? env.DSH_HOME.trim()
    : path.join(os.homedir(), '.dsh')
  const signal = options.signal !== null && typeof options.signal === 'object' && typeof options.signal.aborted === 'boolean'
    ? options.signal
    : undefined
  const cancelled = () => signal !== undefined && signal.aborted === true
  const findListener = typeof options.findListener === 'function' ? options.findListener : findListenerPid
  const readCommandLine = typeof options.readCommandLine === 'function' ? options.readCommandLine : readProcessCommandLine
  const stopListener = typeof options.stopListener === 'function' ? options.stopListener : stopProcessTree
  const startProxy = typeof options.startProxy === 'function' ? options.startProxy : startDesktopWebProxy
  const getLoginToken = typeof options.getLoginToken === 'function' ? options.getLoginToken : undefined
  const upstream = parseOrigin(options.upstreamOrigin)

  const outcome = (started, extra = {}) => {
    const result = { started, ...extra }
    return result
  }

  const reuse = async (ip) => {
    appendDiag(env, `already serving on ${ip}:${FIREWALL_PORT}`)
    if (promptAllowed) {
      try { await prompt({ env, platform }) } catch {}
    }
    if (cancelled()) {
      appendDiag(env, 'skip: cancelled during firewall onboarding')
      return outcome(false, { reason: 'cancelled' })
    }
    try { await ensureAutoLogin({ env, platform, interfaces: options.interfaces, dshHome, getLoginToken, signal }) } catch {}
    return outcome(false, { alreadyServing: true, ip })
  }

  try {
    if (platform !== 'win32') return outcome(false, { reason: 'unsupported-platform' })
    if (cancelled()) {
      appendDiag(env, 'skip: cancelled before start')
      return outcome(false, { reason: 'cancelled' })
    }
    const local = inspectZeroTierLocal({ env, platform, interfaces: options.interfaces })
    if (!local.running) {
      appendDiag(env, 'skip: ZeroTier is not running')
      return outcome(false, { reason: 'zerotier-not-running' })
    }
    const ips = []
    for (const network of local.networks) {
      for (const ip of network.ips) if (isIPv4(ip) && !ips.includes(ip)) ips.push(ip)
    }
    if (ips.length === 0) {
      appendDiag(env, 'skip: no ZeroTier IPv4')
      return outcome(false, { reason: 'no-zerotier-ip' })
    }
    if (env.DSH_TAILNET_AUTOSERVE === '0') {
      appendDiag(env, 'autoserve disabled by DSH_TAILNET_AUTOSERVE=0')
      return outcome(false, { reason: 'autoserve-disabled' })
    }
    if (upstream === null) {
      appendDiag(env, 'skip: Desktop WebServer origin is unavailable')
      return outcome(false, { reason: 'no-upstream-origin' })
    }
    const ip = ips[0]
    if (activeProxy && activeProxy.host === ip && activeProxy.upstreamOrigin === upstream.origin && activeProxy.port === FIREWALL_PORT) {
      return reuse(ip)
    }
    if (upstream.protocol === 'http:' && upstream.hostname === ip && Number(upstream.port || 80) === FIREWALL_PORT) {
      return reuse(ip)
    }

    // Close a proxy left from an earlier call with a different upstream/address.
    if (activeProxy) {
      const staleProxy = activeProxy
      activeProxy = null
      appendDiag(env, `closing stale desktop web proxy on ${staleProxy.host}:${staleProxy.port}`)
      try { await staleProxy.close() } catch {}
    }

    const proxyOptions = {
      host: ip,
      port: FIREWALL_PORT,
      upstreamOrigin: upstream.origin,
      rewriteAuthority: PROXY_REWRITE_AUTHORITY,
      log: (message) => appendDiag(env, message),
    }
    let proxy = null
    let startError = null
    try {
      proxy = await startProxy(proxyOptions)
    } catch (error) {
      startError = error || new Error('proxy start failed')
    }
    if (proxy === null || proxy === undefined) {
      const code = startError && startError.code ? String(startError.code) : ''
      if (code === 'EADDRINUSE') {
        appendDiag(env, `port ${FIREWALL_PORT} on ${ip} is already in use`)
        let pid = 0
        try { pid = Number(findListener(ip, FIREWALL_PORT)) || 0 } catch {}
        let commandLine = ''
        if (pid > 0) { try { commandLine = String(readCommandLine(pid) || '') } catch {} }
        const activeProfile = commandLineProfile(commandLine)
        if (pid > 0 && isLegacyAutoServedProfile(activeProfile)) {
          appendDiag(env, `replacing legacy auto-served DSH Web pid=${pid} profile=${activeProfile}`)
          let stopped = false
          try { stopped = stopListener(pid) !== false } catch {}
          if (stopped) {
            await sleep(options.replaceDelayMs !== undefined ? Number(options.replaceDelayMs) || 0 : 500)
            if (cancelled()) {
              appendDiag(env, 'skip: cancelled while replacing legacy listener')
              return outcome(false, { reason: 'cancelled' })
            }
            startError = null
            try {
              proxy = await startProxy(proxyOptions)
            } catch (error) {
              startError = error || new Error('proxy restart failed')
            }
          }
        }
      }
      if (proxy === null || proxy === undefined) {
        const reason = startError && String(startError.code) === 'EADDRINUSE' ? 'port-in-use' : 'bind-failed'
        appendDiag(env, `could not start desktop web proxy on ${ip}:${FIREWALL_PORT} (${reason})`)
        return outcome(false, { reason })
      }
    }
    if (cancelled()) {
      try { await proxy.close() } catch {}
      appendDiag(env, 'skip: cancelled after binding desktop web proxy')
      return outcome(false, { reason: 'cancelled' })
    }
    activeProxy = proxy
    try { proxy.dshTailnetEnv = env } catch {}
    appendDiag(env, `desktop web proxy listening on ${ip}:${FIREWALL_PORT} -> ${upstream.origin}`)

    if (promptAllowed) {
      try { await prompt({ env, platform }) } catch {}
    }
    if (cancelled()) {
      appendDiag(env, 'skip: cancelled after firewall onboarding')
      return outcome(true, { ready: true, ip })
    }
    try { await ensureAutoLogin({ env, platform, interfaces: options.interfaces, dshHome, getLoginToken, signal }) } catch {}
    return outcome(true, { ready: true, ip })
  } catch (error) {
    appendDiag(env, `error: ${error && error.message}`)
    return outcome(false, { reason: 'error' })
  }
}

/**
 * Plugin unload cleanup: close the desktop web proxy and token endpoint owned
 * by this activation. Never stops a DSH Desktop process or unrelated listener.
 */
export function disposeAutoServe() {
  const proxy = activeProxy
  activeProxy = null
  try { stopAutoLoginServer() } catch {}
  if (proxy === null || proxy === undefined) return
  try { appendDiag(proxy.dshTailnetEnv, `closing desktop web proxy on ${proxy.host}:${proxy.port} for plugin disposal`) } catch {}
  try {
    const closed = proxy.close()
    if (closed && typeof closed.catch === 'function') closed.catch(() => {})
  } catch {}
}
