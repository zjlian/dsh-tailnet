import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { buildAutoLoginElevatedScript, buildAutoLoginPromptScript } from '../../lib/host/autologin.js'
import { encodePowerShellCommand } from '../../lib/host/powershell-prompt.js'

function hasWindowsPowerShell() {
  if (process.platform !== 'win32') return false
  const probe = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'exit 0'], { timeout: 5000 })
  return probe.error === undefined && probe.status === 0
}

const windowsPowerShell = hasWindowsPowerShell()

function promptFlowProbe(elevatedCommand) {
  const lines = buildAutoLoginPromptScript({ remoteCidrs: ['10.70.1.0/24'], elevatedCommand }).split(/\r\n|\n/)
  const cut = lines.findIndex((line) => line.trim() === '# --- prompt execution ---')
  assert.ok(cut > 0)
  const stubs = [
    'function Show-ConsentPrompt { param([string]$Message, [string]$Title, [switch]$Warning); [Console]::Out.WriteLine("CONSENT_PROMPT"); return $true }',
    'function Show-InfoBox { param([string]$Message, [string]$Title); Write-Output "INFO_BOX" }',
    'function Show-ErrorBox { param([string]$Message, [string]$Title); Write-Output "ERROR_BOX" }',
    'function Start-ElevatedProcess { param([string[]]$Arguments); [Console]::Out.WriteLine("ELEVATED_ARGS=" + ($Arguments -join "|")); return [pscustomobject]@{ ExitCode = 0 } }',
  ]
  return lines.slice(0, cut).join('\r\n') + '\r\n' + stubs.join('\r\n') + '\r\n' + lines.slice(cut).join('\r\n') + '\r\n'
}

function runPowerShellProbe(probe, name, consentFile) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-autologin-ps-'))
  const file = path.join(dir, name + '.ps1')
  fs.writeFileSync(file, probe, 'utf8')
  try {
    return spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file], {
      encoding: 'utf8', timeout: 15000, windowsHide: true,
      env: { ...process.env, DSH_TAILNET_CONSENT_FILE: consentFile, TEMP: dir, TMP: dir },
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
