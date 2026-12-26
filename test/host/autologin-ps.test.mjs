import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { AUTO_LOGIN_RULE_NAME, buildAutoLoginElevatedScript, buildAutoLoginPromptScript } from '../../lib/host/autologin.js'
import { encodePowerShellCommand } from '../../lib/host/powershell-prompt.js'

function hasWindowsPowerShell() {
  if (process.platform !== 'win32') return false
  const probe = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'exit 0'], { timeout: 5000 })
  return probe.error === undefined && probe.status === 0
}

const windowsPowerShell = hasWindowsPowerShell()

function promptFlowProbe(elevatedCommand, exitCode = 0) {
  const lines = buildAutoLoginPromptScript({ remoteCidrs: ['10.70.1.0/24'], elevatedCommand }).split(/\r\n|\n/)
  const cut = lines.findIndex((line) => line.trim() === '# --- prompt execution ---')
  assert.ok(cut > 0)
  const stubs = [
    'function Show-ConsentPrompt { param([string]$Message, [string]$Title, [switch]$Warning); [Console]::Out.WriteLine("CONSENT_PROMPT"); return $true }',
    'function Show-InfoBox { param([string]$Message, [string]$Title); Write-Output "INFO_BOX" }',
    'function Show-ErrorBox { param([string]$Message, [string]$Title); Write-Output "ERROR_BOX" }',
    'function Start-ElevatedProcess { param([string[]]$Arguments); [Console]::Out.WriteLine("ELEVATED_ARGS=" + ($Arguments -join "|")); return [pscustomobject]@{ ExitCode = ' + exitCode + ' } }',
  ]
  return lines.slice(0, cut).join('\r\n') + '\r\n' + stubs.join('\r\n') + '\r\n' + lines.slice(cut).join('\r\n') + '\r\n'
}

function runPowerShellProbe(probe, name, consentFile = null) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-autologin-ps-'))
  try {
    return spawnSync('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encodePowerShellCommand(probe),
    ], {
      encoding: 'utf8', timeout: 15000, windowsHide: true,
      env: { ...process.env, ...(consentFile ? { DSH_TAILNET_CONSENT_FILE: consentFile } : {}), TEMP: dir, TMP: dir },
    })
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }) } catch {}
  }
}

test('autologin: Windows PowerShell prompt passes the encoded payload and writes consent only on success', {
  skip: windowsPowerShell ? false : 'requires Windows PowerShell',
  timeout: 20000,
}, () => {
  const elevated = buildAutoLoginElevatedScript({ remoteCidrs: ['10.70.1.0/24'] })
  const encoded = encodePowerShellCommand(elevated)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-autologin-consent-'))
  try {
    const consentFile = path.join(dir, 'dsh-tailnet-auto-login.json')
    const result = runPowerShellProbe(promptFlowProbe(encoded), 'consent-flow-valid', consentFile)
    assert.equal(result.error, undefined, result.error && result.error.message)
    assert.equal(result.status, 0, result.stderr)
    const output = String(result.stdout || '').replace(/\r/g, '')
    assert.match(output, /CONSENT_PROMPT/)
    assert.match(output, /INFO_BOX/)
    assert.ok(output.includes('ELEVATED_ARGS=-NoProfile|-NonInteractive|-ExecutionPolicy|Bypass|-WindowStyle|Hidden|-EncodedCommand|' + encoded), output)
    assert.equal(output.includes('|-File'), false, 'no temp script may be passed to the elevated child')
    assert.deepEqual(JSON.parse(fs.readFileSync(consentFile, 'utf8')), { version: 1, enabled: true })
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('autologin: Windows PowerShell prompt exits 4 before elevation when the payload is missing or invalid', {
  skip: windowsPowerShell ? false : 'requires Windows PowerShell',
  timeout: 20000,
}, () => {
  for (const [name, command] of [['missing', ''], ['invalid', 'not-base64!']]) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-autologin-consent-fail-'))
    try {
      const consentFile = path.join(dir, 'dsh-tailnet-auto-login.json')
      const result = runPowerShellProbe(promptFlowProbe(command), 'consent-flow-' + name, consentFile)
      assert.equal(result.error, undefined, result.error && result.error.message)
      assert.equal(result.status, 4, name + ': ' + result.stderr)
      assert.match(String(result.stdout || ''), /ERROR_BOX/)
      assert.equal(String(result.stdout || '').includes('ELEVATED_ARGS='), false, name + ' must never call Start-ElevatedProcess')
      assert.equal(fs.existsSync(consentFile), false, name + ' must not write consent')
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }
})

test('autologin: Windows PowerShell prompt does not write consent when the elevated child fails', {
  skip: windowsPowerShell ? false : 'requires Windows PowerShell',
  timeout: 20000,
}, () => {
  const elevated = buildAutoLoginElevatedScript({ remoteCidrs: ['10.70.1.0/24'] })
  const encoded = encodePowerShellCommand(elevated)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-autologin-consent-child-fail-'))
  try {
    const consentFile = path.join(dir, 'dsh-tailnet-auto-login.json')
    const result = runPowerShellProbe(promptFlowProbe(encoded, 1), 'consent-flow-child-fail', consentFile)
    assert.equal(result.error, undefined, result.error && result.error.message)
    assert.equal(result.status, 1, result.stderr)
    const output = String(result.stdout || '').replace(/\r/g, '')
    assert.match(output, /ERROR_BOX/)
    assert.ok(output.includes('ELEVATED_ARGS='), output)
    assert.equal(fs.existsSync(consentFile), false, 'a failed elevated child must not leave consent behind')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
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

test('autologin: Windows PowerShell elevated script creates the exact auto-login rule and rejects empty CIDRs', {
  skip: windowsPowerShell ? false : 'requires Windows PowerShell',
  timeout: 20000,
}, () => {
  const elevated = buildAutoLoginElevatedScript({ remoteCidrs: ['10.70.1.0/24', '10.88.0.4/30'] })
  const result = runElevatedProbe(elevated, 'autologin-elevated')
  assert.equal(result.error, undefined, result.error && result.error.message)
  assert.equal(result.status, 0, result.stderr)
  const output = String(result.stdout || '').replace(/\r/g, '')
  assert.ok(output.includes('GET_RULE=' + AUTO_LOGIN_RULE_NAME), output)
  assert.ok(output.includes('NEW_RULE=' + AUTO_LOGIN_RULE_NAME + '|Inbound|Allow|TCP|3081|10.70.1.0/24,10.88.0.4/30|Any'), output)
  assert.equal(output.includes('REMOVE_RULE='), false)

  const empty = runElevatedProbe(buildAutoLoginElevatedScript({ remoteCidrs: [] }), 'autologin-elevated-empty')
  assert.equal(empty.status, 1, empty.stderr)
  assert.equal(String(empty.stdout || '').includes('NEW_RULE='), false, 'empty CIDR list must not create a rule')
})
