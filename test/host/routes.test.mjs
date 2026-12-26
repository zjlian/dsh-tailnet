import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Readable } from 'node:stream'

import * as entry from '../../index.js'
import { Config } from '../../lib/host/config.js'
import { createStateHandler, readBoundedBody } from '../../lib/host/routes.js'
import {
  CONFIG_PATH,
  INFO_PATH,
  STATE_PATH,
  createFakeCtx,
  makeEditor,
  makeInspection,
  request,
  startApp,
} from './helpers.mjs'

const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))

function captureResponse() {
  return {
    statusCode: 0,
    headersSent: false,
    writableEnded: false,
    headers: {},
    setHeader(name, value) { this.headers[String(name).toLowerCase()] = value },
    end(chunk) { this.body = chunk ? String(chunk) : ''; this.writableEnded = true; this.headersSent = true },
  }
}

function assertError(response, status, code) {
  assert.equal(response.status, status, response.text)
  assert.match(response.headers.get('content-type') ?? '', /^application\/json; charset=utf-8$/i)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
  assert.equal(response.json?.error?.code, code, response.text)
  assert.equal(typeof response.json.error.message, 'string')
  assert.ok(response.json.error.message.length > 0)
}

test('entry: function-plugin exports (no default), inject, Standard Schema Config, version', () => {
  assert.equal('default' in entry, false)
  assert.deepEqual(entry.inject, ['webServer'])
  assert.equal(typeof entry.apply, 'function')
  assert.equal(entry.Config, Config)
  assert.equal(typeof entry.Config['~standard'].validate, 'function')
  assert.equal(entry.Config['~standard'].vendor, 'dsh-tailnet')
  assert.equal(entry.version, pkg.version)
  assert.equal(entry.dshVersion, null)
  assert.equal(typeof entry.instanceId, 'string')
  assert.ok(entry.instanceId.length > 0)
})

test('apply: registers state/config as auth:required and info as auth:anonymous exact routes; disposal removes them', () => {
  const { ctx, routes, disposers } = createFakeCtx()
  assert.equal(disposers.length, 0)
  const dispose = entry.apply(ctx, undefined)
  assert.equal(routes.size, 3)
  assert.equal(disposers.length, 4)

  const state = routes.get(STATE_PATH)
  const config = routes.get(CONFIG_PATH)
  const info = routes.get(INFO_PATH)
  assert.equal(state.kind, 'exact')
  assert.equal(state.auth, 'required')
  assert.equal(typeof state.handler, 'function')
  assert.equal(config.kind, 'exact')
  assert.equal(config.auth, 'required')
  assert.equal(typeof config.handler, 'function')
  assert.equal(info.kind, 'exact')
  assert.equal(info.auth, 'anonymous')
  assert.equal(typeof info.handler, 'function')

  dispose()
  assert.equal(routes.size, 0)
  dispose() // idempotent
  assert.equal(routes.size, 0)
})

test('apply: cleanup is registered via ctx.effect, so Cordis constructor invocation still disposes', () => {
  const { ctx, routes, disposers } = createFakeCtx()
  // DSH loads this module as an object plugin; Cordis treats a non-arrow apply
  // as a constructor. The returned cleanup becomes the instance and is NOT
  // collected as a disposer — only effects registered through ctx.effect run.
  const returned = new entry.apply(ctx, undefined)
  assert.equal(typeof returned, 'function')
  assert.ok(disposers.includes(returned), 'cleanup must be registered with ctx.effect, not only returned')

  // Simulate Cordis discarding the constructor's return value.
  for (const dispose of disposers) dispose()
  assert.equal(routes.size, 0)
})

