/** Shared helpers for the Windows PowerShell UAC prompt scripts. */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash, randomBytes } from 'node:crypto'

/** SHA-256 hex (uppercase) of the exact UTF-8 script bytes handed to Windows PowerShell. */
export function promptScriptHash(content) {
  return createHash('sha256').update(content, 'utf8').digest('hex').toUpperCase()
}

/** Write a prompt script under a fresh unpredictable temp path; returns its path. */
export function writePromptScript(baseName, content) {
  const prefix = String(baseName).replace(/\.ps1$/i, '')
  const scriptPath = path.join(os.tmpdir(), prefix + '-' + process.pid + '-' + randomBytes(8).toString('hex') + '.ps1')
  fs.writeFileSync(scriptPath, content, 'utf8')
  return scriptPath
}
