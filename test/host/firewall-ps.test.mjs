import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { FIREWALL_RULE_NAME, buildFirewallElevatedScript, buildFirewallPromptScript } from '../../lib/host/firewall.js'
import { encodePowerShellCommand } from '../../lib/host/powershell-prompt.js'

function hasWindowsPowerShell() {
  if (process.platform !== 'win32') return false
  const probe = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'exit 0'], { timeout: 5000 })
  return probe.error === undefined && probe.status === 0
}

const windowsPowerShell = hasWindowsPowerShell()
const cases = [
  ['MATCH_NETMASK', true],
  ['MATCH_PREFIX', true],
  ['BAD_PROFILE', false],
  ['BAD_PROTOCOL', false],
  ['BAD_PORT', false],
  ['PORT_ARRAY', false],
  ['DUPLICATE_PORT', false],
  ['PORT_RANGE', false],
  ['EXTRA_REMOTE', false],
  ['RANGE_REMOTE', false],
  ['SECOND_RULE_MATCHES', true],
  ['EMPTY_EXPECTED', false],
  ['REVERSED_ORDER', true],
]

test('firewall: Windows PowerShell Test-RuleExists mock behavior', {
  skip: windowsPowerShell ? false : 'requires Windows PowerShell',
  timeout: 20000,
}, () => {
  const lines = buildFirewallPromptScript().split(/\r\n|\n/)
  const cut = lines.findIndex((line) => line.trim() === '# --- prompt execution ---')
  assert.ok(cut > 0, 'generated script keeps the elevated split point')
  const mocks = [
    'function Get-NetFirewallRule { param($DisplayName, $ErrorAction) return $script:mockRules }',
    'function Get-NetFirewallPortFilter { param($AssociatedNetFirewallRule, $ErrorAction) return $AssociatedNetFirewallRule.PortFilter }',
    'function Get-NetFirewallAddressFilter { param($AssociatedNetFirewallRule, $ErrorAction) return $AssociatedNetFirewallRule.AddressFilter }',
    '$script:mockRules = @()',
    'function New-MockRule([string]$profile = "Any", [string]$protocol = "TCP", $localPort = "3080", $remote = "10.154.141.0/255.255.255.0", [string]$enabled = "True", [string]$direction = "Inbound", [string]$action = "Allow") {',
    '  return [pscustomobject]@{ Enabled = $enabled; Direction = $direction; Action = $action; Profile = $profile; PortFilter = [pscustomobject]@{ Protocol = $protocol; LocalPort = $localPort }; AddressFilter = [pscustomobject]@{ RemoteAddress = $remote } }',
    '}',
    'function Invoke-Case([string]$name, [string]$cidrs, $rules, $port = 3080) {',
    '  $script:mockRules = @($rules)',
    '  $RemoteCidrs = $cidrs',
    '  $global:port = $port',
    '  Write-Output ($name + "=" + (Test-RuleExists))',
    '}',
    '$base = New-MockRule',
    'Invoke-Case "MATCH_NETMASK" "10.154.141.0/24" @($base)',
    'Invoke-Case "MATCH_PREFIX" "10.154.141.0/24" @(New-MockRule -remote "10.154.141.0/24")',
    'Invoke-Case "BAD_PROFILE" "10.154.141.0/24" @(New-MockRule -profile "Public")',
    'Invoke-Case "BAD_PROTOCOL" "10.154.141.0/24" @(New-MockRule -protocol "UDP")',
    'Invoke-Case "BAD_PORT" "10.154.141.0/24" @(New-MockRule -localPort "3081")',
    'Invoke-Case "PORT_ARRAY" "10.154.141.0/24" @(New-MockRule -localPort @("80","3080"))',
    'Invoke-Case "DUPLICATE_PORT" "10.154.141.0/24" @(New-MockRule -localPort @("3080","3080"))',
    'Invoke-Case "PORT_RANGE" "10.154.141.0/24" @(New-MockRule -localPort "3080-3081")',
    'Invoke-Case "EXTRA_REMOTE" "10.154.141.0/24" @(New-MockRule -remote @("10.154.141.0/255.255.255.0","10.88.0.0/255.255.255.0"))',
    'Invoke-Case "RANGE_REMOTE" "10.154.141.0/24" @(New-MockRule -remote "10.154.141.1-10.154.141.254")',
    'Invoke-Case "SECOND_RULE_MATCHES" "10.154.141.0/24" @((New-MockRule -profile "Public"), $base)',
    'Invoke-Case "EMPTY_EXPECTED" "" @($base)',
    'Invoke-Case "REVERSED_ORDER" "10.154.141.0/24,10.88.0.0/24" @(New-MockRule -remote @("10.88.0.0/255.255.255.0","10.154.141.0/255.255.255.0"))',
  ]
  const probe = lines.slice(0, cut).join('\r\n') + '\r\n' + mocks.join('\r\n') + '\r\n'
  const file = path.join(os.tmpdir(), 'dsh-tailnet-firewall-ps-test-' + process.pid + '-' + Date.now() + '.ps1')
  fs.writeFileSync(file, probe, 'utf8')
  try {
    const run = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file], {
      encoding: 'utf8', timeout: 15000, windowsHide: true,
    })
    assert.equal(run.error, undefined, run.error && run.error.message)
    assert.equal(run.status, 0, run.stderr)
    const output = String(run.stdout || '').replace(/\r/g, '')
    for (const [name, expected] of cases) {
      const line = output.split('\n').map((item) => item.trim()).find((item) => item.startsWith(name + '='))
      assert.equal(String(line || '').toLowerCase(), (name + '=' + expected).toLowerCase(), name + ' behavior')
    }
    const results = output.split('\n').map((item) => item.trim()).filter((item) => /^[A-Z_]+=(True|False)$/.test(item))
    assert.equal(results.length, cases.length, 'each mock case must print exactly one result')
  } finally {
    try { fs.rmSync(file, { force: true }) } catch {}
  }
})

