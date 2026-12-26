/**
 * Reverse proxy exposing the Desktop Host's own DSH WebServer on the machine's
 * ZeroTier address.
 *
 * DSH Desktop already runs the authoritative Host for this DSH_HOME. Starting
 * a second DSH Web process against the same DSH_HOME (the old auto-serve
 * mirror) creates two independent in-memory Workspace registries and JSON
 * storage writers: sessions added in Desktop after that process started never
 * show up in the remote sidebar, and concurrent state writes can clobber each
 * other. Instead, this proxy forwards remote browsers to the live Desktop
 * WebServer, so both windows see the same sessions and updates immediately.
 *
 * The proxy only rewrites what a same-origin browser needs to see as the
 * ZeroTier origin: Host, same-origin Origin/Referer, upstream Location, and
 * the root login redirect preserves dshHostView=1 so the remote copy of this
 * plugin hides its own host UI. Cross-origin requests are left untouched for
 * DSH's own WebServer admission checks to reject.
 */

import http from 'node:http'
import https from 'node:https'
import net from 'node:net'

const HOP_BY_HOP_HEADERS = new Set([
  'connection', 'proxy-connection', 'keep-alive', 'proxy-authenticate',
  'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade',
])

function normalizedOrigin(value) {
  try { return new URL(String(value)).origin } catch { return '' }
}

function parseUpstream(upstreamOrigin) {
  let url
  try { url = new URL(String(upstreamOrigin)) } catch { throw new Error('invalid upstream origin') }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('unsupported upstream protocol')
  if (url.username !== '' || url.password !== '') throw new Error('upstream credentials are not supported')
  return url
}

/**
 * Remove hop-by-hop fields before forwarding (RFC 9110 §7.6.1): the fixed
 * list plus every field named in the Connection header. The transport owns
 * connection management, so forwarding these leaks sockets/framing choices
 * from one hop to the next. Upgrade handshakes keep exactly Connection:
 * Upgrade and Upgrade; all other connection options are dropped.
 */
export function stripProxyHopByHopHeaders(headers, { keepUpgrade = false } = {}) {
  const normalized = {}
  for (const [name, value] of Object.entries(headers && typeof headers === 'object' ? headers : {})) {
    if (value === undefined) continue
    normalized[name.toLowerCase()] = value
  }
  const rawConnection = Array.isArray(normalized.connection)
    ? normalized.connection.join(',')
    : typeof normalized.connection === 'string' ? normalized.connection : ''
  const tokens = new Set(
    rawConnection.split(',').map((token) => token.trim().toLowerCase()).filter(Boolean),
  )
  for (const name of Object.keys(normalized)) {
    if (name === 'connection' || name === 'upgrade') continue
    if (HOP_BY_HOP_HEADERS.has(name) || tokens.has(name)) delete normalized[name]
  }
  if (keepUpgrade && normalized.upgrade !== undefined) {
    normalized.connection = 'Upgrade'
  } else {
    delete normalized.connection
    delete normalized.upgrade
  }
  return normalized
}

/** Rewrite a browser request's headers for the local upstream WebServer. */
export function rewriteProxyRequestHeaders(headers, { externalOrigin, upstreamOrigin, rewriteAuthority } = {}) {
  const upstream = normalizedOrigin(upstreamOrigin)
  if (!upstream) throw new Error('invalid upstream origin')
  const external = normalizedOrigin(externalOrigin)
  let targetOrigin = upstream
  if (typeof rewriteAuthority === 'string' && rewriteAuthority.trim() !== '') {
    targetOrigin = new URL(`${new URL(upstream).protocol}//${rewriteAuthority.trim()}`).origin
  }
  const upstreamUrl = new URL(targetOrigin)
  const out = {}
  for (const [name, value] of Object.entries(headers && typeof headers === 'object' ? headers : {})) {
    if (value === undefined) continue
    const key = name.toLowerCase()
    if (key === 'host') continue
    out[key] = value
  }
  out.host = upstreamUrl.host
  if (external) {
    if (typeof out.origin === 'string' && normalizedOrigin(out.origin) === external) out.origin = targetOrigin
    if (typeof out.referer === 'string') {
      try {
        const ref = new URL(out.referer)
        if (ref.origin === external) out.referer = targetOrigin + ref.pathname + ref.search + ref.hash
      } catch {}
    }
  }
  return out
}

