/** Shared IPv4 helpers for the Host modules (pure, no I/O). */

import { isIPv4 } from 'node:net'

/** @param {string} ip dotted IPv4 @returns {number|null} unsigned 32-bit int */
export function ipv4ToInt(ip) {
  if (!isIPv4(ip)) return null
  const parts = ip.split('.').map((part) => Number(part))
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return null
  return (((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3]) >>> 0
}

/** @param {number} n unsigned 32-bit int @returns {string} */
export function intToIpv4(n) {
  const value = n >>> 0
  return `${(value >>> 24) & 255}.${(value >>> 16) & 255}.${(value >>> 8) & 255}.${value & 255}`
}

/** Convert an IPv4 netmask to a prefix length; invalid masks fall back to /24. */
export function netmaskToPrefix(mask) {
  const n = ipv4ToInt(mask)
  if (n === null) return 24
  // A valid contiguous mask is a run of leading ones; count them and verify.
  let prefix = 0
  let seenZero = false
  for (let bit = 31; bit >= 0; bit -= 1) {
    const on = ((n >>> bit) & 1) === 1
    if (on && !seenZero) prefix += 1
    else {
      if (on) return 24 // non-contiguous mask: use the common /24 fallback
      seenZero = true
    }
  }
  return prefix
}