test('apply: no configEditor does not prevent mounting; raw config is normalized', async () => {
  const app = await startApp({
    config: { servePort: 9443, manualHosts: [{ name: ' Lab ', url: 'https://lab.example.com/' }] },
    overrides: {
      inspect: async () => makeInspection({
        serve: { state: 'unknown', url: null, port: 9443, funnel: false, error: 'cli-unavailable' },
      }),
      now: () => 1700000000000,
    },
  })
  try {
    const response = await request(app.base, STATE_PATH, { peer: 'owner' })
    assert.equal(response.status, 200)
    assert.equal(response.json.product, 'dsh-tailnet')
    assert.equal(response.json.config.servePort, 9443)
    assert.equal(response.json.config.manualHosts[0].name, 'Lab')
    assert.equal(response.json.serve.port, 9443)
    assert.equal(response.json.hosts[0].self, true)
  } finally {
    await app.close()
  }
})

test('state: owner GET returns the full State shape with no-store JSON', async () => {
  const inspection = makeInspection()
  const app = await startApp({
    overrides: { inspect: async () => inspection, now: () => 1700000000000 },
  })
  try {
    const response = await request(app.base, STATE_PATH, { peer: 'owner' })
    assert.equal(response.status, 200)
    assert.match(response.headers.get('content-type') ?? '', /^application\/json; charset=utf-8$/i)
    assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
    assert.equal(response.json.product, 'dsh-tailnet')
    assert.equal(response.json.generatedAt, '2023-11-14T22:13:20.000Z')
    assert.deepEqual(Object.keys(response.json).sort(), ['account', 'backend', 'config', 'generatedAt', 'hosts', 'notices', 'product', 'self', 'serve', 'zerotier'])
    assert.deepEqual(response.json.backend, inspection.backend)
    assert.deepEqual(response.json.account, inspection.account)
    assert.deepEqual(response.json.self, inspection.self)
    assert.deepEqual(response.json.serve, inspection.serve)
    assert.deepEqual(response.json.hosts, inspection.hosts)
    assert.deepEqual(response.json.notices, [])
    assert.equal(response.json.zerotier, null)
    assert.deepEqual(response.json.config, {
      autoDiscover: true,
      confirmBeforeOpen: true,
      showOffline: true,
      servePort: 8443,
      refreshSeconds: 20,
      manualHosts: [],
      tailscalePath: '',
    })

    // Guest (a live non-owner peer) passes auth admission but fails owner check.
    const guest = await request(app.base, STATE_PATH, { peer: 'guest' })
    assertError(guest, 403, 'forbidden')

    // Unauthenticated request never reaches the handler (DSH auth:required).
    const anonymous = await request(app.base, STATE_PATH, { peer: null })
    assert.equal(anonymous.status, 401)

    // Owner is checked before method.
    const guestPost = await request(app.base, STATE_PATH, { method: 'POST', peer: 'guest' })
    assertError(guestPost, 403, 'forbidden')

    const post = await request(app.base, STATE_PATH, { method: 'POST', peer: 'owner' })
    assertError(post, 405, 'method-not-allowed')
    assert.equal(post.headers.get('allow'), 'GET')

    const head = await request(app.base, STATE_PATH, { method: 'HEAD', peer: 'owner' })
    assert.equal(head.status, 405)
    assert.equal(head.headers.get('allow'), 'GET')
    assert.equal(head.headers.get('cache-control'), 'no-store')
  } finally {
    await app.close()
  }
})

test('state: 2s cache shared across requests, boundary refreshes, invalidate-on-save refreshes', async () => {
  let time = 1000
  let calls = 0
  const editor = makeEditor({ initial: { refreshSeconds: 20 } })
  const app = await startApp({
    editor,
    overrides: {
      inspect: async () => {
        calls += 1
        return makeInspection()
      },
      now: () => time,
    },
  })
  try {
    const first = await request(app.base, STATE_PATH)
    assert.equal(first.status, 200)
    assert.equal(first.json.generatedAt, new Date(1000).toISOString())
    assert.equal(calls, 1)

    time = 2999
    const cached = await request(app.base, STATE_PATH)
    assert.equal(cached.status, 200)
    assert.equal(calls, 1)
    assert.equal(cached.json.generatedAt, new Date(1000).toISOString())

    time = 3000
    const refreshed = await request(app.base, STATE_PATH)
    assert.equal(calls, 2)
    assert.equal(refreshed.json.generatedAt, new Date(3000).toISOString())

    // Saving invalidates the short cache so an immediate refresh re-inspects.
    const saved = await request(app.base, CONFIG_PATH, { method: 'POST', body: JSON.stringify({ refreshSeconds: 40 }) })
    assert.equal(saved.status, 200)
    assert.equal(saved.json.ok, true)
    const afterSave = await request(app.base, STATE_PATH)
    assert.equal(afterSave.status, 200)
    assert.equal(calls, 3)
  } finally {
    await app.close()
  }
})

