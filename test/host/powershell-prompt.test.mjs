import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { promptScriptHash, writePromptScript } from '../../lib/host/powershell-prompt.js'

test('prompt script helper: hashes exact UTF-8 bytes and uses a fresh unpredictable temp file', () => {
  const content = '\uFEFFparam([string]$ScriptHash = "")\r\nWrite-Output "ok"\r\n'
  const expected = createHash('sha256').update(content, 'utf8').digest('hex').toUpperCase()
  assert.equal(promptScriptHash(content), expected)
  assert.notEqual(promptScriptHash(content + ' '), expected)

  const first = writePromptScript('dsh-tailnet-firewall.ps1', content)
  const second = writePromptScript('dsh-tailnet-firewall.ps1', content)
  try {
    assert.notEqual(first, second, 'each prompt must use a new unpredictable path')
    assert.equal(path.dirname(first), os.tmpdir())
    assert.match(path.basename(first), /^dsh-tailnet-firewall-\d+-[0-9a-f]{16}\.ps1$/)
    assert.deepEqual(fs.readFileSync(first), Buffer.from(content, 'utf8'))
    assert.equal(promptScriptHash(fs.readFileSync(first, 'utf8')), expected)
  } finally {
    for (const file of [first, second]) {
      try { fs.unlinkSync(file) } catch {}
    }
  }
})
