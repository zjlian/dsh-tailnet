import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'

import {
  rewriteProxyLocation,
  rewriteProxyRequestHeaders,
  startDesktopWebProxy,
  stripProxyHopByHopHeaders,
} from '../../lib/host/webproxy.js'

function request({ port, path = '/', method = 'GET', headers = {}, body = null, agent = false }) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path, method, headers, agent }, (res) => {
      const chunks = []
      res.on('data', (chunk) => chunks.push(chunk))
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }))
    })
    req.on('error', reject)
    if (body !== null) req.write(body)
    req.end()
  })
}

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve(server.address().port))
  })
}

test('webproxy: request headers rewrite same-origin Host/Origin/Referer only', () => {
  const rewritten = rewriteProxyRequestHeaders({
    host: '10.70.1.5:3080',
    origin: 'http://10.70.1.5:3080',
    referer: 'http://10.70.1.5:3080/chat?x=1#frag',
    cookie: 'dsh-auth-x=1',
    'sec-fetch-site': 'same-origin',
  }, { externalOrigin: 'http://10.70.1.5:3080', upstreamOrigin: 'http://127.0.0.1:49243' })
  assert.equal(rewritten.host, '127.0.0.1:49243')
  assert.equal(rewritten.origin, 'http://127.0.0.1:49243')
  assert.equal(rewritten.referer, 'http://127.0.0.1:49243/chat?x=1#frag')
  assert.equal(rewritten.cookie, 'dsh-auth-x=1')
  assert.equal(rewritten['sec-fetch-site'], 'same-origin')

  const cross = rewriteProxyRequestHeaders({
    host: '10.70.1.5:3080',
    origin: 'http://evil.example',
    referer: 'http://evil.example/attack',
  }, { externalOrigin: 'http://10.70.1.5:3080', upstreamOrigin: 'http://127.0.0.1:49243' })
  assert.equal(cross.host, '127.0.0.1:49243')
  assert.equal(cross.origin, 'http://evil.example')
  assert.equal(cross.referer, 'http://evil.example/attack')
  const stable = rewriteProxyRequestHeaders({
    host: '10.70.1.5:3080',
    origin: 'http://10.70.1.5:3080',
    referer: 'http://10.70.1.5:3080/page',
  }, { externalOrigin: 'http://10.70.1.5:3080', upstreamOrigin: 'http://127.0.0.1:54321', rewriteAuthority: '127.0.0.1:3080' })
  assert.equal(stable.host, '127.0.0.1:3080')
  assert.equal(stable.origin, 'http://127.0.0.1:3080')
  assert.equal(stable.referer, 'http://127.0.0.1:3080/page')
})

test('webproxy: Location rewrite preserves proxy origin and host-view login redirect', () => {
  assert.equal(rewriteProxyLocation('http://127.0.0.1:49243/elsewhere?x=1', {
    externalOrigin: 'http://10.70.1.5:3080', upstreamOrigin: 'http://127.0.0.1:49243',
  }), 'http://10.70.1.5:3080/elsewhere?x=1')
  assert.equal(rewriteProxyLocation('./', {
    externalOrigin: 'http://10.70.1.5:3080', upstreamOrigin: 'http://127.0.0.1:49243',
    requestUrl: '/?token=' + 'A'.repeat(43) + '&dshHostView=1',
  }), '/?dshHostView=1')
  assert.equal(rewriteProxyLocation('./', {
    externalOrigin: 'http://10.70.1.5:3080', upstreamOrigin: 'http://127.0.0.1:49243',
    requestUrl: '/?token=' + 'A'.repeat(43),
  }), '/?dshHostView=1')
  // A clean URL stays clean and a cross-origin redirect is not marked as host view.
  assert.equal(rewriteProxyLocation('./', {
    externalOrigin: 'http://10.70.1.5:3080', upstreamOrigin: 'http://127.0.0.1:49243', requestUrl: '/',
  }), './')
  assert.equal(rewriteProxyLocation('http://elsewhere.example/', {
    externalOrigin: 'http://10.70.1.5:3080', upstreamOrigin: 'http://127.0.0.1:49243',
    requestUrl: '/?token=' + 'A'.repeat(43),
  }), 'http://elsewhere.example/')
  // Host-derived absolute and protocol-relative URLs use the rewritten
  // authority (127.0.0.1:3080), not the real upstream port or the proxy port.
  for (const location of [
    'http://127.0.0.1:3080/elsewhere?x=1',
    '//127.0.0.1:3080/elsewhere?x=1',
  ]) {
    assert.equal(rewriteProxyLocation(location, {
      externalOrigin: 'http://10.70.1.5:3080', upstreamOrigin: 'http://127.0.0.1:49243',
      rewriteAuthority: '127.0.0.1:3080',
    }), 'http://10.70.1.5:3080/elsewhere?x=1')
  }
  assert.equal(rewriteProxyLocation('http://127.0.0.1:3080', {
    externalOrigin: 'http://10.70.1.5:3080', upstreamOrigin: 'http://127.0.0.1:49243',
    rewriteAuthority: '127.0.0.1:3080',
  }), 'http://10.70.1.5:3080/')
})

