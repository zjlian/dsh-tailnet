/** Shared helper for launching Windows PowerShell prompt/payloads without temp files. */

/**
 * Encode a PowerShell script for `powershell.exe -EncodedCommand` (UTF-16LE
 * Base64). A leading BOM is stripped because PowerShell rejects it inside an
 * encoded command.
 */
export function encodePowerShellCommand(script) {
  return Buffer.from(String(script).replace(/^\uFEFF/, ''), 'utf16le').toString('base64')
}
