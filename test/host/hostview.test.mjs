import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

class FakeMutationObserver {
  constructor(callback) {
    this.callback = callback
    this.target = null
    this.active = false
    this.pending = []
    this.scheduled = false
    FakeMutationObserver.instances.push(this)
  }
  observe(target) {
    this.target = target
    this.active = true
    if (!target._observers) target._observers = new Set()
    target._observers.add(this)
  }
  disconnect() {
    this.active = false
    if (this.target && this.target._observers) this.target._observers.delete(this)
    this.target = null
    this.pending = []
    this.scheduled = false
  }
  queue(record) {
    if (!this.active) return
    this.pending.push(record)
    if (this.scheduled) return
    this.scheduled = true
    queueMicrotask(() => {
      this.scheduled = false
      if (!this.active) return
      const records = this.pending
      this.pending = []
      this.callback(records, this)
    })
  }
}
FakeMutationObserver.instances = []

class FakeElement {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase()
    this.nodeType = 1
    this.className = ''
    this.parentElement = null
    this.children = []
    this.attributes = new Map()
    this.listeners = new Map()
    this.textContent = ''
    this._innerHTML = ''
    this.inert = false
    this.ownerDocument = null
  }
  setAttribute(name, value) {
    this.attributes.set(name, String(value))
    if (name === 'class') this.className = String(value)
  }
  getAttribute(name) { return this.attributes.has(name) ? this.attributes.get(name) : null }
  appendChild(child) {
    if (child.parentElement) child.parentElement.removeChild(child)
    child.parentElement = this
    if (this.ownerDocument) child.ownerDocument = this.ownerDocument
    this.children.push(child)
    for (const observer of this._observers || []) observer.queue({ type: 'childList', target: this, addedNodes: [child] })
    return child
  }
  removeChild(child) {
    const index = this.children.indexOf(child)
    if (index >= 0) this.children.splice(index, 1)
    child.parentElement = null
    return child
  }
  remove() { if (this.parentElement) this.parentElement.removeChild(this) }
  focus() {
    if (this.ownerDocument) this.ownerDocument.activeElement = this
  }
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
  focus() { super.focus() }
}

class FakeCustomEvent {
  constructor(type, init) { this.type = type; this.detail = init && init.detail }
}

