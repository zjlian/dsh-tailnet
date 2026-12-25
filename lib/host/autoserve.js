/**
 * Zero-config ZeroTier exposure for DSH Desktop.
 *
 * When this machine is attached to a ZeroTier network and nothing is serving
 * DSH Web on its ZeroTier address:3080 yet, start the bundled DSH CLI's `web`
 * profile with the user's real DSH_HOME, bound to that ZeroTier address. Once
 * it answers the DSH login page, run the 0.4.x firewall onboarding (which only
 * prompts/UAC when the inbound rule is missing). Other machines' dsh-tailnet
 * subnet probes then discover this machine automatically — no manual host,
 * token, command or port entry.
 *
 * The started server is a normal local DSH Web host with DSH's own login page;
 * the startup login URL is written only to %TEMP%\dsh-tailnet-web.log on this
 * machine (never to plugin state, notices, config or the network). When a
 * Desktop profile exists, the server boots a private mirror of that profile
 * (same third-party plugins and slash commands, minus the Electron-only
 * desktop-host bundle) instead of the bare `web` profile.
 *
 * Lifecycle: the DSH Web child belongs to the plugin activation that started
 * it. Plugin disposal (DSH Desktop quit or update handoff, or a plugin reload)
 * stops that process tree before returning, so a leftover DSH Web can never
 * keep the install directory busy for the Desktop updater. Disposal only
 * stops a child this activation started; a manually started listener that was
 * merely reused is left running (the pre-0.6.2 rule that upgrades a bare
 * `web` listener to the mirrored profile is unchanged).
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync, spawn } from 'node:child_process'
import { isIPv4 } from 'node:net'

import { inspectZeroTierLocal, probeDshLogin } from './zerotier.js'
import { FIREWALL_PORT, promptFirewallAccess } from './firewall.js'
import { ensureAutoLogin, stopAutoLoginServer } from './autologin.js'
import { prepareDesktopWebProfile } from './desktopprofile.js'

export const AUTOSERVE_WEB_LOG = 'dsh-tailnet-web.log'
export const AUTOSERVE_DIAG_LOG = 'dsh-tailnet-autoserve.log'

/**
 * The DSH Web child started by this plugin module, or null. Keeping the child
 * handle lets disposal stop exactly the process tree this plugin owns and
 * never a manually started listener on the same port.
 */
let owned = null

function appendDiag(env, message) {
  try {
    fs.appendFileSync(path.join(os.tmpdir(), AUTOSERVE_DIAG_LOG), `${new Date().toISOString()} ${message}\n`)
  } catch {}
}