test('state: inspection exceptions become a safe 200 fallback state (no 500, no internal detail leak)', async () => {
  const app = await startApp({
    overrides: {
      inspect: async () => { throw new Error('boom token=hunter2 /home/alice') },
      now: () => 5000,
      hostname: 'my-pc',
      platform: 'win32',
    },
  })
  try {
    const response = await request(app.base, STATE_PATH)
    assert.equal(response.status, 200)
    assert.equal(response.json.product, 'dsh-tailnet')
    assert.equal(response.json.generatedAt, new Date(5000).toISOString())
    assert.equal(response.json.backend.state, 'CLIError')
    assert.equal(response.json.backend.error, 'internal-error')
    assert.equal(response.json.serve.state, 'unknown')
    assert.equal(response.json.serve.error, 'internal-error')
    assert.equal(response.json.self.name, '本机')
    assert.equal(response.json.self.hostName, 'my-pc')
    assert.ok(response.json.hosts.length >= 1)
    assert.ok(response.json.notices.some((notice) => notice.level === 'error'))
    assert.equal(response.text.includes('hunter2'), false)
    assert.equal(response.text.includes('/home/alice'), false)
    assert.equal(response.text.includes('boom'), false)
  } finally {
    await app.close()
  }

  // The route handler has its own getState → getFallbackState fallback path for
  // service-level failures (distinct from inspection errors handled by the service).
  const owner = { principal: { kind: 'owner' } }
  const req = { method: 'GET' }
  const fallback = { product: 'dsh-tailnet', backend: { state: 'CLIError' }, marker: 'fallback-only' }
  const withFallback = createStateHandler({
    service: {
      getState: async () => { throw new Error('state exploded') },
      getFallbackState: () => fallback,
    },
  })
  const ok = captureResponse()
  await withFallback(req, ok, owner)
  assert.equal(ok.statusCode, 200)
  assert.deepEqual(JSON.parse(ok.body), fallback)
  assert.equal(ok.headers['cache-control'], 'no-store')
  assert.equal(ok.headers['x-content-type-options'], 'nosniff')

  const brokenFallback = createStateHandler({
    service: {
      getState: async () => { throw new Error('state exploded') },
      getFallbackState: () => { throw new Error('fallback exploded') },
    },
  })
  const bad = captureResponse()
  await brokenFallback(req, bad, owner)
  assert.equal(bad.statusCode, 500)
  assert.equal(JSON.parse(bad.body).error.code, 'internal-error')
  assert.equal(bad.body.includes('state exploded'), false)
  assert.equal(bad.body.includes('fallback exploded'), false)

  // A throwing peer accessor hits the handler's outer catch before any state read.
  const throwingPeer = { get principal() { throw new Error('peer exploded') } }
  const outer = captureResponse()
  await withFallback(req, outer, throwingPeer)
  assert.equal(outer.statusCode, 500)
  assert.equal(JSON.parse(outer.body).error.code, 'internal-error')
  assert.equal(outer.body.includes('peer exploded'), false)
})

