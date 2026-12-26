/**
 * Read the Desktop Host's own login token from DSH's `webserver/entry-url`
 * contract. The same tokenized entry the DSH Web settings panel copies is
 * published by the Token provider; the proxy's 3081 endpoint hands that token
 * to consenting ZeroTier peers so the remote WebView can sign in directly.
 *
 * This module emits `webserver/entry-url` itself and selects the root tokenized
 * entry, using the public provider contract rather than the private
 * `remoteConnection.tokenLoginUrl` method. The latter is retained only as a
 * fallback for Host versions where echoing the event alone yields no entry.
 */

import { isValidLoginToken } from './autologin-protocol.js'

/** Extract the single `token` query parameter from a login URL. */
export function loginTokenFromUrl(value) {
  if (typeof value !== 'string' || value.trim() === '') return ''
  try {
    const url = new URL(value.trim())
    const tokens = url.searchParams.getAll('token')
    if (tokens.length !== 1) return ''
    return isValidLoginToken(tokens[0]) ? tokens[0] : ''
  } catch {
    return ''
  }
}

/** Resolve the current Desktop Host's launch token, or '' when unavailable. */
export function resolveDesktopLoginToken(ctx) {
  try {
    const webServer = ctx && ctx.webServer ? ctx.webServer : null
    if (!webServer || typeof webServer.getOrigin !== 'function') return ''
    const origin = webServer.getOrigin()
    if (typeof origin !== 'string' || origin === '') return ''
    const rootText = origin.endsWith('/') ? origin : `${origin}/`
    const root = new URL(rootText)
    const entries = []
    if (typeof ctx.emit === 'function') {
      try { ctx.emit(webServer, 'webserver/entry-url', rootText, entries) } catch {}
    }
    for (const entry of Array.isArray(entries) ? entries : []) {
      if (!entry || typeof entry.url !== 'string') continue
      try {
        const parsed = new URL(entry.url)
        if (parsed.origin !== root.origin || parsed.pathname !== root.pathname) continue
        const token = loginTokenFromUrl(parsed.href)
        if (token) return token
      } catch {}
    }
    let remoteConnection = undefined
    try { remoteConnection = typeof ctx.get === 'function' ? ctx.get('remoteConnection') : undefined } catch {}
    if (remoteConnection && typeof remoteConnection.tokenLoginUrl === 'function') {
      try {
        const token = loginTokenFromUrl(remoteConnection.tokenLoginUrl(rootText))
        if (token) return token
      } catch {}
    }
  } catch {}
  return ''
}