/** Fixed argument list for the bundled DSH CLI web profile. */
export function zeroTierWebArgs(ip, profile = 'web') {
  return ['--profile', profile, '--no-open', '--host', ip, '--port', String(FIREWALL_PORT), '--public-url', `http://${ip}:${FIREWALL_PORT}/`, '--trusted-host', ip]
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

function commandLineProfile(commandLine) {
  const match = String(commandLine || '').match(/--profile(?:=|\s+)(?:"([^"]+)"|'([^']+)'|([^\s]+))/)
  return match ? (match[1] || match[2] || match[3] || '') : ''
}

/**
 * Find the DSH CLI that belongs to this Desktop install. Never falls back to a
 * random `dsh` on PATH (which may be an older, incompatible CLI).
 */
export function resolveDshCli({ env = process.env, resourcesPath, execPath = process.execPath, exists = fs.existsSync, platform = process.platform } = {}) {
  const override = env.DSH_TAILNET_DSH_CLI
  if (typeof override === 'string' && override.trim() !== '' && exists(override.trim())) return override.trim()
  if (platform !== 'win32') return ''
  const candidates = []
  const resources = typeof resourcesPath === 'string'
    ? resourcesPath
    : (typeof process.resourcesPath === 'string' ? process.resourcesPath : '')
  if (resources) candidates.push(path.join(resources, 'runtime', 'cli', 'bin', 'dsh.cmd'))
  if (typeof execPath === 'string' && execPath) {
    const dir = path.dirname(execPath)
    candidates.push(path.join(dir, 'resources', 'runtime', 'cli', 'bin', 'dsh.cmd'))
    candidates.push(path.join(dir, 'runtime', 'cli', 'bin', 'dsh.cmd'))
  }
  for (const candidate of candidates) {
    try {
      if (exists(candidate)) return candidate
    } catch {}
  }
  return ''
}

function shellQuote(value) {
  const text = String(value)
  if (/^[A-Za-z0-9_./:=+-]+$/.test(text)) return text
  return `"${text.replace(/"/g, '')}"`
}

/**
 * Ensure this machine is reachable through ZeroTier. Safe to call on every
 * plugin activation; existing DSH Web listeners are reused and existing
 * firewall rules skip the prompt. Never throws.
 */
export async function ensureZeroTierWeb(options = {}) {
  const env = options.env !== null && typeof options.env === 'object' ? options.env : process.env
  const platform = typeof options.platform === 'string' ? options.platform : process.platform
  const probe = typeof options.probe === 'function'
    ? options.probe
    : (ip, timing) => probeDshLogin(ip, { timeoutMs: timing && timing.timeoutMs })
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

  const outcome = (started, extra = {}) => {
    const result = { started, ...extra }
    return result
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

    // Already serving (manual start, previous plugin activation, or another
    // process)? Reuse it; never start a duplicate listener on 3080. Exception:
    // an old auto-started bare `web` listener (or one with stale mirrored
    // plugins) is restarted below so Desktop's third-party plugins take effect.
    let servingIp = ''
    for (const ip of ips) {
      let serving = false
      try { serving = (await probe(ip, { timeoutMs: 700 })) === true } catch { serving = false }
      if (serving) { servingIp = ip; break }
    }
    if (cancelled()) {
      appendDiag(env, 'skip: cancelled during listener probe')
      return outcome(false, { reason: 'cancelled' })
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
      try { await ensureAutoLogin({ env, platform, interfaces: options.interfaces, dshHome }) } catch {}
      return outcome(false, { alreadyServing: true, ip })
    }

    if (env.DSH_TAILNET_AUTOSERVE === '0') {
      if (servingIp) return reuse(servingIp)
      appendDiag(env, 'autoserve disabled by DSH_TAILNET_AUTOSERVE=0')
      return outcome(false, { reason: 'autoserve-disabled' })
    }
    const cli = resolveDshCli({
      env,
      platform,
      resourcesPath: options.resourcesPath,
      execPath: options.execPath,
      exists: options.exists,
    })
    if (!cli && !servingIp) {
      appendDiag(env, 'skip: bundled DSH CLI not found')
      return outcome(false, { reason: 'cli-not-found' })
    }

    let mirror = null
    if (cli) {
      try { mirror = prepareDesktopWebProfile(dshHome) } catch (error) {
        appendDiag(env, `desktop plugin mirror failed: ${error && error.message}`)
      }
      if (mirror) appendDiag(env, `desktop plugin mirror ${mirror.changed ? 'updated' : 'ready'}: ${mirror.bundles} bundles`)
    }

    if (servingIp) {
      let restart = false
      if (mirror) {
        let pid = 0
        try { pid = Number(findListener(servingIp, FIREWALL_PORT)) || 0 } catch {}
        let commandLine = ''
        if (pid) { try { commandLine = String(readCommandLine(pid) || '') } catch {} }
        const activeProfile = commandLineProfile(commandLine)
        // child.pid is the cmd.exe wrapper; the listener is its Electron
        // grandchild. Match either PID after recording the listener below.
        const ours = owned !== null && pid > 0 && (owned.pid === pid || owned.listenerPid === pid)
        const mirrorListener = activeProfile === mirror.profile
        // An auto-started mirror listener that this activation does not own is
        // a leftover (previous Desktop crash or older plugin version): restart
        // it now so the replacement child is tracked and stopped on disposal.
        if (activeProfile === 'web' || (mirrorListener && (mirror.changed || !ours))) {
          appendDiag(env, `restarting DSH Web pid=${pid} profile=${activeProfile || 'unknown'} ${mirrorListener && !ours ? 'to take ownership of a previous auto-start' : 'to load Desktop plugins'}`)
          // For our own child, stop the cmd.exe root so /T also covers the
          // listener grandchild; otherwise stop the listener PID we found.
          const targetPid = ours && owned !== null && Number(owned.pid) > 0 ? Number(owned.pid) : pid
          let stopped = false
          try { stopped = stopListener(targetPid) !== false } catch {}
          if (stopped) {
            if (owned !== null && (owned.pid === targetPid || owned.pid === pid || owned.listenerPid === pid)) owned = null
            restart = true
            servingIp = ''
            await new Promise((resolve) => setTimeout(resolve, 700))
            if (cancelled()) {
              appendDiag(env, 'skip: cancelled while restarting DSH Web')
              return outcome(false, { reason: 'cancelled' })
            }
          }
        }
      }
      if (!restart) return reuse(servingIp)
    }

    // We are about to start a fresh listener. Any previously owned child that
    // is still alive (for example one that never became ready) is stale;
    // stop it first so at most one plugin-owned listener can remain.
    if (owned !== null) {
      const stalePid = Number(owned.pid) || 0
      if (stalePid > 0) {
        appendDiag(env, `stopping previous auto-started DSH Web pid=${stalePid} before starting a new one`)
        try { stopListener(stalePid) } catch {}
      }
      owned = null
    }

    const ip = servingIp || ips[0]
    const profile = mirror ? mirror.profile : 'web'
    const args = zeroTierWebArgs(ip, profile)
    const webLog = path.join(os.tmpdir(), AUTOSERVE_WEB_LOG)
    const command = [shellQuote(cli), ...args.map(shellQuote)].join(' ')
    let outFd
    try { outFd = fs.openSync(webLog, 'a') } catch { outFd = 'ignore' }
    appendDiag(env, `starting DSH Web on ${ip}:${FIREWALL_PORT} profile=${profile} with ${cli}`)

    let child
    try {
      child = (typeof options.spawn === 'function' ? options.spawn : spawn)(command, {
        shell: true,
        windowsHide: true,
        stdio: ['ignore', outFd, outFd],
        env: { ...env, DSH_HOME: dshHome },
      })
    } catch (error) {
      appendDiag(env, `spawn failed: ${error && error.message}`)
      return outcome(false, { reason: 'spawn-failed' })
    }
    if (outFd !== 'ignore') {
      try { fs.closeSync(outFd) } catch {}
    }
    const childPid = Number(child && child.pid) || 0
    owned = childPid > 0
      ? { pid: childPid, listenerPid: 0, child: child || null, ip, profile, env, stopListener, readCommandLine }
      : null
    let exited = false
    if (child && typeof child.on === 'function') {
      child.on('error', (error) => {
        appendDiag(env, `child error: ${error && error.message}`)
        if (owned !== null && owned.child === child) owned = null
      })
      child.on('exit', (code, signal) => {
        exited = true
        appendDiag(env, `child exited code=${code} signal=${signal || ''}`)
        if (owned !== null && owned.child === child) {
          owned.exited = true
          // The cmd.exe wrapper is gone; keep ownership only when the actual
          // listener PID is known so disposal can still stop it if it lives.
          if (!(Number(owned.listenerPid) > 0)) owned = null
        }
      })
    }
    if (child && typeof child.unref === 'function') child.unref()

    // Wait for the new DSH Web to answer its login page, then run the
    // firewall onboarding (no-op if our rule already exists).
    const attempts = Number.isFinite(options.attempts) && options.attempts > 0 ? options.attempts : 24
    const intervalMs = Number.isFinite(options.intervalMs) && options.intervalMs >= 0 ? options.intervalMs : 700
    let ready = false
    for (let i = 0; i < attempts; i += 1) {
      if (exited || cancelled()) break
      try { if ((await probe(ip, { timeoutMs: 900 })) === true) { ready = true; break } } catch {}
      if (i < attempts - 1) await new Promise((resolve) => setTimeout(resolve, intervalMs))
    }
    if (cancelled()) {
      appendDiag(env, 'cancelled before DSH Web became ready')
      return outcome(true, { ready: false, ip })
    }
    if (!ready) {
      appendDiag(env, 'DSH Web did not become ready in time')
      return outcome(true, { ready: false, ip })
    }
    appendDiag(env, `DSH Web is ready on ${ip}:${FIREWALL_PORT}`)
    // Record the actual listening process too: child.pid is only the cmd.exe
    // wrapper, while the listener is its Electron grandchild.
    try {
      const listenerPid = Number(findListener(ip, FIREWALL_PORT)) || 0
      if (owned !== null && owned.child === child && listenerPid > 0) owned.listenerPid = listenerPid
    } catch {}
    if (promptAllowed) {
      try { await prompt({ env, platform }) } catch {}
    }
    if (cancelled()) {
      appendDiag(env, 'cancelled after firewall onboarding')
      return outcome(true, { ready: true, ip })
    }
    try { await ensureAutoLogin({ env, platform, interfaces: options.interfaces, dshHome }) } catch {}
    return outcome(true, { ready: true, ip })
  } catch (error) {
    appendDiag(env, `error: ${error && error.message}`)
    return outcome(false, { reason: 'error' })
  }
}

/**
 * Plugin unload cleanup: stop the token endpoint and the DSH Web child this
 * plugin started. DSH awaits its plugin disposers during shutdown, so by the
 * time Desktop hands off to the updater the install directory is no longer in
 * use by the auto-started host. Disposal only stops the child this activation
 * started; a reused manual listener is not tracked here and is left running.
 */
export function disposeAutoServe() {
  const listener = owned
  owned = null
  try { stopAutoLoginServer() } catch {}
  if (listener === null || listener === undefined) return
  const rootPid = Number(listener.pid)
  const listenerPid = Number(listener.listenerPid)
  let stopped = false
  if (Number.isInteger(rootPid) && rootPid > 0) {
    appendDiag(listener.env, `stopping auto-started DSH Web pid=${rootPid} profile=${listener.profile} for plugin disposal`)
    try { stopped = listener.stopListener(rootPid) !== false } catch {}
    if (!stopped) appendDiag(listener.env, `could not stop auto-started DSH Web pid=${rootPid}`)
  }
  // The wrapper may already have exited (or its kill may have failed) while
  // the listener still runs. Stop that PID too, after checking it still
  // belongs to our mirrored profile so a reused PID is never killed.
  if (Number.isInteger(listenerPid) && listenerPid > 0 && listenerPid !== rootPid && (listener.exited === true || !stopped)) {
    let line = ''
    try { line = String(listener.readCommandLine(listenerPid) || '') } catch {}
    if (line === '' || commandLineProfile(line) === listener.profile) {
      appendDiag(listener.env, `stopping auto-started DSH Web listener pid=${listenerPid} profile=${listener.profile} for plugin disposal`)
      try { listener.stopListener(listenerPid) } catch {}
    } else {
      appendDiag(listener.env, `not stopping pid=${listenerPid}: listener no longer belongs to ${listener.profile}`)
    }
  }
}
