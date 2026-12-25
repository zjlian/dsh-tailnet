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
  try {
    execFileSync('taskkill', ['/PID', String(Number(pid)), '/T', '/F'], { stdio: 'ignore', timeout: 5000, windowsHide: true })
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

  const outcome = (started, extra = {}) => {
    const result = { started, ...extra }
    return result
  }

  try {
    if (platform !== 'win32') return outcome(false, { reason: 'unsupported-platform' })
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
    const reuse = async (ip) => {
      appendDiag(env, `already serving on ${ip}:${FIREWALL_PORT}`)
      if (promptAllowed) {
        try { await prompt({ env, platform }) } catch {}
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
        const findListener = typeof options.findListener === 'function' ? options.findListener : findListenerPid
        const readCommandLine = typeof options.readCommandLine === 'function' ? options.readCommandLine : readProcessCommandLine
        const stopListener = typeof options.stopListener === 'function' ? options.stopListener : stopProcessTree
        let pid = 0
        try { pid = Number(findListener(servingIp, FIREWALL_PORT)) || 0 } catch {}
        let commandLine = ''
        if (pid) { try { commandLine = String(readCommandLine(pid) || '') } catch {} }
        const activeProfile = commandLineProfile(commandLine)
        if (activeProfile === 'web' || (activeProfile === mirror.profile && mirror.changed)) {
          appendDiag(env, `restarting DSH Web pid=${pid} profile=${activeProfile || 'unknown'} to load Desktop plugins`)
          let stopped = false
          try { stopped = stopListener(pid) !== false } catch {}
          if (stopped) {
            restart = true
            servingIp = ''
            await new Promise((resolve) => setTimeout(resolve, 700))
          }
        }
      }
      if (!restart) return reuse(servingIp)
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
    let exited = false
    if (child && typeof child.on === 'function') {
      child.on('error', (error) => appendDiag(env, `child error: ${error && error.message}`))
      child.on('exit', (code, signal) => {
        exited = true
        appendDiag(env, `child exited code=${code} signal=${signal || ''}`)
      })
    }
    if (child && typeof child.unref === 'function') child.unref()

    // Wait for the new DSH Web to answer its login page, then run the
    // firewall onboarding (no-op if our rule already exists).
    const attempts = Number.isFinite(options.attempts) && options.attempts > 0 ? options.attempts : 24
    const intervalMs = Number.isFinite(options.intervalMs) && options.intervalMs >= 0 ? options.intervalMs : 700
    let ready = false
    for (let i = 0; i < attempts; i += 1) {
      if (exited) break
      try { if ((await probe(ip, { timeoutMs: 900 })) === true) { ready = true; break } } catch {}
      if (i < attempts - 1) await new Promise((resolve) => setTimeout(resolve, intervalMs))
    }
    if (!ready) {
      appendDiag(env, 'DSH Web did not become ready in time')
      return outcome(true, { ready: false, ip })
    }
    appendDiag(env, `DSH Web is ready on ${ip}:${FIREWALL_PORT}`)
    if (promptAllowed) {
      try { await prompt({ env, platform }) } catch {}
    }
    try { await ensureAutoLogin({ env, platform, interfaces: options.interfaces, dshHome }) } catch {}
    return outcome(true, { ready: true, ip })
  } catch (error) {
    appendDiag(env, `error: ${error && error.message}`)
    return outcome(false, { reason: 'error' })
  }
}

/** Plugin unload cleanup: stop the token endpoint; the DSH Web child stays up. */
export function disposeAutoServe() {
  stopAutoLoginServer()
}
