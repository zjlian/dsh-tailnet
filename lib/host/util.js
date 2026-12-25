/**
 * Small shared helpers for the dsh-tailnet Host.
 *
 * No module here logs, resolves paths outside the plugin, or touches the
 * profile; everything is pure or filesystem-read-only (hostname lookup).
 */

import os from 'node:os'

/** True for plain JSON objects (not arrays, not null). */
export function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Trimmed non-empty string, or ''. */
export function nonEmptyString(value) {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : ''
}

/** Remove whitespace and any trailing dots from a DNS name. */
export function stripTrailingDot(value) {
  if (typeof value !== 'string') return ''
  let text = value.trim()
  while (text.endsWith('.')) text = text.slice(0, -1)
  return text
}

const HOST_LABEL = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/

/**
 * Whether a value is a legal DNS hostname (RFC 1123 labels, no scheme, port,
 * path, credentials or whitespace). One label is accepted; callers only use
 * this to decide whether a Tailscale DNSName may become a remote URL.
 */
export function isValidHostname(value) {
  if (typeof value !== 'string') return false
  const host = stripTrailingDot(value)
  if (host === '' || host.length > 253) return false
  return host.split('.').every((label) => HOST_LABEL.test(label))
}

/** Best-effort local hostname; never throws. */
export function defaultHostname() {
  try {
    const name = os.hostname()
    return typeof name === 'string' ? name : ''
  } catch {
    return ''
  }
}

/**
 * Make a diagnostic safe to hand back to the UI or keep in state: collapse
 * whitespace/control characters, redact token-shaped values and credential
 * URLs, then truncate. Network/CLI output is untrusted text.
 */
export function sanitizeDetail(value, max = 200) {
  let text = typeof value === 'string' ? value : value == null ? '' : String(value)
  // Keep ordinary spaces; turn other C0 controls and DEL into spaces.
  text = text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ')
  text = text.replace(/\s+/g, ' ').trim()
  text = text.replace(/tskey-[A-Za-z0-9_-]+/g, '[redacted]')
  text = text.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted]')
  text = text.replace(/\b(token|secret|password|passwd|api[_-]?key|auth[_-]?key)\b\s*[:=]\s*[^\s,;]+/gi, '$1=[redacted]')
  text = text.replace(/https?:\/\/[^\s/@]+:[^\s/@]+@/gi, 'https://[redacted]@')
  if (text.length > max) text = text.slice(0, max)
  return text
}