function promptFlowProbe(elevatedCommand) {
  const lines = buildFirewallPromptScript({ remoteCidrs: ['10.70.1.0/24'], elevatedCommand }).split(/\r\n|\n/)
  const cut = lines.findIndex((line) => line.trim() === '# --- prompt execution ---')
  assert.ok(cut > 0)
  const stubs = [
    'function Test-RuleExists { return $false }',
    'function Show-ConsentPrompt { param([string]$Message, [string]$Title); [Console]::Out.WriteLine("CONSENT_PROMPT"); return $true }',
    'function Show-InfoBox { param([string]$Message, [string]$Title); Write-Output "INFO_BOX" }',
    'function Show-ErrorBox { param([string]$Message, [string]$Title); Write-Output "ERROR_BOX" }',
    'function Start-ElevatedProcess { param([string[]]$Arguments); [Console]::Out.WriteLine("ELEVATED_ARGS=" + ($Arguments -join "|")); return [pscustomobject]@{ ExitCode = 0 } }',
  ]
  return lines.slice(0, cut).join('\r\n') + '\r\n' + stubs.join('\r\n') + '\r\n' + lines.slice(cut).join('\r\n') + '\r\n'
}

function runPowerShellProbe(probe, _name) {
  return spawnSync('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encodePowerShellCommand(probe),
  ], { encoding: 'utf8', timeout: 15000, windowsHide: true })
}

test('firewall: Windows PowerShell prompt passes the encoded payload and never passes -File', {
  skip: windowsPowerShell ? false : 'requires Windows PowerShell',
  timeout: 20000,
}, () => {
  const elevated = buildFirewallElevatedScript({ remoteCidrs: ['10.70.1.0/24'] })
  const encoded = encodePowerShellCommand(elevated)
  const result = runPowerShellProbe(promptFlowProbe(encoded), 'firewall-flow-valid')
  assert.equal(result.error, undefined, result.error && result.error.message)
  assert.equal(result.status, 0, result.stderr)
  const output = String(result.stdout || '').replace(/\r/g, '')
  assert.match(output, /CONSENT_PROMPT/)
  assert.match(output, /INFO_BOX/)
  assert.ok(output.includes('ELEVATED_ARGS=-NoProfile|-NonInteractive|-ExecutionPolicy|Bypass|-WindowStyle|Hidden|-EncodedCommand|' + encoded), output)
  assert.equal(output.includes('|-File'), false, 'no temp script may be passed to the elevated child')
  assert.equal(output.includes('-File|'), false)
})

test('firewall: Windows PowerShell prompt exits 4 before elevation when the payload is missing or invalid', {
  skip: windowsPowerShell ? false : 'requires Windows PowerShell',
  timeout: 20000,
}, () => {
  for (const [name, command] of [['missing', ''], ['invalid', 'not-base64!']]) {
    const result = runPowerShellProbe(promptFlowProbe(command), 'firewall-flow-' + name)
    assert.equal(result.error, undefined, result.error && result.error.message)
    assert.equal(result.status, 4, name + ': ' + result.stderr)
    assert.match(String(result.stdout || ''), /ERROR_BOX/)
    assert.equal(String(result.stdout || '').includes('ELEVATED_ARGS='), false, name + ' must never call Start-ElevatedProcess')
  }
})

function runElevatedProbe(script, name) {
  const stubs = [
    'function Get-NetFirewallRule { [CmdletBinding()] param([string]$DisplayName); [Console]::Out.WriteLine("GET_RULE=" + $DisplayName); return $null }',
    'function Remove-NetFirewallRule { [CmdletBinding()] param([string]$DisplayName); [Console]::Out.WriteLine("REMOVE_RULE=" + $DisplayName) }',
    'function New-NetFirewallRule { [CmdletBinding()] param([string]$DisplayName, [string]$Direction, [string]$Action, [string]$Protocol, [int]$LocalPort, [string[]]$RemoteAddress, [string]$Profile); [Console]::Out.WriteLine("NEW_RULE=" + $DisplayName + "|" + $Direction + "|" + $Action + "|" + $Protocol + "|" + $LocalPort + "|" + ($RemoteAddress -join ",") + "|" + $Profile) }',
  ]
  return runPowerShellProbe(stubs.join('\r\n') + '\r\n' + script, name)
}

test('firewall: Windows PowerShell elevated script creates the exact rule and rejects empty CIDRs', {
  skip: windowsPowerShell ? false : 'requires Windows PowerShell',
  timeout: 20000,
}, () => {
  const elevated = buildFirewallElevatedScript({ remoteCidrs: ['10.70.1.0/24', '10.88.0.4/30'] })
  const result = runElevatedProbe(elevated, 'firewall-elevated')
  assert.equal(result.error, undefined, result.error && result.error.message)
  assert.equal(result.status, 0, result.stderr)
  const output = String(result.stdout || '').replace(/\r/g, '')
  assert.ok(output.includes('GET_RULE=' + FIREWALL_RULE_NAME), output)
  assert.ok(output.includes('NEW_RULE=' + FIREWALL_RULE_NAME + '|Inbound|Allow|TCP|3080|10.70.1.0/24,10.88.0.4/30|Any'), output)
  assert.equal(output.includes('REMOVE_RULE='), false)

  const empty = runElevatedProbe(buildFirewallElevatedScript({ remoteCidrs: [] }), 'firewall-elevated-empty')
  assert.equal(empty.status, 1, empty.stderr)
  assert.equal(String(empty.stdout || '').includes('NEW_RULE='), false, 'empty CIDR list must not create a rule')
})