test('info: anonymous GET returns product identity; non-GET is 405; version overrides work', async () => {
  const app = await startApp({
    overrides: { version: '9.9.9', dshVersion: '0.3.0-rc.4', instanceId: 'instance-test' },
  })
  try {
    const response = await request(app.base, INFO_PATH, { peer: null })
    assert.equal(response.status, 200)
    assert.match(response.headers.get('content-type') ?? '', /^application\/json; charset=utf-8$/i)
    assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
    assert.deepEqual(response.json, {
      product: 'dsh-tailnet',
      version: '9.9.9',
      dshVersion: '0.3.0-rc.4',
      instanceId: 'instance-test',
    })
    const guest = await request(app.base, INFO_PATH, { peer: 'guest' })
    assert.equal(guest.status, 200)
    assert.equal(guest.json.instanceId, 'instance-test')

    const post = await request(app.base, INFO_PATH, { method: 'POST', peer: 'owner' })
    assertError(post, 405, 'method-not-allowed')
    assert.equal(post.headers.get('allow'), 'GET')

    const trailing = await request(app.base, `${INFO_PATH}/`, { peer: null })
    assert.equal(trailing.status, 404)
  } finally {
    await app.close()
  }
})

test('info: defaults come from the package version, dshVersion null and a stable instanceId', async () => {
  const app = await startApp()
  try {
    const one = await request(app.base, INFO_PATH, { peer: null })
    const two = await request(app.base, INFO_PATH, { peer: null })
    assert.equal(one.status, 200)
    assert.equal(one.json.version, pkg.version)
    assert.equal(one.json.dshVersion, null)
    assert.equal(typeof one.json.instanceId, 'string')
    assert.ok(one.json.instanceId.length > 0)
    assert.equal(one.json.instanceId, two.json.instanceId)
    assert.equal(one.json.product, 'dsh-tailnet')
  } finally {
    await app.close()
  }
})

test('config: valid partial POST merges with current, normalizes, calls editor.edit with the entry, and returns {ok:true}', async () => {
  const entrySentinel = { id: 'dsh-tailnet-row' }
  const editor = makeEditor({ initial: { autoDiscover: true, refreshSeconds: 20, manualHosts: [] } })
  const app = await startApp({ editor, entry: entrySentinel })
  try {
    const response = await request(app.base, CONFIG_PATH, {
      method: 'POST',
      body: JSON.stringify({
        refreshSeconds: 30,
        autoDiscover: false,
        manualHosts: [{ name: '  Lab  ', url: '  https://lab.example.com/  ' }],
      }),
    })
    assert.equal(response.status, 200, response.text)
    assert.match(response.headers.get('content-type') ?? '', /^application\/json; charset=utf-8$/i)
    assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
    assert.deepEqual(response.json, { ok: true })

    assert.equal(editor.edits, 1)
    assert.equal(editor.entries[0], entrySentinel)
    assert.deepEqual(editor.store, {
      autoDiscover: false,
      confirmBeforeOpen: true,
      showOffline: true,
      servePort: 8443,
      refreshSeconds: 30,
      manualHosts: [{ name: 'Lab', url: 'https://lab.example.com/' }],
      tailscalePath: '',
    })

    // Empty patch is a valid no-op save that still goes through the editor.
    const empty = await request(app.base, CONFIG_PATH, { method: 'POST', body: '{}' })
    assert.equal(empty.status, 200)
    assert.equal(editor.edits, 2)
    assert.deepEqual(editor.store, {
      autoDiscover: false,
      confirmBeforeOpen: true,
      showOffline: true,
      servePort: 8443,
      refreshSeconds: 30,
      manualHosts: [{ name: 'Lab', url: 'https://lab.example.com/' }],
      tailscalePath: '',
    })
  } finally {
    await app.close()
  }
})