/** Rewrite an upstream Location header so it points at the external proxy origin. */
export function rewriteProxyLocation(location, { externalOrigin, upstreamOrigin, rewriteAuthority, requestUrl } = {}) {
  if (typeof location !== 'string' || location === '') return location
  const external = normalizedOrigin(externalOrigin)
  const upstream = normalizedOrigin(upstreamOrigin)
  const aliases = new Set()
  if (upstream) aliases.add(upstream)
  if (typeof rewriteAuthority === 'string' && rewriteAuthority.trim() !== '') {
    try {
      const protocol = upstream ? new URL(upstream).protocol : 'http:'
      aliases.add(new URL(`${protocol}//${rewriteAuthority.trim()}`).origin)
    } catch {}
  }
  if (!external) return location
  let out = location
  try {
    const absolute = new URL(out, external + '/')
    if (absolute.origin !== external && aliases.has(absolute.origin)) {
      out = external + absolute.pathname + absolute.search + absolute.hash
    }
  } catch {}
  let target
  try { target = new URL(out, external + '/') } catch { target = null }
  let incoming = null
  try { incoming = new URL(String(requestUrl || '/'), external + '/') } catch { incoming = null }
  const wantsHostView = incoming !== null && (incoming.searchParams.get('dshHostView') === '1' || incoming.searchParams.has('token'))
  if (wantsHostView && target !== null && target.origin === external && target.pathname === '/' && target.searchParams.get('dshHostView') !== '1') {
    target.searchParams.set('dshHostView', '1')
    out = target.pathname + target.search + target.hash
  }
  return out
}

/**
 * Start a same-process reverse proxy bound to one concrete address. Rejects
 * with the listen error (for example EADDRINUSE) before returning a handle.
 */
