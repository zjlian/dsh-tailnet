/**
 * Windows firewall onboarding for ZeroTier remote access.
 *
 * The plugin never needs administrator rights for its normal UI/discovery
 * work. Only when this computer is already serving DSH Web on port 3080 over
 * a ZeroTier address and the inbound rule is missing does it offer a native
 * prompt; clicking OK leads to a normal Windows UAC confirmation, and the
 * elevated child adds one narrowly-scoped rule (TCP 3080 from this machine's
 * ZeroTier subnet(s)). No arbitrary shell input is accepted.
 *
 * Everything here is best effort and must never break plugin activation.
 */

import net from 'node:net'
import os from 'node:os'
import { spawn } from 'node:child_process'
import { isIPv4 } from 'node:net'

import { inspectZeroTierLocal, isZeroTierInterfaceName } from './zerotier.js'
import { encodePowerShellCommand, MAX_PROMPT_CIDRS } from './powershell-prompt.js'
import { intToIpv4, ipv4ToInt, netmaskToPrefix } from './ipv4.js'

export const FIREWALL_RULE_NAME = 'dsh-tailnet ZeroTier DSH Web 3080'
export const FIREWALL_PORT = 3080
export const FIREWALL_LOG_FILE = 'dsh-tailnet-firewall.log'

/**
 * Compute the ZeroTier subnet CIDR(s) that may reach port 3080. Mirrors the
 * discovery scope: /24–/30 as-is, broader/odd masks fall back to the /24
 * containing the local address. Returns [] when no ZeroTier IPv4 exists.
 */
export function firewallRemoteCidrs({ interfaces } = {}) {
  let raw
  try {
    raw = typeof interfaces === 'function'
      ? interfaces()
      : interfaces !== undefined && interfaces !== null
        ? interfaces
        : os.networkInterfaces()
  } catch {
    return []
  }
  if (raw === null || typeof raw !== 'object') return []
  const cidrs = new Set()
  for (const [rawName, list] of Object.entries(raw)) {
    const name = typeof rawName === 'string' ? rawName : String(rawName)
    if (!isZeroTierInterfaceName(name) || !Array.isArray(list)) continue
    for (const entry of list) {
      if (entry === null || typeof entry !== 'object') continue
      const family = entry.family
      const ipv4Family = family === 4 || (typeof family === 'string' && family.toLowerCase() === 'ipv4')
      if (!ipv4Family && family !== undefined && family !== null) continue
      const address = typeof entry.address === 'string' ? entry.address.trim() : ''
      const addressInt = ipv4ToInt(address)
      if (addressInt === null) continue
      const prefix = netmaskToPrefix(typeof entry.netmask === 'string' ? entry.netmask.trim() : '')
      const effectivePrefix = prefix >= 24 && prefix <= 30 ? prefix : 24
      const mask = (0xffffffff << (32 - effectivePrefix)) >>> 0
      const base = (addressInt & mask) >>> 0
      cidrs.add(`${intToIpv4(base)}/${effectivePrefix}`)
    }
  }
  return [...cidrs].sort()
}

function psQuote(value) {
  return `'${String(value).replace(/'/g, "''")}'`
}

