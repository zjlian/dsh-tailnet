import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { buildFirewallPromptScript } from '../../lib/host/firewall.js'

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
  const cut = lines.findIndex((line) => line.trim() === 'if ($Elevated) {')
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

test('firewall: Windows PowerShell Test-ScriptHash accepts only the unchanged prompt file', {
  skip: windowsPowerShell ? false : 'requires Windows PowerShell',
  timeout: 20000,
}, () => {
  const lines = buildFirewallPromptScript().split(/\r\n|\n/)
  const cut = lines.findIndex((line) => line.trim() === 'if ($Elevated) {')
  assert.ok(cut > 0)
  const probe = lines.slice(0, cut).join('\r\n') + [
    '',
    'Write-Output ("HASH_MATCH=" + (Test-ScriptHash $PSCommandPath))',
    '',
  ].join('\r\n')
  const file = path.join(os.tmpdir(), 'dsh-tailnet-script-hash-' + process.pid + '-' + Date.now() + '.ps1')
  const hash = createHash('sha256').update(probe, 'utf8').digest('hex').toUpperCase()
  const run = (extraArgs) => spawnSync('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file, ...extraArgs,
  ], { encoding: 'utf8', timeout: 15000, windowsHide: true })
  const hashLine = (stdout) => String(stdout || '').split(/\r?\n/).map((item) => item.trim()).find((item) => item.startsWith('HASH_MATCH='))
  fs.writeFileSync(file, probe, 'utf8')
  try {
    const matching = run(['-ScriptHash', hash])
    assert.equal(matching.error, undefined, matching.error && matching.error.message)
    assert.equal(matching.status, 0, matching.stderr)
    assert.equal(hashLine(matching.stdout), 'HASH_MATCH=True')

    const missingHash = run([])
    assert.equal(missingHash.status, 0, missingHash.stderr)
    assert.equal(hashLine(missingHash.stdout), 'HASH_MATCH=False', 'missing hash must fail closed')

    fs.appendFileSync(file, '\r\n# tampered after the prompt opened\r\n', 'utf8')
    const tampered = run(['-ScriptHash', hash])
    assert.equal(tampered.status, 0, tampered.stderr)
    assert.equal(hashLine(tampered.stdout), 'HASH_MATCH=False', 'changed script must fail the hash check')
  } finally {
    try { fs.rmSync(file, { force: true }) } catch {}
  }
})
