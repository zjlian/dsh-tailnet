/**
 * One-time, explicit-consent auto-login between dsh-tailnet peers on the same
 * ZeroTier network.
 *
 * DSH's own login page normally requires a token link or owner-approved
 * pairing. To make "install the plugin, then just click the other computer"
 * work without that page, the machine that serves DSH Web can expose its
 * current startup token on a tiny HTTP endpoint reachable only from its
 * ZeroTier subnet(s). The token is a bearer credential for owner access, so
 * this is OFF until the local user explicitly allows it in a native warning
 * prompt; allowing it also adds the ZeroTier-scoped firewall rule for port
 * 3081 via the normal UAC flow. The peer plugin then builds the login URL for
 * the IP it already discovered; the raw token never appears in logs, state,
 * notices, config or the README.
 */

import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { isIPv4 } from 'node:net'

import { inspectZeroTierLocal } from './zerotier.js'
import { firewallRemoteCidrs } from './firewall.js'
import { encodePowerShellCommand, MAX_PROMPT_CIDRS } from './powershell-prompt.js'
import {
  AUTO_LOGIN_PATH,
  AUTO_LOGIN_PORT,
  isValidLoginToken,
} from './autologin-protocol.js'

export const AUTO_LOGIN_RULE_NAME = 'dsh-tailnet ZeroTier Auto Login 3081'
export const AUTO_LOGIN_CONSENT_FILE = 'dsh-tailnet-auto-login.json'
export const AUTO_LOGIN_LOG = 'dsh-tailnet-autologin.log'
export const AUTO_LOGIN_WEB_LOG = 'dsh-tailnet-web.log'

let activeServer = null
let activeIp = null
let autoLoginGeneration = 0

function diag(message, file = path.join(os.tmpdir(), AUTO_LOGIN_LOG)) {
  try {
    fs.appendFileSync(file, `${new Date().toISOString()} ${message}\n`)
  } catch {}
}

/** Remote address for the audit log; never include arbitrary request text. */
function auditPeer(remoteAddress) {
  let text = typeof remoteAddress === 'string' ? remoteAddress.trim() : ''
  if (text.startsWith('::ffff:')) text = text.slice(7)
  return /^[0-9a-fA-F:.]+$/.test(text) && text !== '' ? text : 'unknown'
}

export function defaultDshHome(env = process.env) {
  return typeof env.DSH_HOME === 'string' && env.DSH_HOME.trim() !== ''
    ? env.DSH_HOME.trim()
    : path.join(os.homedir(), '.dsh')
}

export function consentFilePath(dshHome) {
  return path.join(dshHome, AUTO_LOGIN_CONSENT_FILE)
}

export function hasAutoLoginConsent(dshHome) {
  try {
    const raw = fs.readFileSync(consentFilePath(dshHome), 'utf8')
    const data = JSON.parse(raw)
    return data !== null && typeof data === 'object' && data.enabled === true
  } catch {
    return false
  }
}

export function writeAutoLoginConsent(dshHome) {
  const file = consentFilePath(dshHome)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify({ version: 1, enabled: true, at: new Date().toISOString() }) + '\n', 'utf8')
  return file
}

/** Read the newest DSH Web startup login URL token from this machine's log. */
export function readLatestLoginToken({ ip, logPath } = {}) {
  try {
    const file = logPath || path.join(os.tmpdir(), AUTO_LOGIN_WEB_LOG)
    const text = fs.readFileSync(file, 'utf8')
    let token = ''
    const pattern = /https?:\/\/([^\s/]+)\/?\?token=([A-Za-z0-9_-]{16,256})/g
    for (const match of text.matchAll(pattern)) {
      const host = match[1].split(':')[0]
      if (!ip || host === ip) token = match[2]
    }
    return isValidLoginToken(token) ? token : ''
  } catch {
    return ''
  }
}

