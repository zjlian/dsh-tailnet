import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

class FakeElement {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase()
    this.className = ''
    this.parentElement = null
    this.children = []
    this.attributes = new Map()
    this.listeners = new Map()
    this.textContent = ''
    this._innerHTML = ''
  }
  setAttribute(name, value) {
    this.attributes.set(name, String(value))
    if (name === 'class') this.className = String(value)
  }
  getAttribute(name) { return this.attributes.has(name) ? this.attributes.get(name) : null }
  appendChild(child) {
    if (child.parentElement) child.parentElement.removeChild(child)
    child.parentElement = this
    this.children.push(child)
    return child
  }
  removeChild(child) {
    const index = this.children.indexOf(child)
    if (index >= 0) this.children.splice(index, 1)
    child.parentElement = null
    return child
  }
  remove() { if (this.parentElement) this.parentElement.removeChild(this) }
  get isConnected() {
    let node = this
    while (node.parentElement) node = node.parentElement
    return node.tagName === 'BODY'
  }
  get innerHTML() { return this._innerHTML }
  set innerHTML(html) {
    this._innerHTML = String(html)
    this.children = []
    for (const match of this._innerHTML.matchAll(/<([a-zA-Z][a-zA-Z0-9-]*)([^>]*)>/g)) {
      const child = new FakeElement(match[1])
      for (const attr of match[2].matchAll(/([a-zA-Z_:][a-zA-Z0-9_:.-]*)(?:="([^"]*)")?/g)) {
        child.setAttribute(attr[1], attr[2] === undefined ? '' : attr[2])
      }
      this.appendChild(child)
    }
  }
  firstMatch(selector) {
    if (selector.startsWith('.')) return this.className.split(/\s+/).includes(selector.slice(1))
    if (selector.startsWith('[')) {
      const match = selector.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/)
      if (!match) return false
      const actual = this.getAttribute(match[1])
      return match[2] === undefined ? actual !== null : actual === match[2]
    }
    return this.tagName === selector.toUpperCase()
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null }
  querySelectorAll(selector) {
    const found = []
    const visit = (element) => {
      for (const child of element.children) {
        if (child.firstMatch(selector)) found.push(child)
        visit(child)
      }
    }
    visit(this)
    return found
  }
  addEventListener(type, listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, [])
    this.listeners.get(type).push(listener)
  }
  removeEventListener(type, listener) {
    const list = this.listeners.get(type)
    if (!list) return
    const index = list.indexOf(listener)
    if (index >= 0) list.splice(index, 1)
  }
  emit(type, event) {
    for (const listener of [...(this.listeners.get(type) || [])]) listener(event || {})
  }
}

class FakeWebview extends FakeElement {
  constructor() {
    super('webview')
    this.loadCalls = []
    this.pending = []
    this.autoResolve = true
    this.url = 'about:blank'
  }
  loadURL(url) {
    this.loadCalls.push(url)
    this.url = url
    if (this.autoResolve) return Promise.resolve()
    return new Promise((resolve, reject) => { this.pending.push({ resolve, reject }) })
  }
  getURL() { return this.url }
  executeJavaScript() { return Promise.resolve() }
  focus() {}
}

class FakeCustomEvent {
  constructor(type, init) { this.type = type; this.detail = init && init.detail }
}