test('webproxy: strips Connection-named and fixed hop-by-hop headers, keeping Upgrade only for handshakes', () => {
  assert.deepEqual(stripProxyHopByHopHeaders({
    Connection: 'X-Hop, keep-alive',
    'X-Hop': 'named-in-connection',
    'Keep-Alive': 'timeout=5',
    'Proxy-Authorization': 'Basic abc',
    TE: 'trailers',
    'X-Keep': 'end-to-end',
  }), { 'x-keep': 'end-to-end' })
  assert.deepEqual(stripProxyHopByHopHeaders({
    connection: 'Upgrade, x-drop',
    upgrade: 'websocket',
    'x-drop': 'drop',
    'proxy-connection': 'keep-alive',
    'sec-websocket-key': 'key',
  }, { keepUpgrade: true }), {
    connection: 'Upgrade',
    upgrade: 'websocket',
    'sec-websocket-key': 'key',
  })
  // Connection tokens are case-insensitive and may arrive as an array; every
  // named field (including mixed-case Host) is removed.
  assert.deepEqual(stripProxyHopByHopHeaders({
    Connection: ['Host', 'X-Mixed', 'keep-alive'],
    Host: 'external:3080',
    'X-MIXED': 'drop',
    'X-Keep': 'end-to-end',
  }), { 'x-keep': 'end-to-end' })
  assert.deepEqual(stripProxyHopByHopHeaders({
    Connection: 'X-Hop, KEEP-ALIVE',
    'x-hop': 'drop',
    'X-Keep': 'end-to-end',
  }), { 'x-keep': 'end-to-end' })
  assert.deepEqual(stripProxyHopByHopHeaders({
    connection: ['Upgrade', 'X-Drop'],
    upgrade: 'websocket',
    'X-Drop': 'drop',
    'X-Keep': 'end-to-end',
  }, { keepUpgrade: true }), {
    connection: 'Upgrade',
    upgrade: 'websocket',
    'x-keep': 'end-to-end',
  })
  assert.deepEqual(stripProxyHopByHopHeaders({
    connection: ['Upgrade', 'X-Drop'],
    upgrade: 'websocket',
    'X-Drop': 'drop',
    'X-Keep': 'end-to-end',
  }), { 'x-keep': 'end-to-end' })
})