/** Build a standalone elevated helper run via powershell.exe -EncodedCommand. */
export function buildFirewallElevatedScript({ ruleName = FIREWALL_RULE_NAME, port = FIREWALL_PORT, remoteCidrs = [] } = {}) {
  const safeRule = psQuote(ruleName)
  const safePort = Number.isInteger(port) && port > 0 && port < 65536 ? port : FIREWALL_PORT
  const safeCidrs = (Array.isArray(remoteCidrs) ? remoteCidrs : []).filter(function (cidr) {
    return typeof cidr === 'string' && /^[0-9]{1,3}([.][0-9]{1,3}){3}\/(2[4-9]|30)$/.test(cidr)
  }).slice(0, MAX_PROMPT_CIDRS)
  return [
    "$ErrorActionPreference = 'Stop'",
    '$ruleName = ' + safeRule,
    '$port = ' + safePort,
    '$log = Join-Path $env:TEMP ' + psQuote(FIREWALL_LOG_FILE),
    'function Write-Log([string]$message) {',
    '  try { Add-Content -LiteralPath $log -Value ((Get-Date -Format o) + " " + $message) -Encoding UTF8 } catch {}',
    '}',
    '$remote = @(' + safeCidrs.map(function (cidr) { return psQuote(cidr) }).join(', ') + ')',
    'if ($remote.Count -eq 0) { Write-Log "elevated: no valid ZeroTier subnet"; exit 1 }',
    'try {',
    '  $existing = Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue',
    '  if ($existing) { Remove-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue }',
    '  New-NetFirewallRule -DisplayName $ruleName -Direction Inbound -Action Allow -Protocol TCP -LocalPort $port -RemoteAddress $remote -Profile Any -ErrorAction Stop | Out-Null',
    '  Write-Log ("elevated: rule added remote=" + ($remote -join ","))',
    '  exit 0',
    '} catch {',
    '  Write-Log ("elevated failed: " + $_.Exception.Message)',
    '  exit 1',
    '}',
    '',
  ].join('\r\n')
}