function createHarness() {
  const body = new FakeElement('body')
  const document = {
    body,
    activeElement: null,
    createElement(tag) { return tag === 'webview' ? new FakeWebview() : new FakeElement(tag) },
  }
  const listeners = new Map()
  const releases = []
  const window = {
    setTimeout,
    clearTimeout,
    addEventListener(type, listener) {
      if (!listeners.has(type)) listeners.set(type, [])
      listeners.get(type).push(listener)
    },
    removeEventListener(type, listener) {
      const list = listeners.get(type)
      if (!list) return
      const index = list.indexOf(listener)
      if (index >= 0) list.splice(index, 1)
    },
    dispatchEvent(event) {
      for (const listener of [...(listeners.get(event.type) || [])]) listener(event)
      return true
    },
    dshDesktop: { browser: {
      async acquire() { return { lease: 'lease-1', partition: 'persist:dsh-tailnet-test' } },
      async release(lease) { releases.push(lease) },
    } },
  }
  const source = ['i18n.js', 'icons.js', 'hostview.js']
    .map((file) => fs.readFileSync(path.join(root, 'src', 'client', file), 'utf8').replace(/\r\n?/g, '\n'))
    .join('\n')
  const api = new Function('window', 'document', 'CustomEvent', source + '\n;return { createTailnetHostView, tailnetTranslate, TAILNET_EN, STALE_AUTH_PAGE_PROBE };')(window, document, FakeCustomEvent)
  return {
    api,
    body,
    releases,
    t: (key, vars) => api.tailnetTranslate(api.TAILNET_EN, key, vars),
    createView(overrides) {
      return api.createTailnetHostView({ controller: Object.assign({ t: (key, vars) => api.tailnetTranslate(api.TAILNET_EN, key, vars) }, overrides || {}) })
    },
  }
}

const host = { id: 'host-1', name: 'Test host', remoteUrl: 'http://127.0.0.1:3080/?dshHostView=1' }
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

test('client hostview: buildLayer renders the retry control and initial load reaches ready', async () => {
  const h = createHarness()
  const view = h.createView()
  await view.open(host)
  const layer = h.body.querySelector('.dsh-tailnet-hostview')
  assert.ok(layer)
  assert.equal(layer.getAttribute('data-phase'), 'opening')
  const retry = layer.querySelector('[data-part="retry"]')
  assert.ok(retry, 'retry button has data-part="retry" so q(retry) is not null')
  assert.equal(retry.textContent, 'Retry')
  assert.equal(layer.querySelector('[data-dsh-tailnet="retry"]'), retry)
  const webview = h.body.querySelector('webview')
  assert.ok(webview)
  webview.emit('dom-ready')
  await sleep(180)
  assert.deepEqual(webview.loadCalls, [host.remoteUrl])
  webview.emit('did-finish-load')
  assert.equal(layer.getAttribute('data-phase'), 'ready')
  assert.equal(layer.getAttribute('aria-busy'), 'false')
  assert.equal(layer.querySelector('[data-part="statusText"]').textContent, h.t('hostview.status.ready'))
  view.dispose()
  assert.equal(h.body.querySelector('.dsh-tailnet-hostview'), null)
  await Promise.resolve()
  assert.deepEqual(h.releases, ['lease-1'])
})

test('client hostview: failed load can retry, ignores stale load rejection, and can retry again', async () => {
  const h = createHarness()
  const view = h.createView()
  await view.open(host)
  const layer = h.body.querySelector('.dsh-tailnet-hostview')
  const retry = layer.querySelector('[data-part="retry"]')
  const webview = h.body.querySelector('webview')
  webview.autoResolve = false
  webview.emit('dom-ready')
  await sleep(180)
  assert.equal(webview.loadCalls.length, 1)
  webview.emit('did-fail-load', { errorCode: -102, isMainFrame: true, errorDescription: 'ERR_CONNECTION_REFUSED' })
  assert.equal(layer.getAttribute('data-phase'), 'error')
  assert.equal(layer.querySelector('[data-part="stateTitle"]').textContent, h.t('hostview.failedTitle'))
  assert.match(layer.querySelector('[data-part="stateText"]').textContent, /connection was refused/i)
  assert.equal(layer.querySelector('[data-part="stateCode"]').textContent, 'Error -102')
  assert.equal(retry.textContent, 'Retry')
  retry.emit('click')
  assert.equal(layer.getAttribute('data-phase'), 'loading')
  assert.equal(webview.loadCalls.length, 2)
  assert.equal(layer.querySelector('[data-part="stateCode"]').textContent, '')
  webview.pending[0].reject(new Error('late rejection from the previous attempt'))
  await Promise.resolve(); await Promise.resolve()
  assert.equal(layer.getAttribute('data-phase'), 'loading', 'stale loadURL rejection must not override the retry')
  webview.emit('did-fail-load', { errorCode: -118, isMainFrame: true })
  assert.equal(layer.getAttribute('data-phase'), 'error')
  retry.emit('click')
  assert.equal(layer.getAttribute('data-phase'), 'loading')
  assert.equal(webview.loadCalls.length, 3)
  webview.emit('did-finish-load')
  assert.equal(layer.getAttribute('data-phase'), 'ready')
  retry.emit('click')
  assert.equal(webview.loadCalls.length, 3, 'retry is ignored after the view is ready')
  view.dispose()
  await Promise.resolve()
  assert.deepEqual(h.releases, ['lease-1'])
})