test('webproxy: forwards HTTP to Desktop WebServer with rewritten headers, cookies and redirects', async (t) => {
  const seen = []
  const upstream = http.createServer((req, res) => {
    seen.push({ url: req.url, headers: req.headers })
    if (req.url.startsWith('/?token=')) {
      res.writeHead(303, {
        location: './',
        'set-cookie': 'dsh-auth-abc=value; Path=/; HttpOnly; SameSite=Strict',
        'referrer-policy': 'no-referrer',
      })
      res.end()
      return
    }
    if (req.url === '/absolute') {
      res.writeHead(302, { location: `http://127.0.0.1:${upstream.address().port}/elsewhere?x=1` })
      res.end()
      return
    }
    if (req.url === '/hostlocation') {
      res.writeHead(302, { location: `http://${req.headers.host}/next` })
      res.end()
      return
    }
    if (req.url.startsWith('/echo')) {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ url: req.url, headers: req.headers }))
      return
    }
    res.writeHead(404)
    res.end()
  })
  t.after(() => new Promise((resolve) => upstream.close(resolve)))
  const upstreamPort = await listen(upstream)
  const upstreamOrigin = `http://127.0.0.1:${upstreamPort}`
  const proxy = await startDesktopWebProxy({
    host: '127.0.0.1', port: 0, upstreamOrigin,
    allowedHosts: ['10.70.1.5:3080'], rewriteAuthority: '127.0.0.1:3080',
  })
  t.after(() => proxy.close())

  const login = await request({
    port: proxy.port,
    path: '/?token=' + 'A'.repeat(43) + '&dshHostView=1',
    headers: { host: '10.70.1.5:3080' },
  })
  assert.equal(login.status, 303)
  assert.equal(login.headers.location, '/?dshHostView=1')
  assert.match(String(login.headers['set-cookie']), /^dsh-auth-abc=value;/)
  assert.equal(seen[0].headers.host, '127.0.0.1:3080')

  const echo = await request({
    port: proxy.port,
    path: '/echo?q=1',
    headers: {
      host: '10.70.1.5:3080',
      origin: 'http://10.70.1.5:3080',
      referer: 'http://10.70.1.5:3080/page?a=1',
      cookie: 'dsh-auth-abc=value',
    },
  })
  assert.equal(echo.status, 200)
  const echoBody = JSON.parse(echo.body)
  assert.equal(echoBody.url, '/echo?q=1')
  assert.equal(echoBody.headers.host, '127.0.0.1:3080')
  assert.equal(echoBody.headers.origin, 'http://127.0.0.1:3080')
  assert.equal(echoBody.headers.referer, 'http://127.0.0.1:3080/page?a=1')
  assert.equal(echoBody.headers.cookie, 'dsh-auth-abc=value')

  // A malformed Connection: host must not delete the Host this proxy injects;
  // Connection-named fields are stripped before Host/Origin/Referer rewrite.
  const connHost = await request({
    port: proxy.port,
    path: '/echo?conn=host',
    headers: {
      host: '10.70.1.5:3080',
      connection: 'host, x-keep',
      'x-keep': 'drop-request',
      origin: 'http://10.70.1.5:3080',
      referer: 'http://10.70.1.5:3080/page',
    },
  })
  assert.equal(connHost.status, 200)
  const connHostBody = JSON.parse(connHost.body)
  assert.equal(connHostBody.headers.host, '127.0.0.1:3080')
  assert.equal(connHostBody.headers['x-keep'], undefined)
  assert.equal(connHostBody.headers.origin, 'http://127.0.0.1:3080')
  assert.equal(connHostBody.headers.referer, 'http://127.0.0.1:3080/page')

  // Connection can name end-to-end fields too: they must be stripped before
  // Origin/Referer rewriting and must not reach upstream.
  const connEndToEnd = await request({
    port: proxy.port,
    path: '/echo?conn=end-to-end',
    headers: {
      host: '10.70.1.5:3080',
      connection: 'origin, referer, cookie, x-hop',
      'x-hop': 'drop-request',
      origin: 'http://10.70.1.5:3080',
      referer: 'http://10.70.1.5:3080/page',
      cookie: 'sid=test-cookie',
    },
  })
  assert.equal(connEndToEnd.status, 200)
  const connEndToEndBody = JSON.parse(connEndToEnd.body)
  assert.equal(connEndToEndBody.headers.host, '127.0.0.1:3080')
  for (const name of ['origin', 'referer', 'cookie', 'x-hop']) {
    assert.equal(connEndToEndBody.headers[name], undefined, name + ' named in Connection must be dropped')
  }

  const absolute = await request({ port: proxy.port, path: '/absolute', headers: { host: '10.70.1.5:3080' } })
  assert.equal(absolute.status, 302)
  assert.equal(absolute.headers.location, 'http://10.70.1.5:3080/elsewhere?x=1')
  const hostLocation = await request({ port: proxy.port, path: '/hostlocation', headers: { host: '10.70.1.5:3080' } })
  assert.equal(hostLocation.status, 302)
  assert.equal(hostLocation.headers.location, 'http://10.70.1.5:3080/next')

  const post = await request({
    port: proxy.port, path: '/echo', method: 'POST',
    headers: { host: '10.70.1.5:3080', origin: 'http://evil.example', 'content-type': 'text/plain' },
    body: 'hello',
  })
  assert.equal(post.status, 200)
  assert.equal(JSON.parse(post.body).headers.origin, 'http://evil.example')
  const cleanRoot = await request({ port: proxy.port, path: '/', headers: { host: '10.70.1.5:3080' } })
  assert.equal(cleanRoot.status, 302)
  assert.equal(cleanRoot.headers.location, '/?dshHostView=1')
  const beforeBadHost = seen.length
  const badHost = await request({ port: proxy.port, path: '/echo', headers: { host: 'evil.example:3080' } })
  assert.equal(badHost.status, 403)
  assert.equal(seen.length, beforeBadHost)
})

