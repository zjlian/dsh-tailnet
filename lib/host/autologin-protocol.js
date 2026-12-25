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

const MAX_TOKEN_RESPONSE_BYTES = 4096

/** Read a small JSON body, aborting the stream as soon as it exceeds the cap. */
async function readTokenJson(response, timeout) {
  const body = response && response.body
  if (!body || typeof body.getReader !== 'function') {
    return typeof response?.json === 'function' ? await Promise.race([response.json(), timeout]) : null
  }
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let size = 0
  let text = ''
  try {
    for (;;) {
      const result = await Promise.race([reader.read(), timeout])
      if (result === null) return null
      if (!result || typeof result !== 'object' || result.done === true) break
      const value = result.value
      const bytes = value && typeof value.byteLength === 'number' ? value.byteLength : 0
      size += bytes
      if (size > MAX_TOKEN_RESPONSE_BYTES) {
        try { await reader.cancel() } catch {}
        return null
      }
      text += typeof value === 'string' ? value : decoder.decode(value, { stream: true })
    }
    return JSON.parse(text + decoder.decode())
  } finally {
    try { if (typeof reader.releaseLock === 'function') reader.releaseLock() } catch {}
  }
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
    const body = await readTokenJson(response, timeout)
    if (!body || body.v !== 1 || !isValidLoginToken(body.token)) return null
    return body.token
  } catch {
    return null
  } finally {
    try { if (timer) clearTimeout(timer) } catch {}
  }
}
