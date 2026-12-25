/**
 * Test harness for the Host routes: a fake Cordis ctx that captures route
 * registrations + effects, a tiny HTTP server that mimics DSH WebServer
 * admission (auth required/anonymous + owner/guest peers), and fixtures.
 */

import http from 'node:http'
import { apply } from '../../index.js'

export const OWNER = Object.freeze({ principal: Object.freeze({ kind: 'owner' }) })
export const GUEST = Object.freeze({ principal: Object.freeze({ kind: 'guest' }) })

export const STATE_PATH = '/__dsh_tailnet/state'
export const CONFIG_PATH = '/__dsh_tailnet/config'
export const INFO_PATH = '/__dsh_tailnet/info'

export function createFakeCtx({ editor, entry } = {}) {
  const routes = new Map()
  const disposers = []
  const ctx = {
    webServer: {
      register(route) {
        if (routes.has(route.path)) throw new Error(`duplicate route: ${route.path}`)
        routes.set(route.path, route)
        return () => {
          routes.delete(route.path)
        }
      },
    },
    effect(fn) {
      const dispose = fn()
      disposers.push(dispose)
      return dispose
    },
    get(name) {
      if (name === 'configEditor') return editor
      return undefined
    },
    fiber: { entry },
  }
  return { ctx, routes, disposers }
}

export async function startApp({ config = {}, overrides = {}, editor, entry = { id: 'dsh-tailnet' } } = {}) {
  const { ctx, routes } = createFakeCtx({ editor, entry })
  // Tests must not probe real networks: disable the ZeroTier subnet scan unless
  // a test explicitly opts in with `zerotierScan: true`.
  const dispose = apply(ctx, config, { zerotierScan: false, scanAutoLogin: false, ...overrides })
  const sockets = new Set()

  const server = http.createServer(async (req, res) => {
    try {
      const pathname = new URL(String(req.url), 'http://localhost').pathname
      const route = routes.get(pathname)
      if (!route) {
        res.statusCode = 404
        res.setHeader('content-type', 'text/plain; charset=utf-8')
        res.end('not found')
        return
      }
      const peerHeader = req.headers['x-test-peer']
      if (route.auth === 'required' && peerHeader !== 'owner' && peerHeader !== 'guest') {
        res.statusCode = 401
        res.end('unauthorized')
        return
      }
      if (route.auth !== 'anonymous' && route.auth !== 'required') {
        res.statusCode = 500
        res.end(`test harness: unexpected auth policy ${String(route.auth)}`)
        return
      }
      const peer = peerHeader === 'owner' ? OWNER : peerHeader === 'guest' ? GUEST : undefined
      await route.handler(req, res, peer)
    } catch (error) {
      if (!res.headersSent) {
        res.statusCode = 500
        res.setHeader('content-type', 'text/plain; charset=utf-8')
        res.end(`handler threw: ${error instanceof Error ? error.message : String(error)}`)
      } else {
        try { res.end() } catch {}
      }
    }
  })
  server.on('connection', (socket) => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const base = `http://127.0.0.1:${server.address().port}`

  const close = async () => {
    try { if (typeof dispose === 'function') dispose() } catch {}
    await new Promise((resolve) => {
      server.close(() => resolve())
      if (typeof server.closeAllConnections === 'function') server.closeAllConnections()
      for (const socket of sockets) socket.destroy()
    })
  }

  return { base, routes, dispose, server, close }
}

export async function request(base, path, { method = 'GET', peer = 'owner', body, headers = {} } = {}) {
  const merged = { ...headers }
  if (peer !== null && peer !== undefined) merged['x-test-peer'] = peer
  if (body !== undefined) {
    if (merged['content-type'] === undefined) merged['content-type'] = 'application/json'
  }
  const response = await fetch(base + path, { method, headers: merged, body })
  const text = await response.text()
  let json = null
  try {
    json = JSON.parse(text)
  } catch {
    // Non-JSON responses are asserted through `text`.
  }
  return { status: response.status, headers: response.headers, text, json }
}

export function makeInspection(overrides = {}) {
  const self = {
    id: 'self',
    name: '本机',
    hostName: 'my-pc',
    dnsName: 'my-pc.tailnet-xxxx.ts.net',
    ip: '100.64.0.1',
    os: 'windows',
    online: true,
    self: true,
    lastSeen: null,
    source: 'tailscale',
    remoteUrl: null,
  }
  const peer = {
    id: 'n1',
    name: 'mac-mini',
    hostName: 'mac-mini',
    dnsName: 'mac-mini.tailnet-xxxx.ts.net',
    ip: '100.64.0.2',
    os: 'macOS',
    online: true,
    self: false,
    lastSeen: '2026-12-25T08:00:00Z',
    source: 'tailscale',
    remoteUrl: 'https://mac-mini.tailnet-xxxx.ts.net:8443/?dshHostView=1',
  }
  return {
    backend: { installed: true, state: 'Running', running: true, cliPath: 'C:\\Program Files\\Tailscale\\tailscale.exe', error: null },
    account: { loginName: 'alice@example.com', displayName: 'Alice', tailnet: 'tailnet-xxxx.ts.net' },
    self,
    serve: { state: 'running', url: 'https://my-pc.tailnet-xxxx.ts.net:8443/', port: 8443, funnel: false, error: null },
    hosts: [self, peer],
    notices: [],
    ...overrides,
  }
}

export function makeEditor({ initial = {}, fail = null, delayMs = 0 } = {}) {
  const editor = {
    edits: 0,
    entries: [],
    store: { ...initial },
    fail,
    async edit(entry, change) {
      this.edits += 1
      this.entries.push(entry)
      if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs))
      if (this.fail) throw this.fail
      const next = change({ ...this.store }, {})
      this.store = next
    },
  }
  return editor
}