export function startDesktopWebProxy({ host, port = 3080, upstreamOrigin, rewriteAuthority, allowedHosts, log = () => {} } = {}) {
  if (typeof host !== 'string' || host.trim() === '') return Promise.reject(new Error('proxy host is required'))
  const upstream = parseUpstream(upstreamOrigin)
  const upstreamOriginNormalized = upstream.origin
  const targetOriginNormalized = typeof rewriteAuthority === 'string' && rewriteAuthority.trim() !== ''
    ? new URL(`${upstream.protocol}//${rewriteAuthority.trim()}`).origin
    : upstreamOriginNormalized
  const externalConfig = { host: host.trim(), port: Number.isInteger(port) && port >= 0 && port <= 65535 ? port : 3080 }
  const upstreamPort = upstream.port ? Number(upstream.port) : (upstream.protocol === 'https:' ? 443 : 80)
  const transport = upstream.protocol === 'https:' ? https : http
  // Reuse upstream connections: the previous "agent: false" made Node send
  // Connection: close on every request, so each asset/API call (and even the
  // browser's proxy connection) was closed after one response.
  const upstreamAgent = transport === https
    ? new https.Agent({ keepAlive: true })
    : new http.Agent({ keepAlive: true })
  const upgraded = new Set()
  const permittedHosts = new Set()
  if (Array.isArray(allowedHosts)) {
    for (const value of allowedHosts) if (typeof value === 'string' && value.trim() !== '') permittedHosts.add(value.trim().toLowerCase())
  }

  /** Reject requests that do not address this proxy by its advertised authority. */
  function externalAuthorityFor(req) {
    const hostHeader = typeof req.headers.host === 'string' ? req.headers.host.trim().toLowerCase() : ''
    return hostHeader !== '' && permittedHosts.has(hostHeader) ? hostHeader : ''
  }

  function forwardHttp(req, res) {
    const authority = externalAuthorityFor(req)
    if (authority === '') {
      res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
      res.end('Forbidden')
      return
    }
    // Every browser document load reaching this proxy is a remote host view.
    // A clean root navigation (manual login page scripts, bookmarks, reload)
    // gets the same marker the auto-login redirect adds, so the remote copy of
    // dsh-tailnet never nests its own host UI after a login round-trip.
    if (req.method === 'GET') {
      try {
        const parsed = new URL(req.url || '/', 'http://dsh.invalid')
        if (parsed.pathname === '/' && parsed.searchParams.get('dshHostView') !== '1' && !parsed.searchParams.has('token')) {
          parsed.searchParams.set('dshHostView', '1')
          res.writeHead(302, { location: parsed.pathname + parsed.search, 'cache-control': 'no-store' })
          res.end()
          return
        }
      } catch {}
    }
    const externalOrigin = `http://${authority}`
    let headers
    try {
      // Strip hop-by-hop fields before injecting the rewritten Host/Origin/
      // Referer: a malformed "Connection: host" must not delete the Host we
      // just supplied (and Connection-named end-to-end fields stay dropped).
      headers = rewriteProxyRequestHeaders(stripProxyHopByHopHeaders(req.headers), {
        externalOrigin,
        upstreamOrigin: upstreamOriginNormalized,
        rewriteAuthority,
      })
    } catch {
      res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
      res.end('Bad gateway')
      return
    }
    const upstreamReq = transport.request({
      protocol: upstream.protocol,
      hostname: upstream.hostname,
      port: upstreamPort,
      method: req.method,
      path: req.url || '/',
      headers,
      agent: upstreamAgent,
    }, (upstreamRes) => {
      const responseHeaders = stripProxyHopByHopHeaders(upstreamRes.headers)
      try {
        if (responseHeaders.location !== undefined) {
          const locations = Array.isArray(responseHeaders.location) ? responseHeaders.location : [responseHeaders.location]
          responseHeaders.location = locations.map((value) => rewriteProxyLocation(value, {
            externalOrigin,
            upstreamOrigin: upstreamOriginNormalized,
            rewriteAuthority,
            requestUrl: req.url || '/',
          }))
          if (!Array.isArray(upstreamRes.headers.location)) responseHeaders.location = responseHeaders.location[0]
        }
      } catch {}
      try {
        res.writeHead(upstreamRes.statusCode || 502, responseHeaders)
      } catch {
        try { res.destroy() } catch {}
        try { upstreamRes.resume() } catch {}
        return
      }
      upstreamRes.pipe(res)
      upstreamRes.on('error', () => { try { res.destroy() } catch {} })
    })
    upstreamReq.on('error', (error) => {
      try { log(`proxy request failed: ${error && error.code ? error.code : 'error'}`) } catch {}
      if (!res.headersSent) {
        try {
          res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
          res.end('Bad gateway')
        } catch {}
      } else {
        try { res.destroy() } catch {}
      }
    })
    req.on('aborted', () => { try { upstreamReq.destroy() } catch {} })
    res.on('close', () => { if (!res.writableEnded) { try { upstreamReq.destroy() } catch {} } })
    req.pipe(upstreamReq)
  }

  function forwardUpgrade(req, clientSocket, head) {
    const authority = externalAuthorityFor(req)
    if (authority === '') {
      try {
        clientSocket.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n')
      } catch {}
      try { clientSocket.destroy() } catch {}
      return
    }
    const externalOrigin = `http://${authority}`
    let upstreamSocket = null
    try {
      upstreamSocket = net.connect({ host: upstream.hostname, port: upstreamPort })
    } catch {
      try { clientSocket.destroy() } catch {}
      return
    }
    upgraded.add(clientSocket)
    upgraded.add(upstreamSocket)
    const cleanup = () => {
      upgraded.delete(clientSocket)
      upgraded.delete(upstreamSocket)
      try { clientSocket.destroy() } catch {}
      try { upstreamSocket.destroy() } catch {}
    }
    clientSocket.once('close', cleanup)
    clientSocket.once('end', cleanup)
    clientSocket.once('error', cleanup)
    upstreamSocket.once('error', cleanup)
    upstreamSocket.once('close', cleanup)
    upstreamSocket.once('end', cleanup)
    upstreamSocket.once('connect', () => {
      let headers
      try {
        headers = rewriteProxyRequestHeaders(stripProxyHopByHopHeaders(req.headers, { keepUpgrade: true }), {
          externalOrigin,
          upstreamOrigin: upstreamOriginNormalized,
          rewriteAuthority,
        })
      } catch { cleanup(); return }
      const lines = [`${req.method || 'GET'} ${req.url || '/'} HTTP/1.1`]
      for (const [name, value] of Object.entries(headers)) {
        if (value === undefined) continue
        if (Array.isArray(value)) {
          for (const item of value) lines.push(`${name}: ${item}`)
        } else {
          lines.push(`${name}: ${value}`)
        }
      }
      try {
        upstreamSocket.write(lines.join('\r\n') + '\r\n\r\n')
        if (head && head.length) upstreamSocket.write(head)
      } catch { cleanup(); return }
      clientSocket.pipe(upstreamSocket)
      upstreamSocket.pipe(clientSocket)
      try { log('proxy websocket tunnel opened') } catch {}
    })
  }

  const server = http.createServer(forwardHttp)
  server.on('upgrade', forwardUpgrade)
  server.on('clientError', (error, socket) => {
    try { socket.end('HTTP/1.1 400 Bad Request\r\n\r\n') } catch {}
  })

  return new Promise((resolve, reject) => {
    let settled = false
    const onError = (error) => {
      if (settled) return
      settled = true
      try { server.close() } catch {}
      reject(error)
    }
    server.once('error', onError)
    try {
      server.listen({ host: externalConfig.host, port: externalConfig.port, exclusive: true }, () => {
        if (settled) return
        settled = true
        server.off('error', onError)
        server.on('error', (error) => { try { log(`proxy server error: ${error && error.code ? error.code : 'error'}`) } catch {} })
        const address = server.address()
        const actualPort = address && typeof address === 'object' ? address.port : externalConfig.port
        if (permittedHosts.size === 0) permittedHosts.add(`${externalConfig.host}:${actualPort}`.toLowerCase())
        const handle = {
          server,
          host: externalConfig.host,
          port: actualPort,
          upstreamOrigin: upstreamOriginNormalized,
          rewriteOrigin: targetOriginNormalized,
          close() {
            return new Promise((done) => {
              for (const socket of Array.from(upgraded)) { try { socket.destroy() } catch {} }
              upgraded.clear()
              try { server.close(() => done()) } catch { done() }
              if (typeof server.closeAllConnections === 'function') { try { server.closeAllConnections() } catch {} }
              try { upstreamAgent.destroy() } catch {}
              setTimeout(done, 1000).unref?.()
            })
          },
        }
        resolve(handle)
      })
    } catch (error) { onError(error) }
  })
}