test('config: invalid patches are 400 with {error:{code,message}} and never reach the editor or echo credentials', async () => {
  const editor = makeEditor({ initial: { refreshSeconds: 20 } })
  const app = await startApp({ editor })
  try {
    const cases = [
      { body: JSON.stringify({ refreshSeconds: 4 }), match: /refreshSeconds/ },
      { body: JSON.stringify({ refreshSeconds: 301 }), match: /refreshSeconds/ },
      { body: JSON.stringify({ refreshSeconds: '20' }), match: /refreshSeconds/ },
      { body: JSON.stringify({ servePort: 0 }), match: /servePort/ },
      { body: JSON.stringify({ servePort: 70000 }), match: /servePort/ },
      { body: JSON.stringify({ autoDiscover: 'yes' }), match: /autoDiscover/ },
      { body: JSON.stringify({ manualHosts: 'nope' }), match: /manualHosts/ },
      { body: JSON.stringify({ manualHosts: [{ name: 'x', url: 'ftp://evil.example/' }] }), match: /manualHosts\[0\]\.url/ },
      { body: JSON.stringify({ manualHosts: [{ name: 'x', url: 'https://alice:supersecret99@evil.example/' }] }), match: /manualHosts\[0\]\.url/, secret: 'supersecret99' },
      {
        body: JSON.stringify({ manualHosts: Array.from({ length: 21 }, (_, i) => ({ name: `h${i}`, url: `https://h${i}.example.com/` })) }),
        match: /at most 20/,
      },
      {
        body: JSON.stringify({ manualHosts: [{ name: 'n'.repeat(81), url: 'https://n.example.com/' }] }),
        match: /manualHosts\[0\]\.name/,
      },
      { body: JSON.stringify({ unknownField: true }), match: /unknownField/ },
      { body: JSON.stringify({ servePort: 8443, nope: 1 }), match: /nope/ },
      { body: '[]', code: 'invalid-config' },
      { body: 'null', code: 'invalid-config' },
      { body: '42', code: 'invalid-config' },
      { body: '{bad json', code: 'invalid-json' },
      { body: '', code: 'invalid-json' },
    ]
    for (const item of cases) {
      const response = await request(app.base, CONFIG_PATH, { method: 'POST', body: item.body })
      assertError(response, 400, item.code ?? 'invalid-config')
      if (item.match) assert.match(response.json.error.message, item.match, `${item.body.slice(0, 80)} => ${response.json.error.message}`)
      if (item.secret) assert.equal(response.text.includes(item.secret), false)
      assert.equal(response.text.includes('evil.example'), false)
    }
    assert.equal(editor.edits, 0, 'no invalid patch may reach the editor')
  } finally {
    await app.close()
  }
})

test('config: bodies over 64 KiB are 413 payload-too-large and the server stays usable', async () => {
  const editor = makeEditor()
  const app = await startApp({ editor })
  try {
    const big = JSON.stringify({ tailscalePath: 'a'.repeat(70 * 1024) })
    assert.ok(Buffer.byteLength(big) > 64 * 1024)
    const response = await request(app.base, CONFIG_PATH, { method: 'POST', body: big })
    assertError(response, 413, 'payload-too-large')
    assert.equal(editor.edits, 0)

    // Boundary behavior of the reader itself: exactly 64 KiB is accepted, +1 byte is null.
    const exact = Buffer.alloc(64 * 1024, 0x61)
    assert.equal((await readBoundedBody(Readable.from([exact]))).length, 64 * 1024)
    const over = Buffer.alloc(64 * 1024 + 1, 0x61)
    assert.equal(await readBoundedBody(Readable.from([over])), null)
    // Oversized chunked bodies are drained and still return null.
    assert.equal(await readBoundedBody(Readable.from([Buffer.alloc(40 * 1024, 0x61), Buffer.alloc(40 * 1024, 0x61)])), null)

    const state = await request(app.base, STATE_PATH)
    assert.equal(state.status, 200)
  } finally {
    await app.close()
  }
})

