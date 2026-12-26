import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { encodePowerShellCommand } from '../../lib/host/powershell-prompt.js'

function hasWindowsPowerShell() {
  if (process.platform !== 'win32') return false
  const probe = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'exit 0'], { timeout: 5000 })
  return probe.error === undefined && probe.status === 0
}

const windowsPowerShell = hasWindowsPowerShell()

test('prompt helper: encodes UTF-16LE command text without the script BOM', () => {
  const script = '\uFEFFWrite-Output "encoded-ok"'
  const encoded = encodePowerShellCommand(script)
  assert.equal(Buffer.from(encoded, 'base64').toString('utf16le'), 'Write-Output "encoded-ok"')
  assert.equal(encoded.includes('\uFEFF'), false, 'PowerShell rejects a BOM inside -EncodedCommand')
  assert.equal(encoded.includes(' '), false)
})

test('prompt helper: Windows PowerShell executes the encoded command', {
  skip: windowsPowerShell ? false : 'requires Windows PowerShell',
  timeout: 20000,
}, () => {
  const encoded = encodePowerShellCommand('\uFEFFWrite-Output "encoded-ok"')
  const result = spawnSync('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded,
  ], { encoding: 'utf8', timeout: 15000, windowsHide: true })
  assert.equal(result.error, undefined, result.error && result.error.message)
  assert.equal(result.status, 0, result.stderr)
  assert.match(String(result.stdout || ''), /encoded-ok/)
})