test('client hostview: stale-token 401 page shows restart guidance and refreshed retry', async () => {
  const h = createHarness()
  const freshUrl = 'http://127.0.0.1:3080/?token=' + 'B'.repeat(43)
  let refreshCalls = 0
  let probeCode = ''
  const view = h.createView({
    refresh: async function () { refreshCalls += 1 },
    getState: function () { return { state: { hosts: [Object.assign({}, host, { remoteUrl: freshUrl })] } } },
  })
  await view.open(host)
  const layer = h.body.querySelector('.dsh-tailnet-hostview')
  const retry = layer.querySelector('[data-part="retry"]')
  const webview = h.body.querySelector('webview')
  webview.executeJavaScript = function (code) { probeCode = code; return Promise.resolve(true) }
  webview.emit('dom-ready')
  await sleep(180)
  webview.emit('did-finish-load')
  assert.equal(layer.getAttribute('data-phase'), 'ready')
  await sleep(0)
  assert.equal(probeCode, h.api.STALE_AUTH_PAGE_PROBE)
  assert.equal(layer.getAttribute('data-phase'), 'error')
  assert.equal(layer.querySelector('[data-part="stateTitle"]').textContent, h.t('hostview.staleAuthTitle'))
  assert.equal(layer.querySelector('[data-part="stateText"]').textContent, h.t('hostview.staleAuthText'))
  assert.equal(layer.querySelector('[data-part="stateHint"]').textContent, h.t('hostview.staleAuthHint'))
  assert.equal(layer.querySelector('[data-part="stateCode"]').textContent, '')
  assert.equal(layer.querySelector('[data-part="statusText"]').textContent, h.t('hostview.status.failed'))

  retry.emit('click')
  assert.equal(layer.getAttribute('data-phase'), 'loading')
  await sleep(0)
  assert.equal(refreshCalls, 1)
  assert.deepEqual(webview.loadCalls, [host.remoteUrl, freshUrl])
  webview.executeJavaScript = function () { return Promise.resolve(false) }
  webview.emit('did-finish-load')
  await sleep(0)
  assert.equal(layer.getAttribute('data-phase'), 'ready')
  view.dispose()
  await Promise.resolve()
  assert.deepEqual(h.releases, ['lease-1'])
})

test('client hostview: stale-auth probe only matches the exact text/plain 401 document', () => {
  const h = createHarness()
  const run = (doc) => new Function('document', 'return ' + h.api.STALE_AUTH_PAGE_PROBE)(doc)
  const message = 'dsh web authentication required; reopen the URL printed by dsh web.\n'
  assert.equal(run({ contentType: 'text/plain', body: { innerText: message } }), true)
  assert.equal(run({ contentType: 'text/html', body: { innerText: message } }), false)
  assert.equal(run({ contentType: 'text/plain', body: { innerText: 'some other message' } }), false)
  assert.equal(run({ contentType: 'text/plain', body: null }), false)
})