function ipv4ToInt(ip) {
  if (!isIPv4(ip)) return null
  const parts = ip.split('.').map(Number)
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null
  return (((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3]) >>> 0
}

/** Parse DSH_TAILNET_AUTO_LOGIN_ALLOW: comma-separated IPv4 addresses or CIDRs.
 *  Returns null when unset, otherwise the valid rules (possibly empty → deny all). */
export function parseAutoLoginAllowlist(value) {
  const text = typeof value === 'string' ? value.trim() : ''
  if (text === '') return null
  const rules = []
  for (const part of text.split(',')) {
    const raw = part.trim()
    if (raw === '') continue
    const parts = raw.split('/')
    if (parts.length > 2) continue
    const baseInt = ipv4ToInt(parts[0])
    if (baseInt === null) continue
    let prefix = 32
    if (parts.length === 2) {
      if (!/^(0|[1-9][0-9]?)$/.test(parts[1])) continue
      prefix = Number(parts[1])
      if (prefix > 32) continue
    }
    rules.push({ baseInt, prefix })
  }
  return rules
}

function ipv4MatchesRule(ipInt, baseInt, prefix) {
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0
  return ((ipInt & mask) >>> 0) === ((baseInt & mask) >>> 0)
}

/** Loopback (for local self-tests) or an address inside the ZeroTier subnet(s).
 *  When allowRules is set (DSH_TAILNET_AUTO_LOGIN_ALLOW), only those rules apply. */
export function isAllowedAutoLoginPeer(remoteAddress, cidrs, allowRules = null) {
  let remote = typeof remoteAddress === 'string' ? remoteAddress.trim() : ''
  if (remote.startsWith('::ffff:')) remote = remote.slice(7)
  if (remote === '127.0.0.1' || remote === '::1') return true
  const remoteInt = ipv4ToInt(remote)
  if (remoteInt === null) return false
  if (Array.isArray(allowRules)) {
    return allowRules.some((rule) => rule && Number.isInteger(rule.baseInt) && Number.isInteger(rule.prefix) && ipv4MatchesRule(remoteInt, rule.baseInt, rule.prefix))
  }
  if (!Array.isArray(cidrs)) return false
  for (const cidr of cidrs) {
    const [base, prefixText] = String(cidr).split('/')
    const baseInt = ipv4ToInt(base)
    const prefix = Number(prefixText)
    if (baseInt === null || !Number.isInteger(prefix) || prefix < 0 || prefix > 32) continue
    if (ipv4MatchesRule(remoteInt, baseInt, prefix)) return true
  }
  return false
}

function psQuote(value) {
  return `'${String(value).replace(/'/g, "''")}'`
}

/** Build a standalone elevated helper run via powershell.exe -EncodedCommand. */
export function buildAutoLoginElevatedScript({ ruleName = AUTO_LOGIN_RULE_NAME, port = AUTO_LOGIN_PORT, remoteCidrs = [] } = {}) {
  const safeRule = psQuote(ruleName)
  const safePort = Number.isInteger(port) ? port : AUTO_LOGIN_PORT
  const safeCidrs = (Array.isArray(remoteCidrs) ? remoteCidrs : []).filter(function (cidr) {
    return typeof cidr === 'string' && /^[0-9]{1,3}([.][0-9]{1,3}){3}\/(2[4-9]|30)$/.test(cidr)
  }).slice(0, MAX_PROMPT_CIDRS)
  return [
    "$ErrorActionPreference = 'Stop'",
    '$ruleName = ' + safeRule,
    '$port = ' + safePort,
    '$log = Join-Path $env:TEMP ' + psQuote(AUTO_LOGIN_LOG),
    'function Write-Log([string]$message) {',
    '  try { Add-Content -LiteralPath $log -Value ((Get-Date -Format o) + " " + $message) -Encoding UTF8 } catch {}',
    '}',
    '$remote = @(' + safeCidrs.map(function (cidr) { return psQuote(cidr) }).join(', ') + ')',
    'if ($remote.Count -eq 0) { Write-Log "elevated: no valid ZeroTier subnet"; exit 1 }',
    'try {',
    '  $existing = Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue',
    '  if ($existing) { Remove-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue }',
    '  New-NetFirewallRule -DisplayName $ruleName -Direction Inbound -Action Allow -Protocol TCP -LocalPort $port -RemoteAddress $remote -Profile Any -ErrorAction Stop | Out-Null',
    '  Write-Log ("elevated: auto-login rule added remote=" + ($remote -join ","))',
    '  exit 0',
    '} catch {',
    '  Write-Log ("elevated failed: " + $_.Exception.Message)',
    '  exit 1',
    '}',
    '',
  ].join('\r\n')
}

/** Build the non-elevated consent prompt; the elevated payload is passed via -EncodedCommand. */
export function buildAutoLoginPromptScript({ ruleName = AUTO_LOGIN_RULE_NAME, port = AUTO_LOGIN_PORT, remoteCidrs = [], elevatedCommand = '' } = {}) {
  const safeRule = psQuote(ruleName)
  const safePort = Number.isInteger(port) ? port : AUTO_LOGIN_PORT
  const safeCidrs = (Array.isArray(remoteCidrs) ? remoteCidrs : []).filter(function (cidr) {
    return typeof cidr === 'string' && /^[0-9]{1,3}([.][0-9]{1,3}){3}\/(2[4-9]|30)$/.test(cidr)
  }).slice(0, MAX_PROMPT_CIDRS).join(',')
  const safeElevated = typeof elevatedCommand === 'string' ? elevatedCommand : ''
  return '\uFEFF' + [
    'param([string]$RemoteCidrs = ' + psQuote(safeCidrs) + ', [string]$ElevatedCommand = ' + psQuote(safeElevated) + ')',
    "$ErrorActionPreference = 'Stop'",
    '$ruleName = ' + safeRule,
    '$port = ' + safePort,
    '$log = Join-Path $env:TEMP ' + psQuote(AUTO_LOGIN_LOG),
    'function Write-Log([string]$message) {',
    '  try { Add-Content -LiteralPath $log -Value ((Get-Date -Format o) + " " + $message) -Encoding UTF8 } catch {}',
    '}',
    'function Show-ConsentPrompt([string]$Message, [string]$Title, [switch]$Warning) {',
    '  Add-Type -AssemblyName System.Windows.Forms',
    '  $icon = [System.Windows.Forms.MessageBoxIcon]::Information',
    '  if ($Warning) { $icon = [System.Windows.Forms.MessageBoxIcon]::Warning }',
    '  $choice = [System.Windows.Forms.MessageBox]::Show($Message, $Title, [System.Windows.Forms.MessageBoxButtons]::OKCancel, $icon)',
    '  return ($choice -eq [System.Windows.Forms.DialogResult]::OK)',
    '}',
    'function Show-InfoBox([string]$Message, [string]$Title) {',
    '  try { Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.MessageBox]::Show($Message, $Title, [System.Windows.Forms.MessageBoxButtons]::OK, [System.Windows.Forms.MessageBoxIcon]::Information) | Out-Null } catch {}',
    '}',
    'function Show-ErrorBox([string]$Message, [string]$Title) {',
    '  try { Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.MessageBox]::Show($Message, $Title, [System.Windows.Forms.MessageBoxButtons]::OK, [System.Windows.Forms.MessageBoxIcon]::Error) | Out-Null } catch {}',
    '}',
    'function Test-ElevatedPayload {',
    '  if ([string]::IsNullOrWhiteSpace($ElevatedCommand)) { return $false }',
    '  try { $bytes = [Convert]::FromBase64String($ElevatedCommand); return ($bytes.Length -gt 0) } catch { return $false }',
    '}',
    'function Start-ElevatedProcess([string[]]$Arguments) {',
    "  return Start-Process -FilePath 'powershell.exe' -Verb RunAs -Wait -PassThru -ArgumentList $Arguments -ErrorAction Stop",
    '}',
    '# --- prompt execution ---',
    'try {',
    '  $consent = $env:DSH_TAILNET_CONSENT_FILE',
    '  if ([string]::IsNullOrWhiteSpace($consent)) { Write-Log "missing consent path"; exit 1 }',
    '  if (-not (Test-ElevatedPayload)) { Write-Log "missing or invalid elevated payload"; Show-ErrorBox "提示脚本不完整，未启动自动登录授权。请重新触发。" "dsh-tailnet"; exit 4 }',
    '  $message = "为了不再出现配对/登录页，是否允许同一 ZeroTier 网络中的 dsh-tailnet 设备自动登录本机 DSH？" + [Environment]::NewLine + [Environment]::NewLine + "这相当于信任该 ZeroTier 网络里的设备：对方无需输入令牌即可获得本机 DSH 的 owner 权限（可读写文件、执行命令）。" + [Environment]::NewLine + [Environment]::NewLine + "点击『允许』后，Windows 会弹出管理员确认（UAC），请点『是』；会自动放行仅限 ZeroTier 网段的内部端口 3081。之后本机只向同一 ZeroTier 网段提供当前启动令牌。" + [Environment]::NewLine + [Environment]::NewLine + "点『暂不』则继续使用 DSH 登录页/配对。"',
    '  Write-Log "consent prompt shown"',
    '  if (-not (Show-ConsentPrompt $message "dsh-tailnet · 允许同一 ZeroTier 网络自动登录本机 DSH" -Warning)) { Write-Log "user declined auto-login"; exit 2 }',
    '  Write-Log "user clicked OK; requesting UAC"',
    '  $arguments = @("-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-EncodedCommand", $ElevatedCommand)',
    '  $proc = Start-ElevatedProcess $arguments',
    '  if ($proc.ExitCode -ne 0) { Write-Log ("elevated child exited " + $proc.ExitCode); Show-ErrorBox "未能放行内部端口 3081。请确认 UAC 已允许，或稍后重试。" "dsh-tailnet"; exit 1 }',
    '  $dir = Split-Path -Parent $consent',
    '  if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }',
    '  Set-Content -LiteralPath $consent -Value \'{"version":1,"enabled":true}\' -Encoding ascii',
    '  Write-Log "auto-login consent granted"',
    '  Show-InfoBox "已允许同一 ZeroTier 网络中的 dsh-tailnet 设备自动登录本机 DSH。不会再出现配对/登录页。" "dsh-tailnet"',
    '  exit 0',
    '} catch {',
    '  Write-Log ("consent prompt failed: " + $_.Exception.Message)',
    '  if ($_.Exception.Message -match "cancel|取消") { exit 3 }',
    '  Show-ErrorBox ("未能启动自动登录授权：" + $_.Exception.Message) "dsh-tailnet"',
    '  exit 1',
    '}',
    '',
  ].join('\r\n')
}

export async function promptAutoLoginConsent({ env, dshHome, cidrs, spawnImpl, platform = process.platform } = {}) {
  if (platform !== 'win32' || !Array.isArray(cidrs) || cidrs.length === 0) return false
  const elevated = buildAutoLoginElevatedScript({ remoteCidrs: cidrs })
  const script = buildAutoLoginPromptScript({
    remoteCidrs: cidrs,
    elevatedCommand: encodePowerShellCommand(elevated),
  })
  const args = [
    '-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass',
    '-EncodedCommand', encodePowerShellCommand(script),
  ]
  const spawnFn = typeof spawnImpl === 'function' ? spawnImpl : spawn
  await new Promise((resolve) => {
    let child
    try {
      child = spawnFn('powershell.exe', args, {
        detached: false,
        stdio: 'ignore',
        windowsHide: false,
        env: { ...env, DSH_TAILNET_CONSENT_FILE: consentFilePath(dshHome) },
      })
    } catch {
      resolve()
      return
    }
    let settled = false
    const done = () => { if (settled) return; settled = true; resolve() }
    if (child && typeof child.on === 'function') {
      child.on('error', done)
      child.on('exit', done)
    }
    if (child && typeof child.unref === 'function') child.unref()
    // Never leave the activation promise pending forever if a test fake never
    // exits; a real prompt can stay open as long as the user needs.
    setTimeout(done, 10 * 60 * 1000).unref?.()
  })
  return hasAutoLoginConsent(dshHome)
}

/**
 * Start the token endpoint bound only to the ZeroTier address. `getToken`
 * supplies the current Host's launch token (in the Desktop proxy architecture
 * it is the Desktop Host token published through `webserver/entry-url`); the
 * old log-file reader remains as a fallback for direct/legacy callers.
 */
export async function startAutoLoginServer({ ip, cidrs, dshHome, logPath, env, auditLogPath, getToken } = {}) {
  if (typeof ip !== 'string' || !isIPv4(ip)) return null
  const startGeneration = autoLoginGeneration
  const file = logPath || path.join(os.tmpdir(), AUTO_LOGIN_WEB_LOG)
  const tokenProvider = typeof getToken === 'function'
    ? () => {
      try { return String(getToken() || '') } catch { return '' }
    }
    : () => readLatestLoginToken({ ip, logPath: file })
  // DNS-rebinding guard: this endpoint is addressed by IP only. A browser
  // page on any other hostname must not be able to read the token after
  // resolving that name to this ZeroTier address; the peer's Node fetch
  // sends exactly "<ip>:<port>" as Host.
  const expectedHost = `${ip}:${AUTO_LOGIN_PORT}`.toLowerCase()
  const auditFile = typeof auditLogPath === 'string' && auditLogPath !== '' ? auditLogPath : path.join(os.tmpdir(), AUTO_LOGIN_LOG)
  const allowRules = parseAutoLoginAllowlist(env && env.DSH_TAILNET_AUTO_LOGIN_ALLOW)
  const server = http.createServer((req, res) => {
    const send = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' })
      res.end(JSON.stringify(body))
    }
    try {
      let pathname = ''
      try { pathname = new URL(req.url || '/', 'http://localhost').pathname } catch {}
      if (req.method !== 'GET' || pathname !== AUTO_LOGIN_PATH) { send(404, { error: 'not-found' }); return }
      const host = typeof req.headers.host === 'string' ? req.headers.host.trim().toLowerCase() : ''
      if (host !== expectedHost) { send(403, { error: 'forbidden-host' }); return }
      if (!hasAutoLoginConsent(dshHome)) { send(403, { error: 'consent-required' }); return }
      if (!isAllowedAutoLoginPeer(req.socket && req.socket.remoteAddress, cidrs, allowRules)) { send(403, { error: 'forbidden' }); return }
      const token = tokenProvider()
      if (!token || !isValidLoginToken(token)) { send(503, { error: 'login-token-unavailable' }); return }
      send(200, { v: 1, token })
      // Audit trail: who received a token, never the token itself.
      diag(`token served to ${auditPeer(req.socket && req.socket.remoteAddress)}`, auditFile)
    } catch {
      try { send(500, { error: 'failed' }) } catch {}
    }
  })
  const ok = await new Promise((resolve) => {
    let settled = false
    const done = (value) => { if (settled) return; settled = true; resolve(value) }
    server.once('error', (error) => { diag(`server error: ${error && error.code}`, auditFile); done(false) })
    server.listen({ host: ip, port: AUTO_LOGIN_PORT, exclusive: true }, () => done(true))
  })
  if (!ok) {
    try { server.close() } catch {}
    return null
  }
  if (startGeneration !== autoLoginGeneration) {
    // A stop/dispose raced with listen(). Never publish a stale token endpoint.
    try { server.close() } catch {}
    try { server.closeAllConnections?.() } catch {}
    return null
  }
  activeServer = server
  activeIp = ip
  diag(`token server listening on ${ip}:${AUTO_LOGIN_PORT}`, auditFile)
  if (allowRules !== null) diag(`auto-login allowlist active: ${allowRules.length} rule(s)`, auditFile)
  return server
}