function createHarness() {
  FakeMutationObserver.instances = []
  const body = new FakeElement('body')
  const document = {
    body,
    activeElement: null,
    createElement(tag) {
      const element = tag === 'webview' ? new FakeWebview() : new FakeElement(tag)
      element.ownerDocument = document
      return element
    },
  }
  body.ownerDocument = document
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
  // eslint-disable-next-line no-new-func -- load client fragments into the fake DOM harness
  const api = new Function('window', 'document', 'CustomEvent', 'MutationObserver', source + '\n;return { createTailnetHostView, TAILNET_EN, tailnetSafeErrorDetail, tailnetRedactUrl };')(window, document, FakeCustomEvent, FakeMutationObserver)
  const translate = (key, vars) => {
    let text = api.TAILNET_EN[key]
    if (typeof text !== 'string') text = key
    if (vars && typeof vars === 'object') {
      for (const name of Object.keys(vars)) text = text.split('{' + name + '}').join(String(vars[name]))
    }
    return text
  }
  return {
    api,
    body,
    document,
    releases,
    observers: FakeMutationObserver.instances,
    t: translate,
    createView() { return api.createTailnetHostView({ controller: { t: translate } }) },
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

test('client hostview: modal layer makes the shell inert, focuses the back button and restores focus on close', async () => {
  const h = createHarness()
  const app = h.document.createElement('main')
  const opener = h.document.createElement('button')
  app.appendChild(opener)
  h.body.appendChild(app)
  h.document.activeElement = opener
  const view = h.createView()
  await view.open(host)
  const layer = h.body.querySelector('.dsh-tailnet-hostview')
  const back = layer.querySelector('[data-dsh-tailnet="back"]')

  assert.equal(layer.getAttribute('role'), 'dialog')
  assert.equal(layer.getAttribute('aria-modal'), 'true')
  assert.equal(app.inert, true, 'the DSH shell behind the full-screen view must be inert')
  assert.equal(h.document.activeElement, back, 'opening must move focus into the modal')

  const webview = h.body.querySelector('webview')
  webview.emit('dom-ready')
  await sleep(180)
  webview.emit('did-finish-load')
  await sleep(0)
  assert.equal(h.document.activeElement, webview, 'the ready webview takes focus')

  await view.close()
  assert.equal(app.inert, false, 'closing must restore the shell inert state')
  assert.equal(h.document.activeElement, opener, 'closing must return focus to the opener')
  view.dispose()
})

test('client hostview: body nodes added after opening are inert until close, then restored', async () => {
  const h = createHarness()
  const app = h.document.createElement('main')
  h.body.appendChild(app)
  const view = h.createView()
  await view.open(host)
  const layer = h.body.querySelector('.dsh-tailnet-hostview')
  const late = h.document.createElement('div')
  late.setAttribute('data-late', 'portal')
  h.body.appendChild(late)
  await Promise.resolve()
  assert.equal(late.inert, true, 'late body children must become inert while the modal is open')
  const lateAlreadyInert = h.document.createElement('div')
  lateAlreadyInert.inert = true
  h.body.appendChild(lateAlreadyInert)
  await Promise.resolve()
  assert.equal(lateAlreadyInert.inert, true)
  await view.close()
  assert.equal(late.inert, false, 'closing must restore a late node to its original non-inert state')
  assert.equal(lateAlreadyInert.inert, true, 'closing must not clear an originally inert late node')
  assert.equal(app.inert, false)
  assert.ok(layer)
  view.dispose()
})

test('client hostview: re-added tracked nodes regain inert and close disconnects the observer', async () => {
  const h = createHarness()
  const view = h.createView()
  await view.open(host)
  assert.equal(h.observers.length, 1)
  assert.equal(h.observers[0].active, true)
  const late = h.document.createElement('div')
  h.body.appendChild(late)
  await Promise.resolve()
  assert.equal(late.inert, true)
  late.inert = false
  h.body.removeChild(late)
  h.body.appendChild(late)
  await Promise.resolve()
  assert.equal(late.inert, true, 'a tracked node cleared externally and re-added must be inert again')
  await view.close()
  assert.equal(h.observers[0].active, false, 'close must disconnect the body observer')
  assert.equal(h.observers[0].target, null)
  assert.equal(late.inert, false, 'closing must still restore the node original inert state')
  view.dispose()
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

test('client hostview: load errors never render the auto-login token', async () => {
  const h = createHarness()
  const token = 'T'.repeat(43)
  const remoteUrl = 'http://10.70.1.9:3080/?token=' + token + '&dshHostView=1'
  const view = h.createView()
  await view.open({ id: 'host-token', name: 'Token host', remoteUrl })
  const layer = h.body.querySelector('.dsh-tailnet-hostview')
  const webview = h.body.querySelector('webview')
  webview.autoResolve = false
  webview.emit('dom-ready')
  await sleep(180)
  webview.pending[0].reject(new Error("ERR_CONNECTION_REFUSED (-102) loading '" + remoteUrl + "'"))
  await Promise.resolve(); await Promise.resolve()
  assert.equal(layer.getAttribute('data-phase'), 'error')
  const fromRejection = layer.querySelector('[data-part="stateText"]').textContent
  assert.equal(fromRejection.includes(token), false, 'token must not leak from loadURL rejection')
  assert.match(fromRejection, /ERR_CONNECTION_REFUSED/)
  assert.match(fromRejection, /token=\*\*\*/)

  webview.emit('did-fail-load', {
    errorCode: -102,
    isMainFrame: true,
    errorDescription: "ERR_CONNECTION_REFUSED loading '" + remoteUrl + "'",
  })
  const fromEvent = layer.querySelector('[data-part="stateText"]').textContent
  assert.equal(fromEvent.includes(token), false, 'token must not leak from did-fail-load description')
  assert.match(fromEvent, /ERR_CONNECTION_REFUSED/)
  view.dispose()
  await Promise.resolve()
})

test('client hostview: shared secret-key redaction covers key/auth, bare fragments, non-string reasons and truncation', () => {
  const h = createHarness()
  const { tailnetSafeErrorDetail, tailnetRedactUrl } = h.api
  for (const key of ['token', 'secret', 'api_key', 'api-key', 'key', 'auth']) {
    const url = 'http://10.70.1.9:3080/?' + key + '=S3CR3T&x=1'
    const redacted = tailnetRedactUrl(url)
    assert.equal(redacted.includes('S3CR3T'), false, key + ' value must be redacted')
    assert.equal(redacted.includes(key + '=***'), true, key + ' key must keep its shape')
    assert.equal(redacted.includes('x=1'), true, 'unrelated query params stay readable')
  }
  // URL parsing fails for malformed input; the fallback must share the same
  // key rules (old fallback only covered token/secret/api[_-]?key).
  const malformed = tailnetRedactUrl('http://[bad/?key=K1&auth=A2&x=ok')
  assert.equal(malformed.includes('K1'), false)
  assert.equal(malformed.includes('A2'), false)
  assert.equal(malformed.includes('key=***'), true)
  assert.equal(malformed.includes('auth=***'), true)
  assert.equal(malformed.includes('x=ok'), true)

  const pairs = [['token', 'T1'], ['secret', 'S2'], ['api_key', 'A3'], ['key', 'K4'], ['auth', 'A5']]
  const bare = 'failure at /?' + pairs.map(([key, leak]) => key + '=' + leak).join('&') + '&x=ok'
  const fromBare = tailnetSafeErrorDetail(bare)
  for (const [key, leak] of pairs) {
    assert.equal(fromBare.includes(leak), false, leak + ' must not leak')
    assert.equal(fromBare.includes(key + '=***'), true, key + ' key must keep its shape')
  }
  assert.equal(fromBare.includes('x=ok'), true)

  // Error objects and { message } reasons are sanitized instead of discarded.
  const fromError = tailnetSafeErrorDetail(new Error("load failed for 'http://10.70.1.9:3080/?token=T1'"))
  assert.match(fromError, /load failed/)
  assert.equal(fromError.includes('T1'), false)
  assert.match(fromError, /token=\*\*\*/)
  const fromObject = tailnetSafeErrorDetail({ message: 'failure at http://h/?secret=S2' })
  assert.match(fromObject, /^failure at/)
  assert.equal(fromObject.includes('S2'), false)
  assert.equal(tailnetSafeErrorDetail(null), '')
  assert.equal(tailnetSafeErrorDetail({}), '')

  const long = tailnetSafeErrorDetail('x'.repeat(300))
  assert.equal(long.length, 241)
  assert.equal(long.endsWith('…'), true)
})

test('client hostview: nested query tokens are redacted without swallowing later parameters', () => {
  const h = createHarness()
  const { tailnetSafeErrorDetail, tailnetRedactUrl } = h.api
  const samples = [
    ['load failed for http://h/?redirect=http://h/?token=LEAK8', 'LEAK8'],
    ['failure at /?x=1?token=LEAK12', 'LEAK12'],
    ['load failed for http://h/?redirect=/x?token=LEAK11', 'LEAK11'],
    ['load failed for http://[bad/?x=1?token=LEAK5', 'LEAK5'],
    ['load failed for http://h/?redirect=http://h/next?token=NESTED9&x=ok', 'NESTED9'],
  ]
  for (const [sample, leak] of samples) {
    const out = tailnetSafeErrorDetail(sample)
    assert.equal(out.includes(leak), false, 'nested query token must not leak from ' + sample)
    assert.match(out, /token=\*\*\*/, 'nested secret parameter shape must stay visible')
  }
  const nested = tailnetSafeErrorDetail(samples[4][0])
  assert.match(nested, /redirect=http:\/\/h\/next\?token=\*\*\*/)
  assert.match(nested, /x=ok/)
  const malformed = tailnetRedactUrl('http://[bad/?x=1?token=K5')
  assert.equal(malformed.includes('K5'), false, 'malformed URL fallback must redact nested token')
  assert.match(malformed, /token=\*\*\*/)
})
