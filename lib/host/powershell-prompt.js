/** Shared helper for launching Windows PowerShell prompt/payloads without temp files. */

/** Cap CIDRs carried in one prompt so the nested -EncodedCommand stays well below Windows' 32767-char command line limit. */
export const MAX_PROMPT_CIDRS = 48

/**
 * Encode a PowerShell script for `powershell.exe -EncodedCommand` (UTF-16LE
 * Base64). A leading BOM is stripped because PowerShell rejects it inside an
 * encoded command.
 */
export function encodePowerShellCommand(script) {
  return Buffer.from(String(script).replace(/^\uFEFF/, ''), 'utf16le').toString('base64')
}