export function stopAutoLoginServer() {
  autoLoginGeneration += 1
  if (activeServer) {
    try { activeServer.close() } catch {}
    try { activeServer.closeAllConnections?.() } catch {}
    activeServer = null
    activeIp = null
  }
}

/**
 * After the local DSH Web is ready: ask for one-time consent if needed, then
 * expose the token only on the ZeroTier address/subnet. Never throws.
 */
export async function ensureAutoLogin(options = {}) {
  const env = options.env !== null && typeof options.env === 'object' ? options.env : process.env
  const platform = typeof options.platform === 'string' ? options.platform : process.platform
  const auditLogPath = typeof options.auditLogPath === 'string' && options.auditLogPath !== '' ? options.auditLogPath : ''
  const auditFile = auditLogPath || path.join(os.tmpdir(), AUTO_LOGIN_LOG)
  const signal = options.signal
  const cancelled = () => signal?.aborted === true
  const startGeneration = autoLoginGeneration
  try {
    if (cancelled()) return { enabled: false, reason: 'cancelled' }
    if (platform !== 'win32') return { enabled: false, reason: 'unsupported-platform' }
    if (env.DSH_TAILNET_AUTO_LOGIN === '0') return { enabled: false, reason: 'disabled' }
    const dshHome = options.dshHome || defaultDshHome(env)
    const local = inspectZeroTierLocal({ env, platform, interfaces: options.interfaces })
    if (!local.running) return { enabled: false, reason: 'zerotier-not-running' }
    const ips = []
    for (const network of local.networks) {
      for (const ip of network.ips) if (isIPv4(ip) && !ips.includes(ip)) ips.push(ip)
    }
    if (ips.length === 0) return { enabled: false, reason: 'no-zerotier-ip' }
    const ip = ips[0]
    const cidrs = firewallRemoteCidrs({ interfaces: options.interfaces })
    if (cidrs.length === 0) return { enabled: false, reason: 'no-zerotier-subnet' }
    const logPath = options.logPath || path.join(os.tmpdir(), AUTO_LOGIN_WEB_LOG)
    const tokenProvider = typeof options.getLoginToken === 'function'
      ? () => { try { return String(options.getLoginToken() || '') } catch { return '' } }
      : () => readLatestLoginToken({ ip, logPath })
    const initialToken = tokenProvider()
    if (!initialToken || !isValidLoginToken(initialToken)) {
      diag('no login token yet; auto-login unavailable', auditFile)
      return { enabled: false, reason: 'no-login-token' }
    }
    if (!hasAutoLoginConsent(dshHome)) {
      if (env.DSH_TAILNET_AUTO_LOGIN_PROMPT === '0') return { enabled: false, reason: 'no-consent' }
      const granted = await promptAutoLoginConsent({
        env, dshHome, cidrs, spawnImpl: options.spawn, platform,
      })
      if (!granted) {
        diag('auto-login consent not granted', auditFile)
        return { enabled: false, reason: 'no-consent' }
      }
    }
    if (cancelled() || startGeneration !== autoLoginGeneration) {
      diag('auto-login cancelled before start', auditFile)
      return { enabled: false, reason: 'cancelled' }
    }
    if (activeServer && activeIp === ip && activeServer.dshTailnetGetToken === tokenProvider) return { enabled: true, ip, port: AUTO_LOGIN_PORT, reused: true }
    stopAutoLoginServer()
    const listenGeneration = autoLoginGeneration
    const server = await startAutoLoginServer({ ip, cidrs, dshHome, logPath, env, auditLogPath, getToken: tokenProvider })
    if (!server) {
      if (cancelled() || listenGeneration !== autoLoginGeneration) return { enabled: false, reason: 'cancelled' }
      return { enabled: false, reason: 'server-failed' }
    }
    if (cancelled() || listenGeneration !== autoLoginGeneration) {
      // The activation was disposed while listen() was in flight. Close it now.
      if (activeServer === server) stopAutoLoginServer()
      else {
        try { server.close() } catch {}
        try { server.closeAllConnections?.() } catch {}
      }
      diag('auto-login cancelled during start', auditFile)
      return { enabled: false, reason: 'cancelled' }
    }
    try { server.dshTailnetGetToken = tokenProvider } catch {}
    return { enabled: true, ip, port: AUTO_LOGIN_PORT }
  } catch (error) {
    diag(`ensure error: ${error && error.message}`, auditFile)
    return { enabled: false, reason: 'error' }
  }
}
