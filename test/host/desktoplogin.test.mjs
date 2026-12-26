import test from 'node:test'
import assert from 'node:assert/strict'

import { loginTokenFromUrl, resolveDesktopLoginToken } from '../../lib/host/desktoplogin.js'

const TOKEN = 'T'.repeat(43)

test('desktoplogin: extracts a single valid token query parameter', () => {
  const base = 'http://127.0.0.1:49243/'
  assert.equal(loginTokenFromUrl(`${base}?token=${TOKEN}`), TOKEN)
  assert.equal(loginTokenFromUrl(`${base}?token=${TOKEN}&dshHostView=1`), TOKEN)
  assert.equal(loginTokenFromUrl(`${base}?token=short`), '')
  assert.equal(loginTokenFromUrl(`${base}?token=${TOKEN}&token=${TOKEN}`), '')
  assert.equal(loginTokenFromUrl(`${base}?token=${TOKEN}extra!`), '')
  assert.equal(loginTokenFromUrl('not a url'), '')
  assert.equal(loginTokenFromUrl(''), '')
})

test('desktoplogin: falls back to private remoteConnection.tokenLoginUrl when no entry event yields a token', () => {
  const calls = []
  const ctx = {
    webServer: { getOrigin: () => 'http://127.0.0.1:49243' },
    get: (name) => name === 'remoteConnection' ? {
      tokenLoginUrl: (base) => { calls.push(base); return `http://127.0.0.1:49243/?token=${TOKEN}` },
    } : undefined,
  }
  assert.equal(resolveDesktopLoginToken(ctx), TOKEN)
  assert.deepEqual(calls, ['http://127.0.0.1:49243/'])
})

test('desktoplogin: emits webserver/entry-url and prefers its root token entry over the private API', () => {
  const emitted = []
  const ctx = {
    webServer: { getOrigin: () => 'http://127.0.0.1:49243' },
    get: () => ({ tokenLoginUrl: () => 'http://127.0.0.1:49243/?token=' + 'X'.repeat(43) }),
    emit: (target, event, baseUrl, entries) => {
      emitted.push({ event, baseUrl })
      entries.push({ label: 'other', url: 'https://elsewhere.example/?token=' + TOKEN })
      entries.push({ label: 'dsh web', url: `http://127.0.0.1:49243/?token=${TOKEN}` })
    },
  }
  assert.equal(resolveDesktopLoginToken(ctx), TOKEN)
  assert.deepEqual(emitted, [{ event: 'webserver/entry-url', baseUrl: 'http://127.0.0.1:49243/' }])
})

test('desktoplogin: returns empty when no token entry exists or the service fails', () => {
  assert.equal(resolveDesktopLoginToken({}), '')
  assert.equal(resolveDesktopLoginToken({ webServer: { getOrigin: () => { throw new Error('not listening') } } }), '')
  const ctx = {
    webServer: { getOrigin: () => 'http://127.0.0.1:49243' },
    get: () => ({ tokenLoginUrl: () => { throw new Error('token unavailable') } }),
    emit: () => {},
  }
  assert.equal(resolveDesktopLoginToken(ctx), '')
  const malformed = {
    webServer: { getOrigin: () => 'http://127.0.0.1:49243' },
    get: () => undefined,
    emit: (target, event, base, entries) => entries.push({ url: 'not a url' }),
  }
  assert.equal(resolveDesktopLoginToken(malformed), '')
})