test('config: auth/owner/method checks come before reading or validating the body', async () => {
  const editor = makeEditor()
  const app = await startApp({ editor })
  try {
    const anonymous = await request(app.base, CONFIG_PATH, { method: 'POST', peer: null, body: '{}' })
    assert.equal(anonymous.status, 401)

    // Guest with an oversized body still gets 403, not 413.
    const guestBig = await request(app.base, CONFIG_PATH, { method: 'POST', peer: 'guest', body: 'x'.repeat(70 * 1024) })
    assertError(guestBig, 403, 'forbidden')

    const guest = await request(app.base, CONFIG_PATH, { method: 'POST', peer: 'guest', body: JSON.stringify({ refreshSeconds: 30 }) })
    assertError(guest, 403, 'forbidden')

    const get = await request(app.base, CONFIG_PATH, { peer: 'owner' })
    assertError(get, 405, 'method-not-allowed')
    assert.equal(get.headers.get('allow'), 'POST')

    const put = await request(app.base, CONFIG_PATH, { method: 'PUT', peer: 'owner', body: '{}' })
    assertError(put, 405, 'method-not-allowed')
    assert.equal(put.headers.get('allow'), 'POST')

    assert.equal(editor.edits, 0)
  } finally {
    await app.close()
  }
})

test('config: missing configEditor or missing entry returns 503 config-unavailable', async () => {
  const noEditor = await startApp({ entry: { id: 'dsh-tailnet' } })
  try {
    const response = await request(noEditor.base, CONFIG_PATH, { method: 'POST', body: JSON.stringify({ refreshSeconds: 30 }) })
    assertError(response, 503, 'config-unavailable')
  } finally {
    await noEditor.close()
  }

  const editor = makeEditor()
  const noEntry = await startApp({ editor, entry: null })
  try {
    const response = await request(noEntry.base, CONFIG_PATH, { method: 'POST', body: JSON.stringify({ refreshSeconds: 30 }) })
    assertError(response, 503, 'config-unavailable')
    assert.equal(editor.edits, 0)
  } finally {
    await noEntry.close()
  }
})

test('config: editor rejection becomes a sanitized 503 and later saves still work', async () => {
  const editor = makeEditor({
    initial: { refreshSeconds: 20 },
    fail: new Error('Configuration is overridden by a higher layer token=leakme99'),
  })
  const app = await startApp({ editor })
  try {
    const failed = await request(app.base, CONFIG_PATH, { method: 'POST', body: JSON.stringify({ refreshSeconds: 30 }) })
    assertError(failed, 503, 'config-save-failed')
    assert.match(failed.json.error.message, /overridden by a higher layer/)
    assert.equal(failed.text.includes('leakme99'), false)
    assert.equal(failed.headers.get('cache-control'), 'no-store')

    editor.fail = null
    const retried = await request(app.base, CONFIG_PATH, { method: 'POST', body: JSON.stringify({ refreshSeconds: 30 }) })
    assert.equal(retried.status, 200)
    assert.deepEqual(retried.json, { ok: true })
    assert.equal(editor.store.refreshSeconds, 30)

    const state = await request(app.base, STATE_PATH)
    assert.equal(state.status, 200)
  } finally {
    await app.close()
  }
})

test('config: concurrent saves are serialized and each change sees the previous result', async () => {
  const editor = makeEditor({ initial: { refreshSeconds: 20, autoDiscover: true }, delayMs: 25 })
  const app = await startApp({ editor })
  try {
    const [first, second] = await Promise.all([
      request(app.base, CONFIG_PATH, { method: 'POST', body: JSON.stringify({ refreshSeconds: 25 }) }),
      request(app.base, CONFIG_PATH, { method: 'POST', body: JSON.stringify({ autoDiscover: false }) }),
    ])
    assert.equal(first.status, 200)
    assert.equal(second.status, 200)
    assert.equal(editor.edits, 2)
    assert.equal(editor.store.refreshSeconds, 25)
    assert.equal(editor.store.autoDiscover, false)
    assert.equal(editor.store.confirmBeforeOpen, true)
    assert.equal(editor.store.showOffline, true)
    assert.equal(editor.store.servePort, 8443)
  } finally {
    await app.close()
  }
})

test('config: JSON BOM is tolerated', async () => {
  const editor = makeEditor()
  const app = await startApp({ editor })
  try {
    const response = await request(app.base, CONFIG_PATH, { method: 'POST', body: '\uFEFF{"refreshSeconds": 45}' })
    assert.equal(response.status, 200, response.text)
    assert.equal(editor.store.refreshSeconds, 45)
  } finally {
    await app.close()
  }
})
