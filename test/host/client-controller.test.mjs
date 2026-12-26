import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

function deferred() {
  let resolve, reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

function hostState(config) {
  return {
    product: 'dsh-tailnet',
    hosts: [],
    config: {
      refreshSeconds: 20, autoDiscover: true, showOffline: true, confirmBeforeOpen: true,
      manualHosts: [], servePort: 3080, ...config,
    },
  }
}

function response(data, { ok = true, status = 200 } = {}) {
  return { ok, status, json: async () => data }
}

function createHarness(fetchImpl) {
  const timers = new Set()
  const window = {
    setTimeout(fn, ms) {
      const id = setTimeout(() => { timers.delete(id); fn() }, ms)
      timers.add(id)
      return id
    },
    clearTimeout(id) { timers.delete(id); clearTimeout(id) },
    addEventListener() {},
    removeEventListener() {},
  }
  const document = {
    visibilityState: 'visible',
    addEventListener() {},
    removeEventListener() {},
    body: { appendChild() {}, removeChild() {} },
    createElement() { return { className: '', setAttribute() {}, style: {}, parentElement: null } },
  }
  const source = ['i18n.js', 'hostview.js', 'controller.js']
    .map((file) => fs.readFileSync(path.join(root, 'src', 'client', file), 'utf8').replace(/\r\n?/g, '\n'))
    .join('\n')
  // eslint-disable-next-line no-new-func -- load client fragments into the fake DOM harness
  const api = new Function('window', 'document', 'fetch', 'CustomEvent', source + '\n;return { createTailnetController };')(window, document, fetchImpl, class {})
  const locale = { bind: () => (key) => key, getLocale: () => ({ active: 'zh' }) }
  const controller = api.createTailnetController({ locale })
  return {
    controller,
    cleanup() {
      for (const id of timers) clearTimeout(id)
      timers.clear()
      controller.dispose()
    },
  }
}

test('client controller: forced refresh supersedes a stale in-flight poll', async () => {
  const first = deferred()
  const second = deferred()
  let gets = 0
  const h = createHarness(async (url) => {
    assert.equal(url, '/__dsh_tailnet/state')
    gets += 1
    return response(await (gets === 1 ? first.promise : second.promise))
  })
  try {
    const stalePromise = h.controller.refresh()
    assert.equal(h.controller.refresh(), stalePromise, 'non-forced calls share the active refresh')
    assert.equal(gets, 1)
    const forcedPromise = h.controller.refresh({ force: true })
    assert.equal(gets, 2, 'a forced refresh starts a new GET even while one is pending')
    assert.notEqual(forcedPromise, stalePromise)
    second.resolve(hostState({ refreshSeconds: 5 }))
    await forcedPromise
    assert.equal(h.controller.getState().state.config.refreshSeconds, 5)
    first.resolve(hostState({ refreshSeconds: 20 }))
    await stalePromise
    assert.equal(h.controller.getState().state.config.refreshSeconds, 5, 'stale result must not overwrite forced state')
  } finally { h.cleanup() }
})

test('client controller: a successful save forces a fresh GET instead of joining the pre-save poll', async () => {
  const stale = deferred()
  const fresh = deferred()
  const saved = deferred()
  const stateResponses = [stale.promise, fresh.promise]
  const requests = []
  const h = createHarness(async (url, init) => {
    requests.push({ url, method: init.method })
    if (url === '/__dsh_tailnet/config') {
      await saved.promise
      return response({ ok: true })
    }
    assert.equal(url, '/__dsh_tailnet/state')
    return response(await stateResponses.shift())
  })
  try {
    const oldRefresh = h.controller.refresh()
    const savePromise = h.controller.saveConfig({ refreshSeconds: 5 })
    assert.deepEqual(requests.map((r) => r.method), ['GET', 'POST'])
    saved.resolve()
    const deadline = Date.now() + 1000
    while (requests.filter((r) => r.url === '/__dsh_tailnet/state').length < 2 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
    assert.equal(requests.filter((r) => r.url === '/__dsh_tailnet/state').length, 2, 'save must not join the pre-save GET')
    fresh.resolve(hostState({ refreshSeconds: 5 }))
    assert.deepEqual(await savePromise, { ok: true })
    assert.equal(h.controller.getState().state.config.refreshSeconds, 5)
    stale.resolve(hostState({ refreshSeconds: 20 }))
    await oldRefresh
    assert.equal(h.controller.getState().state.config.refreshSeconds, 5, 'late pre-save poll must not revert the saved config')
  } finally { h.cleanup() }
})

test('client controller: lost save response polls fresh state and ignores the older in-flight poll', async () => {
  const stale = deferred()
  let gets = 0
  const h = createHarness(async (url) => {
    if (url === '/__dsh_tailnet/config') throw new Error('connection dropped while the plugin restarted')
    gets += 1
    if (gets === 1) return response(hostState({ refreshSeconds: 20 }))
    if (gets === 2) return response(await stale.promise)
    return response(hostState({ refreshSeconds: 5 }))
  })
  try {
    await h.controller.refresh()
    assert.equal(h.controller.getState().state.config.refreshSeconds, 20)
    const oldRefresh = h.controller.refresh()
    const savePromise = h.controller.saveConfig({ refreshSeconds: 5 })
    assert.deepEqual(await savePromise, { ok: true })
    assert.equal(gets, 3, 'fallback should confirm the saved config with a forced refresh')
    assert.equal(h.controller.getState().state.config.refreshSeconds, 5)
    stale.resolve(hostState({ refreshSeconds: 20 }))
    await oldRefresh
    assert.equal(h.controller.getState().state.config.refreshSeconds, 5, 'stale pre-save poll must not overwrite the fallback result')
  } finally { h.cleanup() }
})

test('client controller: a stale refresh failure cannot replace newer state with an error', async () => {
  const first = deferred()
  const second = deferred()
  let gets = 0
  const h = createHarness(async (url) => {
    assert.equal(url, '/__dsh_tailnet/state')
    gets += 1
    return response(await (gets === 1 ? first.promise : second.promise))
  })
  try {
    const stale = h.controller.refresh()
    const fresh = h.controller.refresh({ force: true })
    second.resolve(hostState({ refreshSeconds: 5 }))
    await fresh
    assert.equal(h.controller.getState().state.config.refreshSeconds, 5)
    first.reject(new Error('old poll failed'))
    await stale
    const snap = h.controller.getState()
    assert.equal(snap.status, 'ready')
    assert.equal(snap.error, null)
    assert.equal(snap.state.config.refreshSeconds, 5, 'stale failure must not revert newer state')
  } finally { h.cleanup() }
})

test('client controller: a late stale success cannot clear a newer refresh error', async () => {
  const first = deferred()
  const second = deferred()
  let gets = 0
  const h = createHarness(async () => {
    gets += 1
    return response(await (gets === 1 ? first.promise : second.promise))
  })
  try {
    const stale = h.controller.refresh()
    const fresh = h.controller.refresh({ force: true })
    second.reject(new Error('fresh poll failed'))
    await fresh
    assert.equal(h.controller.getState().status, 'error')
    assert.match(h.controller.getState().error, /fresh poll failed/)
    first.resolve(hostState({ refreshSeconds: 5 }))
    await stale
    const snap = h.controller.getState()
    assert.equal(snap.status, 'error', 'stale success must not mask the newer error')
    assert.match(snap.error, /fresh poll failed/)
    assert.equal(snap.state, null)
  } finally { h.cleanup() }
})

test('client controller: locale changes publish a new snapshot for sidebar external-store consumers', async () => {
  let fetches = 0
  const h = createHarness(async (url) => {
    assert.equal(url, '/__dsh_tailnet/state')
    fetches += 1
    return response(hostState({ refreshSeconds: 20 }))
  })
  try {
    await h.controller.refresh()
    assert.equal(fetches, 1)
    const before = h.controller.getState()
    assert.equal(before.locale, 'zh')
    const seen = []
    const unsubscribe = h.controller.subscribe(() => seen.push(h.controller.getState()))

    h.controller.setLocale('en')
    const after = h.controller.getState()
    assert.notEqual(after, before, 'locale change must publish a new snapshot reference')
    assert.equal(after.locale, 'en')
    assert.equal(h.controller.locale, 'en')
    assert.equal(after.state, before.state, 'locale change must not drop loaded state')
    assert.equal(seen.length, 1)
    assert.equal(seen[0], after)

    h.controller.setLocale('en')
    assert.equal(seen.length, 1, 'setting the same locale again is a no-op')
    assert.equal(h.controller.getState(), after)

    unsubscribe()
    h.controller.setLocale('fr')
    assert.equal(seen.length, 1, 'unsubscribed listeners are not called')
    assert.equal(h.controller.getState().locale, 'fr')
  } finally { h.cleanup() }
})