test('webproxy: forwards WebSocket upgrades with same-origin rewritten handshake headers', async (t) => {
  let upgradeHeaders = null
  const upstream = http.createServer((req, res) => { res.writeHead(404); res.end() })
  upstream.on('upgrade', (req, socket) => {
    upgradeHeaders = req.headers
    socket.on('end', () => socket.destroy())
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n')
    socket.on('data', (chunk) => socket.write(chunk))
  })
  t.after(() => new Promise((resolve) => upstream.close(resolve)))
  const upstreamPort = await listen(upstream)
  const proxy = await startDesktopWebProxy({
    host: '127.0.0.1', port: 0, upstreamOrigin: `http://127.0.0.1:${upstreamPort}`,
    allowedHosts: ['10.70.1.5:3080'], rewriteAuthority: '127.0.0.1:3080',
  })
  t.after(() => proxy.close())

  await new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1', port: proxy.port, path: '/ws', agent: false,
      headers: {
        host: '10.70.1.5:3080',
        connection: 'Upgrade, host, x-drop',
        upgrade: 'websocket',
        origin: 'http://10.70.1.5:3080',
        'x-drop': 'drop-me',
        'proxy-authorization': 'Basic abc',
        'keep-alive': 'timeout=99',
        'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==',
        'sec-websocket-version': '13',
      },
    })
    req.on('upgrade', (res, socket, head) => {
      try {
        assert.equal(res.statusCode, 101)
        assert.equal(upgradeHeaders.host, '127.0.0.1:3080')
        assert.equal(upgradeHeaders.origin, 'http://127.0.0.1:3080')
        assert.equal(upgradeHeaders.upgrade, 'websocket')
        assert.equal(String(upgradeHeaders.connection).toLowerCase(), 'upgrade')
        assert.equal(upgradeHeaders['x-drop'], undefined)
        assert.equal(upgradeHeaders['proxy-authorization'], undefined)
        assert.equal(upgradeHeaders['keep-alive'], undefined)
        assert.equal(upgradeHeaders['sec-websocket-key'], 'dGhlIHNhbXBsZSBub25jZQ==')
        if (head && head.length > 0) socket.unshift(head)
        socket.once('data', (chunk) => {
          try { assert.equal(chunk.toString('utf8'), 'ping'); socket.destroy(); resolve() } catch (error) { reject(error) }
        })
        socket.write('ping')
      } catch (error) { reject(error) }
    })
    req.on('error', reject)
    req.end()
  })
})

test('webproxy: keeps upstream and browser connections alive and drops hop-by-hop fields', async (t) => {
  const seen = []
  let upstreamConnections = 0
  const upstream = http.createServer((req, res) => {
    seen.push(req.headers)
    if (req.url === '/stream') {
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' })
      res.write('one')
      setTimeout(() => res.end('two'), 10)
      return
    }
    res.writeHead(200, {
      'content-type': 'text/plain; charset=utf-8',
      connection: 'x-drop, keep-alive',
      'x-drop': 'drop-response',
      'keep-alive': 'timeout=99',
      'x-end-to-end': 'kept',
    })
    res.end('ok')
  })
  upstream.on('connection', () => { upstreamConnections += 1 })
  t.after(() => new Promise((resolve) => upstream.close(resolve)))
  const upstreamPort = await listen(upstream)
  const proxy = await startDesktopWebProxy({
    host: '127.0.0.1', port: 0, upstreamOrigin: `http://127.0.0.1:${upstreamPort}`,
    allowedHosts: ['10.70.1.5:3080'], rewriteAuthority: '127.0.0.1:3080',
  })
  t.after(() => proxy.close())
  const agent = new http.Agent({ keepAlive: true, maxSockets: 1 })
  t.after(() => agent.destroy())

  const first = await request({
    port: proxy.port, path: '/one', agent,
    headers: {
      host: '10.70.1.5:3080',
      connection: 'x-keep, keep-alive',
      'x-keep': 'drop-request',
      'keep-alive': 'timeout=99',
      'proxy-authorization': 'Basic abc',
      te: 'trailers',
    },
  })
  const second = await request({ port: proxy.port, path: '/two', agent, headers: { host: '10.70.1.5:3080' } })
  assert.equal(first.status, 200)
  assert.equal(second.status, 200)
  assert.equal(first.headers['x-drop'], undefined)
  assert.notEqual(first.headers['keep-alive'], 'timeout=99', 'upstream Keep-Alive was not forwarded')
  assert.equal(first.headers['x-end-to-end'], 'kept')
  assert.match(String(first.headers.connection || ''), /keep-alive/i)
  assert.equal(seen.length, 2)
  for (const received of seen) {
    assert.equal(received['x-keep'], undefined)
    assert.equal(received['proxy-authorization'], undefined)
    assert.equal(received['keep-alive'], undefined)
    assert.equal(received.te, undefined)
    assert.equal(received.connection, 'keep-alive')
  }
  assert.equal(upstreamConnections, 1, 'both requests reuse one upstream socket')

  // Stripping the upstream Transfer-Encoding must not lose chunked bodies;
  // Node re-frames the response for the browser connection.
  const streamed = await request({ port: proxy.port, path: '/stream', agent, headers: { host: '10.70.1.5:3080' } })
  assert.equal(streamed.status, 200)
  assert.equal(streamed.body, 'onetwo')
  assert.equal(streamed.headers['transfer-encoding'], 'chunked')
  assert.equal(seen.length, 3)
  assert.equal(upstreamConnections, 1, 'the streamed request reuses the same upstream socket')
})