/** Build the non-elevated PowerShell prompt; the elevated payload is passed via -EncodedCommand. */
export function buildFirewallPromptScript({ ruleName = FIREWALL_RULE_NAME, port = FIREWALL_PORT, remoteCidrs = [], elevatedCommand = '' } = {}) {
  const safeRule = psQuote(ruleName)
  const safePort = Number.isInteger(port) && port > 0 && port < 65536 ? port : FIREWALL_PORT
  const safeCidrs = (Array.isArray(remoteCidrs) ? remoteCidrs : []).filter(function (cidr) {
    return typeof cidr === 'string' && /^[0-9]{1,3}([.][0-9]{1,3}){3}\/(2[4-9]|30)$/.test(cidr)
  }).slice(0, MAX_PROMPT_CIDRS).join(',')
  const safeElevated = typeof elevatedCommand === 'string' ? elevatedCommand : ''
  // UTF-8 BOM is required for -File probes; encodePowerShellCommand strips it
  // for the production -EncodedCommand launch.
  return '\uFEFF' + [
    'param([string]$RemoteCidrs = ' + psQuote(safeCidrs) + ', [string]$ElevatedCommand = ' + psQuote(safeElevated) + ')',
    "$ErrorActionPreference = 'Stop'",
    '$ruleName = ' + safeRule,
    '$port = ' + safePort,
    '$log = Join-Path $env:TEMP ' + psQuote(FIREWALL_LOG_FILE),
    'function Write-Log([string]$message) {',
    '  try { Add-Content -LiteralPath $log -Value ((Get-Date -Format o) + " " + $message) -Encoding UTF8 } catch {}',
    '}',
    'function Convert-MaskToPrefix([string]$mask) {',
    '  $bits = 0',
    '  $zeroSeen = $false',
    '  foreach ($byte in [System.Net.IPAddress]::Parse($mask).GetAddressBytes()) {',
    '    for ($bit = 7; $bit -ge 0; $bit--) {',
    '      if ((($byte -shr $bit) -band 1) -eq 1) {',
    '        if ($zeroSeen) { return -1 }',
    '        $bits += 1',
    '      } else {',
    '        $zeroSeen = $true',
    '      }',
    '    }',
    '  }',
    '  return $bits',
    '}',
    'function ConvertTo-FirewallCidr([string]$value) {',
    '  $text = ([string]$value).Trim().ToLowerInvariant()',
    '  if ($text -eq "") { return "" }',
    '  $parts = $text.Split("/")',
    '  if ($parts.Count -ne 2) { return $text }',
    '  $ip = $parts[0].Trim()',
    '  $mask = $parts[1].Trim()',
    '  if ($mask -match "^[0-9]{1,3}([.][0-9]{1,3}){3}$") {',
    '    $prefix = Convert-MaskToPrefix $mask',
    '    if ($prefix -lt 0) { return $text }',
    '    return ($ip + "/" + $prefix)',
    '  }',
    '  if ($mask -match "^[0-9]{1,2}$") {',
    '    return ($ip + "/" + [int]$mask)',
    '  }',
    '  return $text',
    '}',
    'function Get-ExpectedRemote {',
    '  return @($RemoteCidrs -split "," | Where-Object { $_ -match "^[0-9]{1,3}([.][0-9]{1,3}){3}/(2[4-9]|30)$" } | ForEach-Object { ConvertTo-FirewallCidr $_ } | Sort-Object -Unique)',
    '}',
    'function Test-RuleExists {',
    '  $expected = @(Get-ExpectedRemote)',
    '  if ($expected.Count -eq 0) { return $false }',
    '  $want = ($expected -join ",")',
    '  $rules = @(Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue | Where-Object { $_.Enabled -eq "True" -and $_.Direction -eq "Inbound" -and $_.Action -eq "Allow" -and ([string]$_.Profile) -eq "Any" })',
    '  foreach ($rule in $rules) {',
    '    $portFilter = Get-NetFirewallPortFilter -AssociatedNetFirewallRule $rule -ErrorAction SilentlyContinue',
    '    if ($null -eq $portFilter) { continue }',
    '    if (([string]$portFilter.Protocol).ToUpperInvariant() -ne "TCP") { continue }',
    '    $ports = @($portFilter.LocalPort | ForEach-Object { ([string]$_).Trim() } | Sort-Object)',
    '    if (($ports -join ",") -ne ([string]$port)) { continue }',
    '    $addressFilter = Get-NetFirewallAddressFilter -AssociatedNetFirewallRule $rule -ErrorAction SilentlyContinue',
    '    if ($null -eq $addressFilter) { continue }',
    '    $actual = @($addressFilter.RemoteAddress | ForEach-Object { ConvertTo-FirewallCidr ([string]$_) } | Sort-Object -Unique)',
    '    if (($actual -join ",") -eq $want) { return $true }',
    '  }',
    '  return $false',
    '}',
    'function Show-ConsentPrompt([string]$Message, [string]$Title) {',
    '  Add-Type -AssemblyName System.Windows.Forms',
    '  $choice = [System.Windows.Forms.MessageBox]::Show($Message, $Title, [System.Windows.Forms.MessageBoxButtons]::OKCancel, [System.Windows.Forms.MessageBoxIcon]::Information)',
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
    '  if (Test-RuleExists) { Write-Log "rule already exists"; exit 0 }',
    '  if (-not (Test-ElevatedPayload)) { Write-Log "missing or invalid elevated payload"; Show-ErrorBox "提示脚本不完整，未启动管理员确认。请重新触发防火墙引导。" "dsh-tailnet"; exit 4 }',
    '  $message = "为了让你其他电脑通过 ZeroTier 打开这台电脑的 DSH，需要放行 ZeroTier 网段的 TCP 3080。" + [Environment]::NewLine + [Environment]::NewLine + "点击『确定』后，Windows 会弹出管理员权限确认（UAC），请点『是』。" + [Environment]::NewLine + [Environment]::NewLine + "只放行 ZeroTier 网段；不会对公网或局域网开放。"',
    '  Write-Log "prompt shown"',
    '  if (-not (Show-ConsentPrompt $message "dsh-tailnet · 允许其他电脑访问本机 DSH")) { Write-Log "user cancelled prompt"; exit 2 }',
    '  Write-Log "user clicked OK; requesting UAC"',
    '  $arguments = @("-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-EncodedCommand", $ElevatedCommand)',
    '  $proc = Start-ElevatedProcess $arguments',
    '  if ($proc.ExitCode -eq 0) {',
    '    Write-Log "elevation succeeded"',
    '    Show-InfoBox "已放行 ZeroTier 网段访问本机 TCP 3080。现在可以用其他电脑打开这台电脑的 DSH 了。" "dsh-tailnet"',
    '    exit 0',
    '  }',
    '  Write-Log ("elevated child exited " + $proc.ExitCode)',
    '  Show-ErrorBox "未能添加防火墙规则。请确认 UAC 已允许，或稍后重试。" "dsh-tailnet"',
    '  exit 1',
    '} catch {',
    '  Write-Log ("prompt failed: " + $_.Exception.Message)',
    '  if ($_.Exception.Message -match "cancel|取消") { exit 3 }',
    '  Show-ErrorBox ("未能启动管理员权限确认：" + $_.Exception.Message) "dsh-tailnet"',
    '  exit 1',
    '}',
    '',
  ].join('\r\n')
}

