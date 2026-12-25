/**
 * Tiny, dependency-free protocol shared by the auto-login token server and the
 * ZeroTier subnet scanner. Kept separate so zerotier.js can query it without
 * creating an import cycle through firewall.js/autologin.js.
 */

export const AUTO_LOGIN_PORT = 3081
export const AUTO_LOGIN_PATH = '/__dsh_tailnet/login-token'

export function isValidLoginToken(token) {
  return typeof token === 'string' && /^[A-Za-z0-9_-]{16,256}$/.test(token)
}

/**
 * Ask a peer's auto-login server for its current DSH Web startup token. Only a
 * bare token is accepted (never a URL or shell text); the caller always builds
 * the URL for the already-probed peer IP and port 3080. Returns null on any
 * failure/absence of consent.
 */
export async function fetchAutoLoginToken(ip, { fetchImpl, timeoutMs = 700 } = {}) {
  const doFetch = typeof fetchImpl === 'function'
    ? fetchImpl
    : typeof globalThis.fetch === 'function'
      ? globalThis.fetch
      : null
  if (!doFetch || typeof ip !== 'string') return null
  let timer
  const controller = typeof AbortController === 'function' ? new AbortController() : null
  try {
    const request = doFetch(`http://${ip}:${AUTO_LOGIN_PORT}${AUTO_LOGIN_PATH}`, {
      method: 'GET',
      headers: { accept: 'application/json' },
      signal: controller ? controller.signal : undefined,
    })
    const timeout = new Promise((resolve) => {
      timer = setTimeout(() => {
        try { if (controller) controller.abort() } catch {}
        resolve(null)
      }, timeoutMs)
    })
    const response = await Promise.race([request, timeout])
    if (!response || response.ok !== true) return null
    const body = await Promise.race([response.json(), timeout])
    if (!body || body.v !== 1 || !isValidLoginToken(body.token)) return null
    return body.token
  } catch {
    return null
  } finally {
    try { if (timer) clearTimeout(timer) } catch {}
  }
}