function probePort(host, port, timeoutMs = 600) {
  return new Promise((resolve) => {
    let settled = false
    const done = (value) => {
      if (settled) return
      settled = true
      try { socket.destroy() } catch {}
      resolve(value)
    }
    const socket = net.connect({ host, port })
    socket.setTimeout(timeoutMs)
    socket.once('connect', () => done(true))
    socket.once('timeout', () => done(false))
    socket.once('error', () => done(false))
  })
}

/**
 * Offer to open the inbound DSH port if this machine is actually serving DSH
 * Web on a ZeroTier address. Resolves to a small outcome object; never throws.
 * The real prompt/UAC is asynchronous (detached PowerShell + WinForms/UAC);
 * this function only starts it.
 */
export async function promptFirewallAccess({ interfaces, platform = process.platform, env = process.env, spawnImpl, probePortImpl } = {}) {
  try {
    if (platform !== 'win32') return { started: false, reason: 'unsupported' }
    const local = inspectZeroTierLocal({ interfaces, platform, env })
    if (!local.running) return { started: false, reason: 'zerotier-not-running' }
    const cidrs = firewallRemoteCidrs({ interfaces })
    if (cidrs.length === 0) return { started: false, reason: 'no-zerotier-subnet' }

    const addresses = []
    for (const network of local.networks) {
      for (const ip of network.ips) if (isIPv4(ip) && !addresses.includes(ip)) addresses.push(ip)
    }
    const probe = typeof probePortImpl === 'function' ? probePortImpl : probePort
    let serving = false
    for (const ip of addresses) {
      const ok = await probe(ip, FIREWALL_PORT)
      if (ok) {
        serving = true
        break
      }
    }
    if (!serving) return { started: false, reason: 'dsh-web-not-listening-on-zerotier' }

    // Both the prompt and the to-be-elevated payload are passed as immutable
    // -EncodedCommand strings: no file under %TEMP% is read again after the
    // prompt opens, so replacing a temp script during the UAC wait cannot
    // change what the elevated PowerShell executes.
    const promptCidrs = cidrs.slice(0, MAX_PROMPT_CIDRS)
    const elevated = buildFirewallElevatedScript({ remoteCidrs: promptCidrs })
    const script = buildFirewallPromptScript({
      remoteCidrs: promptCidrs,
      elevatedCommand: encodePowerShellCommand(elevated),
    })
    const args = [
      '-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass',
      '-EncodedCommand', encodePowerShellCommand(script),
    ]
    // windowsHide:true and/or detached:true prevent WinForms from creating the
    // message box (the process exits without logging), so keep the prompt
    // non-detached with a real window station; unref lets the Host keep its
    // own lifecycle independent once the prompt is open.
    const spawnFn = typeof spawnImpl === 'function' ? spawnImpl : spawn
    const child = spawnFn('powershell.exe', args, { detached: false, stdio: 'ignore', windowsHide: false })
    if (child && typeof child.on === 'function') child.on('error', () => {})
    if (child && typeof child.unref === 'function') child.unref()
    return { started: true, cidrs: promptCidrs }
  } catch {
    return { started: false, reason: 'error' }
  }
}
